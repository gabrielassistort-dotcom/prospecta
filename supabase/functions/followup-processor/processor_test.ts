// Cadência de ponta a ponta: o followup-processor REAL (runDue) rodando contra o banco falso em memória,
// com o relógio injetado avançando hora a hora (o cron de produção roda a cada poucos minutos).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeDb, type Row } from "../_shared/testing/fake_supabase.ts";
import { runDue } from "./processor.ts";

const TZ = "America/Sao_Paulo";
const HOUR = 3_600_000;

// Os passos da "Cadência B2B · 14 dias" (src/components/followup/cadenceTemplates.ts, b2b_14d), como
// templateToSteps grava em followup_steps. O texto das instruções de IA foi encurtado; canal, atraso,
// assunto e tipo de conteúdo são os do modelo.
const B2B_14D: Row[] = [
  { channel: "linkedin_task", delay_value: 0, delay_unit: "days", subject: "Enviar convite no LinkedIn", content_type: "ai_prompt", content: "Convite para {{primeiro_nome}} da {{empresa}}." },
  { channel: "email", delay_value: 0, delay_unit: "days", subject: "{{empresa}}: uma ideia rápida", content_type: "ai_prompt", content: "E-mail de abertura para {{primeiro_nome}}." },
  { channel: "call_task", delay_value: 2, delay_unit: "days", subject: "Ligar para o contato", content: "Abertura: \"Oi {{primeiro_nome}}, tem 1 minuto?\"" },
  { channel: "whatsapp", delay_value: 0, delay_unit: "days", content: "Oi {{primeiro_nome}}, tudo bem? Te mandei um e-mail sobre a {{empresa}}." },
  { channel: "email", delay_value: 2, delay_unit: "days", subject: "Re: {{empresa}}: uma ideia rápida", content: "Oi {{primeiro_nome}}, voltando ao meu e-mail." },
  { channel: "linkedin_task", delay_value: 2, delay_unit: "days", subject: "Mandar mensagem no LinkedIn", content: "{{primeiro_nome}}, obrigado pela conexão." },
  { channel: "whatsapp", delay_value: 3, delay_unit: "days", content: "{{primeiro_nome}}, pergunta rápida: pode responder só sim ou não." },
  { channel: "email", delay_value: 4, delay_unit: "days", subject: "Encerro por aqui, {{primeiro_nome}}", content: "Vou parar de escrever. Para sair: {{link_saida}}" },
];

