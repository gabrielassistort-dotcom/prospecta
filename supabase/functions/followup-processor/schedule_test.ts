import { assertEquals } from "jsr:@std/assert@1";
import {
  asChannel,
  B2C_MANUAL_TITLE,
  b2cManualChannel,
  followupSystemPrompt,
  contactVars,
  decideStep,
  fillTemplate,
  isMobileBR,
  nextWindowStart,
  renderTemplate,
  scheduleNext,
  taskBody,
  taskTypeFor,
  touchedToday,
} from "../_shared/followup_schedule.ts";

const TZ = "America/Sao_Paulo"; // UTC-3, sem horário de verão
const UTEIS = { days: [true, true, true, true, true, false, false], start: "08:00", end: "18:00" };
// 21/10/2026 é quarta-feira.
const QUA_11H = new Date("2026-10-21T14:00:00Z");
const QUA_19H = new Date("2026-10-21T22:00:00Z");
const SEX_19H = new Date("2026-10-23T22:00:00Z");
const iso = (d: Date) => d.toISOString();

Deno.test("dentro da janela roda; depois das 18h vai para 8h do próximo dia útil", () => {
  assertEquals(decideStep({ channel: "email", now: QUA_11H, tz: TZ, window: UTEIS, accountTouchedToday: false }), { action: "run" });
  const d = decideStep({ channel: "email", now: QUA_19H, tz: TZ, window: UTEIS, accountTouchedToday: false });
  assertEquals(d.action === "wait" && d.reason, "fora_da_janela");
  assertEquals(d.action === "wait" && iso(d.until), "2026-10-22T11:00:00.000Z");
});

Deno.test("sexta à noite pula o fim de semana", () => {
  assertEquals(iso(nextWindowStart(UTEIS, TZ, SEX_19H)), "2026-10-26T11:00:00.000Z");
});

Deno.test("1 toque por dia: lead já tocado hoje adia para amanhã; tarefa do SDR não espera", () => {
  const ctx = { now: QUA_11H, tz: TZ, window: UTEIS, lastOutboundAt: "2026-10-21T12:30:00Z", accountTouchedToday: false };
  const d = decideStep({ ...ctx, channel: "whatsapp" });
  assertEquals(d.action === "wait" && d.reason, "ja_tocado_hoje");
  assertEquals(d.action === "wait" && iso(d.until), "2026-10-22T11:00:00.000Z");
  assertEquals(decideStep({ ...ctx, channel: "linkedin_task" }), { action: "run" });
});

Deno.test("toque de ontem à noite (no fuso) não conta como hoje", () => {
  assertEquals(touchedToday("2026-10-21T02:00:00Z", TZ, QUA_11H), false); // 20/10 23h em SP
  assertEquals(touchedToday("2026-10-21T03:30:00Z", TZ, QUA_11H), true); // 21/10 00h30 em SP
});

Deno.test("colisão de conta: outro decisor da empresa tocado hoje adia; na sexta vai para segunda", () => {
  const d = decideStep({ channel: "email", now: QUA_11H, tz: TZ, window: UTEIS, accountTouchedToday: true });
  assertEquals(d.action === "wait" && d.reason, "colisao_conta");
  assertEquals(d.action === "wait" && iso(d.until), "2026-10-22T11:00:00.000Z");
  const sex = decideStep({ channel: "email", now: new Date("2026-10-23T15:00:00Z"), tz: TZ, window: UTEIS, accountTouchedToday: true });
  assertEquals(sex.action === "wait" && iso(sex.until), "2026-10-26T11:00:00.000Z");
});

Deno.test("próximo passo: D+2 cai na sexta; D+3 a partir da sexta cai na segunda", () => {
  assertEquals(iso(scheduleNext(UTEIS, TZ, QUA_11H, { delay_value: 2, delay_unit: "days" })), "2026-10-23T14:00:00.000Z");
  assertEquals(iso(scheduleNext(UTEIS, TZ, new Date("2026-10-23T14:00:00Z"), { delay_value: 3, delay_unit: "days" })), "2026-10-26T14:00:00.000Z");
  assertEquals(iso(scheduleNext(UTEIS, TZ, QUA_11H, { delay_value: 0, delay_unit: "days" })), iso(QUA_11H));
  assertEquals(iso(scheduleNext(UTEIS, TZ, QUA_11H, { delay_value: 2, delay_unit: "hours", delay_type: "random" }, () => 0)), "2026-10-21T16:00:00.000Z");
});

Deno.test("canal: padrão WhatsApp; tarefa do LinkedIn vira convite ou mensagem pelo título", () => {
  assertEquals(asChannel(undefined), "whatsapp");
  assertEquals(asChannel("call_task"), "call_task");
  assertEquals(taskTypeFor("linkedin_task", "Enviar convite no LinkedIn"), "linkedin_connect");
  assertEquals(taskTypeFor("linkedin_task", "Mandar mensagem"), "linkedin_message");
  assertEquals(taskTypeFor("call_task"), "call");
  assertEquals(taskTypeFor("email"), null);
});

Deno.test("WhatsApp só para celular", () => {
  assertEquals(isMobileBR("+55 (11) 98765-4321"), true);
  assertEquals(isMobileBR("5511987654321"), true);
  assertEquals(isMobileBR("1187654321"), true); // celular antigo sem o 9
  assertEquals(isMobileBR("1133334444"), false); // fixo
  assertEquals(isMobileBR(""), false);
});

Deno.test("variáveis: troca as conhecidas e deixa {{link_saida}} para o e-mail", () => {
  assertEquals(renderTemplate("Oi {{primeiro_nome}}, da {{ empresa }}. {{link_saida}}", { primeiro_nome: "Ana", empresa: "Acme" }), "Oi Ana, da Acme. {{link_saida}}");
});

Deno.test("corpo da tarefa traz a mensagem e o atalho", () => {
  assertEquals(taskBody("call", "Roteiro", { phone: "5511987654321" }), "Roteiro\n\nTelefone: +5511987654321");
  assertEquals(taskBody("linkedin_connect", "Oi", { custom_fields: { linkedin: "linkedin.com/in/ana" } }), "Oi\n\nPerfil: https://linkedin.com/in/ana");
  assertEquals(taskBody("instagram_dm", "", { custom_fields: { instagram: "@ana" } }), "Perfil: https://instagram.com/ana");
});

Deno.test("lead 'Sem nome' e sem empresa: nome e empresa vazios", () => {
  const v = contactVars({ name: "Sem nome", company: null, phone: "5511987654321" });
  assertEquals([v.nome, v.primeiro_nome, v.empresa], ["", "", ""]);
  assertEquals(contactVars({ name: "  Ana Souza ", company: " Acme " }).primeiro_nome, "Ana");
});

Deno.test("fillTemplate tira a saudação de forma limpa quando falta nome ou empresa", () => {
  const vazio = contactVars({ name: "Sem nome", company: "" });
  const casos: Array<[string, string]> = [
    ["Oi {{nome}}, tudo bem?", "Oi, tudo bem?"],
    ["Olá {{primeiro_nome}}!", "Olá!"],
    ["{{primeiro_nome}}, tudo bem?", "Tudo bem?"],
    ["Bom dia, {{nome}}! Tudo certo?", "Bom dia! Tudo certo?"],
    ["Oi {{nome}} da {{empresa}}, tudo bem?", "Oi, tudo bem?"],
    ["Oi {{ primeiro_nome }} , vi que a {{empresa}} contratou.", "Oi, vi que contratou."],
    ["Oi {{nome}},\n\nvi seu perfil.", "Oi,\n\nvi seu perfil."],
    ["Oi {{nome}}. {{link_saida}}", "Oi. {{link_saida}}"],
  ];
  for (const [entrada, saida] of casos) assertEquals(fillTemplate(entrada, vazio), saida, entrada);
});