// Hora de parede em São Paulo (UTC-3, sem horário de verão desde 2019).
const sp = (isoLocal: string) => new Date(`${isoLocal}:00-03:00`);
const localLabel = (iso: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, weekday: "short", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day}/${p.month} ${p.hour}:${p.minute}`;
};

interface Scenario {
  db: FakeDb;
  setNow: (d: Date) => void;
  now: () => Date;
  resend: Row[];
  ai: number;
  restore: () => void;
}

function scenario(opts: {
  start: Date;
  steps?: Row[];
  contact?: Row;
  replyClosesCadence?: boolean;
}): Scenario {
  let current = opts.start;
  const db = new FakeDb({ clock: () => current, replyClosesCadence: opts.replyClosesCadence });
  db.seed("followup_sequences", [{
    id: "seq-b2b", name: "Cadência B2B · 14 dias", status: "active", timezone: TZ,
    send_window: { days: [true, true, true, true, true, false, false], start: "08:00", end: "18:00" },
    ttl_days: 21, max_attempts: (opts.steps ?? B2B_14D).length, on_reply_behavior: "cancel",
    trigger_config: { audience: "b2b", template: "b2b_14d" }, post_actions: { on_convert: "nothing", on_no_reply: "tag_cold" },
  }]);
  db.seed("followup_steps", (opts.steps ?? B2B_14D).map((s, i) => ({
    id: `step-${i}`, sequence_id: "seq-b2b", position: i, delay_type: "fixed", content_type: "text", media_urls: [], subject: null, ...s,
  })));
  db.seed("contacts", [{
    id: "c1", name: "Ana Souza", company: "Acme Tecnologia", phone: "5548999990001", status: "novo", is_blacklisted: false,
    audience: "b2b", owner_id: "sdr-1", whatsapp_valid: true, tags: [], unsubscribe_token: "tok-ana",
    custom_fields: { email: "ana@acme.com.br", linkedin: "linkedin.com/in/ana-souza" },
    ...(opts.contact ?? {}),
  }]);
  db.seed("followup_enrollments", [{
    id: "e1", contact_id: "c1", sequence_id: "seq-b2b", status: "active", current_step: 0,
    enrolled_at: opts.start.toISOString(), next_send_at: opts.start.toISOString(), variables: {},
  }]);
  db.seed("whatsapp_instances", [{ id: "inst-1", is_active: true, status: "connected", is_default: true }]);
  db.seed("provider_secrets", [{ provider: "resend", api_key: "re_test" }]);
  db.seed("app_settings", [
    { key: "resend_from_email", value: "sdr@nossaempresa.com.br" },
    { key: "resend_from_name", value: "Time Comercial" },
    // Sem ZeroBounce no teste: a exigência de verificação fica desligada (o passo de e-mail tem teste próprio).
    { key: "email_require_verification", value: "off" },
  ]);

  const s: Scenario = { db, setNow: (d) => { current = d; }, now: () => current, resend: [], ai: 0, restore: () => {} };
  const realFetch = globalThis.fetch;
  const env = { LOVABLE_API_KEY: Deno.env.get("LOVABLE_API_KEY"), SUPABASE_URL: Deno.env.get("SUPABASE_URL") };
  Deno.env.set("LOVABLE_API_KEY", "test-key");
  Deno.env.set("SUPABASE_URL", "https://proj.supabase.co");
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://ai.gateway.lovable.dev/")) {
      s.ai++;
      return Promise.resolve(Response.json({ choices: [{ message: { content: "Oi Ana, mensagem escrita pela IA." } }], usage: { prompt_tokens: 50, completion_tokens: 20 } }));
    }
    if (url === "https://api.resend.com/emails") {
      s.resend.push({ ...JSON.parse(String(init?.body)), at: current.toISOString() });
      return Promise.resolve(Response.json({ id: `re_${s.resend.length}` }));
    }
    return Promise.reject(new Error(`fetch inesperado no teste: ${url}`));
  }) as typeof fetch;
  s.restore = () => {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  };
  return s;
}

// Roda o cron de hora em hora de `from` até `to` (inclusive). beforeTick permite injetar um evento (resposta).
async function runCron(s: Scenario, from: Date, to: Date, beforeTick?: (tick: Date) => void): Promise<void> {
  for (let t = from.getTime(); t <= to.getTime(); t += HOUR) {
    const tick = new Date(t);
    beforeTick?.(tick);
    s.setNow(tick);
    await runDue(s.db.client, { clock: () => s.now(), pauseMs: 0 });
  }
}

type Touch = { at: string; kind: string };

// Tudo o que saiu para o lead: tarefas do SDR e mensagens automáticas (WhatsApp pela Evolution, e-mail pelo Resend).
function touches(s: Scenario): Touch[] {
  const tasks = s.db.rows("sdr_tasks").map((t) => ({ at: String(t.due_at), kind: `tarefa:${t.type}` }));
  const wa = s.db.evolution.map((e) => ({ at: e.at, kind: "whatsapp" }));
  const mail = s.resend.map((e) => ({ at: String(e.at), kind: "email" }));
  return [...tasks, ...wa, ...mail].sort((a, b) => a.at.localeCompare(b.at) || a.kind.localeCompare(b.kind));
}

const label = (ts: Touch[]) => ts.map((t) => `${localLabel(t.at)} ${t.kind}`);

function assertWithinWindowAndOnePerDay(ts: Touch[]): void {
  const perDay = new Map<string, number>();
  for (const t of ts) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, weekday: "short", hour: "2-digit", hour12: false, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(t.at)).map((x) => [x.type, x.value]));
    assert(!["Sat", "Sun"].includes(p.weekday), `${t.kind} saiu no fim de semana (${localLabel(t.at)})`);
    const h = Number(p.hour) % 24;
    assert(h >= 8 && h < 18, `${t.kind} saiu fora da janela 8h-18h (${localLabel(t.at)})`);
    if (t.kind === "whatsapp" || t.kind === "email") {
      const day = `${p.year}-${p.month}-${p.day}`;
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
  }
  for (const [day, n] of perDay) assert(n <= 1, `${n} toques automáticos no dia ${day}`);
}

// Segunda-feira, 9/11/2026, 9h em São Paulo: a matrícula entra e o cron já está rodando.
const MONDAY_9H = sp("2026-11-09T09:00");

Deno.test("cadência B2B 14 dias: cada passo sai no dia útil certo, dentro da janela, com 1 toque automático por dia", async () => {
  const s = scenario({ start: MONDAY_9H });
  try {
    await runCron(s, MONDAY_9H, sp("2026-11-27T18:00"));

    // Atraso relativo ao passo anterior, empurrado para dentro da janela (dias úteis, 8h-18h).
    assertEquals(label(touches(s)), [
      "Mon 09/11 09:00 tarefa:linkedin_connect", // D1: convite (tarefa não conta no limite de toque)
      "Mon 09/11 10:00 email", //                   D1: e-mail de abertura (rodada seguinte do cron)
      "Wed 11/11 10:00 tarefa:call", //             D3: +2 dias
      "Wed 11/11 11:00 whatsapp", //                D3: mesmo dia, depois da ligação
      "Fri 13/11 11:00 email", //                   D5: +2 dias, "Re:" no mesmo fio
      "Mon 16/11 08:00 tarefa:linkedin_message", // D7 caía no domingo: vai para a abertura da janela de segunda
      "Thu 19/11 08:00 whatsapp", //                +3 dias
      "Mon 23/11 08:00 email", //                   +4 dias: encerramento com link de saída
    ]);
    assertWithinWindowAndOnePerDay(touches(s));

    // LinkedIn e ligação viram tarefa do SDR com a mensagem pronta e o atalho; nada sai pela Evolution por eles.
    const tasks = s.db.rows("sdr_tasks");
    assertEquals(tasks.map((t) => t.type), ["linkedin_connect", "call", "linkedin_message"]);
    assert(tasks.every((t) => t.owner_id === "sdr-1" && t.enrollment_id === "e1" && t.contact_id === "c1"));
    assertStringIncludes(String(tasks[0].body), "Perfil: https://linkedin.com/in/ana-souza");
    assertStringIncludes(String(tasks[1].body), "Telefone: +5548999990001");
    assertEquals(s.db.evolution.map((e) => e.phone_number), ["5548999990001", "5548999990001"]);

    // E-mail: 3 envios; o "Re:" cita o Message-ID do primeiro e o último leva o link de saída do contato.
    assertEquals(s.resend.length, 3);
    assertEquals(s.resend[1].subject, "Re: Acme Tecnologia: uma ideia rápida");
    const firstId = (s.resend[0].headers as Row)["Message-ID"];
    assertEquals((s.resend[1].headers as Row)["In-Reply-To"], firstId);
    assertStringIncludes(String(s.resend[2].text), "https://proj.supabase.co/functions/v1/unsubscribe?t=tok-ana");
    assertEquals(s.ai, 2); // só os dois passos com instrução de IA chamam o gateway

    // Fim sem resposta: matrícula concluída e a ação pós-cadência marca o lead como frio.
    const e = s.db.get("followup_enrollments", "e1")!;
    assertEquals(e.status, "completed");
    assertEquals(s.db.get("contacts", "c1")!.tags, ["frio"]);
    assertEquals(s.db.rows("followup_logs").filter((l) => l.action === "sent" || l.action === "task").length, 8);
  } finally {
    s.restore();
  }
});

for (const viaTrigger of [true, false]) {
  const how = viaTrigger ? "pelo trigger do banco" : "pela rede de segurança do processador (sem trigger)";
  Deno.test(`lead responde no D5: nenhum passo posterior sai e a matrícula fecha ${how}`, async () => {
    const s = scenario({ start: MONDAY_9H, replyClosesCadence: viaTrigger });
    const replyAt = sp("2026-11-13T10:30"); // sexta, meia hora antes do e-mail do D5
    let replied = false;
    try {
      await runCron(s, MONDAY_9H, sp("2026-11-27T18:00"), (tick) => {
        if (!replied && tick >= replyAt) {
          s.setNow(replyAt);
          s.db.insertRow("conversation_messages", { contact_id: "c1", direction: "inbound", channel: "whatsapp", content: "Oi, pode me ligar amanhã?" });
          replied = true;
        }
      });

      const ts = touches(s);
      assertEquals(label(ts), [
        "Mon 09/11 09:00 tarefa:linkedin_connect",
        "Mon 09/11 10:00 email",
        "Wed 11/11 10:00 tarefa:call",
        "Wed 11/11 11:00 whatsapp",
      ]);
      assert(ts.every((t) => t.at < replyAt.toISOString()), "saiu toque depois da resposta");
      const e = s.db.get("followup_enrollments", "e1")!;
      assertEquals(e.status, "replied");
      assertEquals(e.current_step, 4); // parou no e-mail do D5, que não saiu
      // Respondeu: sem tag de frio (on_convert = nothing).
      assertEquals(s.db.get("contacts", "c1")!.tags, []);
      if (!viaTrigger) assert(s.db.rows("followup_logs").some((l) => l.action === "replied"), "processador não registrou a resposta");
    } finally {
      s.restore();
    }
  });
}

Deno.test("dois toques automáticos no mesmo dia: o segundo espera o próximo dia útil", async () => {
  const tuesday = sp("2026-11-10T10:00");
  const s = scenario({
    start: tuesday,
    steps: [
      { channel: "email", delay_value: 0, delay_unit: "days", subject: "Oi {{primeiro_nome}}", content: "Primeiro toque." },
      { channel: "whatsapp", delay_value: 0, delay_unit: "days", content: "Segundo toque." },
    ],
  });
  try {
    await runCron(s, tuesday, sp("2026-11-12T18:00"));
    assertEquals(label(touches(s)), ["Tue 10/11 10:00 email", "Wed 11/11 08:00 whatsapp"]);
    assert(s.db.rows("followup_logs").some((l) => l.action === "postponed" && String(l.reason).includes("já recebeu um toque hoje")));
  } finally {
    s.restore();
  }
});

// ── Opt-out e supressão: nada sai e a matrícula é cancelada ──

const SINGLE = (channel: string): Row[] => [
  { channel, delay_value: 0, delay_unit: "days", subject: channel === "email" ? "Oi" : "Enviar convite no LinkedIn", content: "Oi {{primeiro_nome}}." },
  { channel: "whatsapp", delay_value: 1, delay_unit: "days", content: "Segundo passo." },
];

const OPT_OUT_CASES: Array<{ name: string; channel: string; contact?: Row; suppression?: Row; reason: string }> = [
  { name: "status optout, passo de WhatsApp", channel: "whatsapp", contact: { status: "optout" }, reason: "Pediu para não receber" },
  { name: "status optout, passo de e-mail", channel: "email", contact: { status: "optout" }, reason: "Pediu para não receber" },
  { name: "telefone na suppression_list (sem o 9º dígito), passo de WhatsApp", channel: "whatsapp", suppression: { phone: "554899990001", reason: "optout" }, reason: "lista de supressão" },
  { name: "e-mail na suppression_list, passo de e-mail", channel: "email", suppression: { email: "ANA@acme.com.br", reason: "optout" }, reason: "lista de supressão" },
  { name: "telefone na suppression_list, passo de tarefa do LinkedIn", channel: "linkedin_task", suppression: { phone: "5548999990001", reason: "optout" }, reason: "lista de supressão" },
];

for (const c of OPT_OUT_CASES) {
  Deno.test(`follow-up não envia a quem saiu (${c.name}): matrícula cancelada`, async () => {
    const s = scenario({ start: MONDAY_9H, steps: SINGLE(c.channel), contact: c.contact });
    if (c.suppression) s.db.seed("suppression_list", [c.suppression]);
    try {
      await runCron(s, MONDAY_9H, sp("2026-11-13T18:00"));
      assertEquals(touches(s), []);
      assertEquals(s.db.evolution.length, 0);
      assertEquals(s.resend.length, 0);
      assertEquals(s.ai, 0);
      assertEquals(s.db.rows("conversation_messages").length, 0);
      const e = s.db.get("followup_enrollments", "e1")!;
      assertEquals(e.status, "cancelled");
      assertEquals(e.current_step, 0);
      const log = s.db.rows("followup_logs").find((l) => l.action === "cancelled");
      assertStringIncludes(String(log?.reason), c.reason);
    } finally {
      s.restore();
    }
  });
}

Deno.test("controle: o mesmo passo de WhatsApp sai para contato liberado", async () => {
  const s = scenario({ start: MONDAY_9H, steps: SINGLE("whatsapp") });
  try {
    await runCron(s, MONDAY_9H, sp("2026-11-09T12:00"));
    assertEquals(label(touches(s)), ["Mon 09/11 09:00 whatsapp"]);
    assertEquals(s.db.get("followup_enrollments", "e1")!.status, "active");
  } finally {
    s.restore();
  }
});