Deno.test("fillTemplate com valores troca normal e não mexe no resto do texto", () => {
  const v = contactVars({ name: "Ana Souza", company: "Acme" });
  assertEquals(fillTemplate("Oi {{primeiro_nome}} da {{empresa}}, tudo bem?  {{link_saida}}", v), "Oi Ana da Acme, tudo bem?  {{link_saida}}");
  assertEquals(fillTemplate("Linha 1\n\nLinha 2", v), "Linha 1\n\nLinha 2");
});

Deno.test("contactVars traz resumo da empresa e só cita gatilho de post ou comentário", () => {
  const post = contactVars({ name: "Ana", custom_fields: { company_description: "Clínica de estética em Floripa", discovery_context: { snippet: "alguém indica harmonização?", snippet_kind: "post" } } });
  assertEquals(post.resumo_empresa, "Clínica de estética em Floripa");
  assertEquals(post.gatilho, "alguém indica harmonização?");
  const bio = contactVars({ name: "Ana", custom_fields: { discovery_context: { snippet: "Perfil que o Instagram relaciona a @x", snippet_kind: "sintetico" } } });
  assertEquals(bio.gatilho, "");
});

Deno.test("B2C sem consentimento que não respondeu: WhatsApp vira tarefa manual (Instagram ou ligação)", () => {
  const base = { audience: "b2c", legal_basis: "legitimo_interesse", first_reply_at: null };
  assertEquals(b2cManualChannel("whatsapp", { ...base, custom_fields: { instagram: "@maria" } }), "instagram_task");
  assertEquals(b2cManualChannel("whatsapp", { ...base, custom_fields: { instagram_url: "https://instagram.com/maria" } }), "instagram_task");
  assertEquals(b2cManualChannel("whatsapp", { ...base, custom_fields: {} }), "call_task");
  assertEquals(b2cManualChannel("whatsapp", { ...base, legal_basis: "cliente", custom_fields: null }), "call_task");
});

Deno.test("WhatsApp automático segue para B2C com consentimento, B2C que já respondeu, B2B e público desconhecido", () => {
  assertEquals(b2cManualChannel("whatsapp", { audience: "b2c", legal_basis: "consentimento" }), null);
  assertEquals(b2cManualChannel("whatsapp", { audience: "b2c", legal_basis: "legitimo_interesse", first_reply_at: "2026-10-20T12:00:00Z" }), null);
  assertEquals(b2cManualChannel("whatsapp", { audience: "b2b", legal_basis: "legitimo_interesse" }), null);
  assertEquals(b2cManualChannel("whatsapp", { audience: null }), null);
  // Outros canais não mudam (e-mail, tarefa).
  assertEquals(b2cManualChannel("email", { audience: "b2c", legal_basis: "legitimo_interesse" }), null);
  assertEquals(b2cManualChannel("call_task", { audience: "b2c", legal_basis: "legitimo_interesse" }), null);
  assertEquals(taskTypeFor("instagram_task"), "instagram_dm");
  assertEquals(taskTypeFor("call_task"), "call");
  assertEquals(B2C_MANUAL_TITLE.call_task.includes("B2C sem consentimento"), true);
});

Deno.test("prompt da IA proíbe prova social inventada e gatilho fora das variáveis, acima do texto do usuário", () => {
  const sem = followupSystemPrompt("Canal: WhatsApp.", "Cite que ajudamos 200 clientes a crescer 30%", { gatilho: "" });
  assertEquals(sem.includes("NUNCA invente prova social"), true);
  assertEquals(sem.includes("Não há gatilho: NÃO cite post"), true);
  // As travas vêm depois das instruções do usuário.
  assertEquals(sem.indexOf("TRAVAS") > sem.indexOf("Cite que ajudamos"), true);
  const com = followupSystemPrompt("Canal: WhatsApp.", "Retome a conversa", { gatilho: "Alguém indica contador em Floripa?" });
  assertEquals(com.includes('"Alguém indica contador em Floripa?"'), true);
  assertEquals(com.includes("Não cite nenhum outro post"), true);
});
