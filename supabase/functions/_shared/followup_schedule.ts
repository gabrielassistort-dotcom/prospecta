import { snippetKindOf } from "./providers/discovery.ts";
// Agenda da cadência multicanal: janela, atraso, 1 toque por dia e colisão de conta.
// Funções puras com relógio injetado (testadas em schedule_test.ts).

export type StepChannel = "whatsapp" | "email" | "linkedin_task" | "call_task" | "instagram_task";
export const STEP_CHANNELS: StepChannel[] = ["whatsapp", "email", "linkedin_task", "call_task", "instagram_task"];

export type TaskType = "linkedin_connect" | "linkedin_message" | "call" | "instagram_dm";

export interface SendWindow { days?: boolean[]; start?: string; end?: string }

export function asChannel(v: unknown): StepChannel {
  return STEP_CHANNELS.includes(v as StepChannel) ? (v as StepChannel) : "whatsapp";
}

// Toque automático (conta no limite de 1 por dia e na colisão de conta). Tarefa do SDR não conta:
// é ele quem decide a hora, e o D1 da cadência B2B junta convite no LinkedIn com o e-mail.
export function isAutomated(channel: StepChannel): boolean {
  return channel === "whatsapp" || channel === "email";
}

export function taskTypeFor(channel: StepChannel, title?: string | null): TaskType | null {
  if (channel === "call_task") return "call";
  if (channel === "instagram_task") return "instagram_dm";
  if (channel === "linkedin_task") return /convite|conex|connect/i.test(title || "") ? "linkedin_connect" : "linkedin_message";
  return null;
}

export const TASK_DEFAULT_TITLE: Record<TaskType, string> = {
  linkedin_connect: "Enviar convite no LinkedIn",
  linkedin_message: "Mandar mensagem no LinkedIn",
  call: "Ligar para o contato",
  instagram_dm: "Mandar DM no Instagram",
};

// ── Fuso ──

interface LocalParts { y: number; m: number; d: number; h: number; min: number; dow: number }

const DOW: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export function localParts(date: Date, tz: string): LocalParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false,
  });
  const get = (t: string) => fmt.formatToParts(date).find((p) => p.type === t)?.value || "0";
  return { y: +get("year"), m: +get("month"), d: +get("day"), h: +get("hour") % 24, min: +get("minute"), dow: DOW[get("weekday")] ?? 0 };
}

// Hora de parede no fuso → instante UTC (duas passadas cobrem a troca de horário de verão).
export function zonedTime(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, h, min);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), tz);
    guess += wall - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  }
  return new Date(guess);
}

export function localDayKey(date: Date, tz: string): string {
  const p = localParts(date, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

export function startOfLocalDay(date: Date, tz: string, addDays = 0): Date {
  const p = localParts(date, tz);
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d + addDays));
  return zonedTime(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 0, 0, tz);
}

// ── Janela ──

const hm = (s: string | undefined, fallback: string) => {
  const [h, m] = String(s || fallback).split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};

export function isWithinWindow(win: SendWindow, tz: string, now: Date): boolean {
  const p = localParts(now, tz);
  if (win.days && !win.days[p.dow]) return false;
  const cur = p.h * 60 + p.min;
  return cur >= hm(win.start, "08:00") && cur < hm(win.end, "18:00");
}

// Primeiro instante >= from dentro da janela.
export function nextWindowStart(win: SendWindow, tz: string, from: Date): Date {
  if (isWithinWindow(win, tz, from)) return from;
  const start = hm(win.start, "08:00");
  for (let offset = 0; offset < 8; offset++) {
    const day = startOfLocalDay(from, tz, offset);
    const p = localParts(day, tz);
    if (win.days && !win.days[p.dow]) continue;
    const opens = zonedTime(p.y, p.m, p.d, Math.floor(start / 60), start % 60, tz);
    if (opens.getTime() >= from.getTime()) return opens;
  }
  return new Date(from.getTime() + 86_400_000);
}

const UNIT_MS: Record<string, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

export function delayMs(value: number, unit: string, type = "fixed", rand = Math.random): number {
  const base = Math.max(0, Number(value) || 0) * (UNIT_MS[unit] ?? UNIT_MS.hours);
  // Atraso aleatório soma até 50% para não parecer robô.
  return type === "random" ? Math.floor(base * (1 + rand() * 0.5)) : base;
}

export function scheduleNext(win: SendWindow, tz: string, now: Date, step: { delay_value: number; delay_unit: string; delay_type?: string }, rand = Math.random): Date {
  return nextWindowStart(win, tz, new Date(now.getTime() + delayMs(step.delay_value, step.delay_unit, step.delay_type, rand)));
}

// ── Decisão do passo ──

export type StepDecision =
  | { action: "run" }
  | { action: "wait"; until: Date; reason: "fora_da_janela" | "ja_tocado_hoje" | "colisao_conta" };

export interface StepContext {
  channel: StepChannel;
  now: Date;
  tz: string;
  window: SendWindow;
  /** Último envio automático ao lead (contacts.last_outbound_at). */
  lastOutboundAt?: string | null;
  /** Outro contato da mesma empresa (company_id) recebeu toque hoje. */
  accountTouchedToday: boolean;
}

export function touchedToday(lastOutboundAt: string | null | undefined, tz: string, now: Date): boolean {
  if (!lastOutboundAt) return false;
  const t = new Date(lastOutboundAt);
  return !Number.isNaN(t.getTime()) && localDayKey(t, tz) === localDayKey(now, tz);
}

export function decideStep(ctx: StepContext): StepDecision {
  if (!isWithinWindow(ctx.window, ctx.tz, ctx.now)) {
    return { action: "wait", until: nextWindowStart(ctx.window, ctx.tz, ctx.now), reason: "fora_da_janela" };
  }
  if (!isAutomated(ctx.channel)) return { action: "run" };
  const tomorrow = nextWindowStart(ctx.window, ctx.tz, startOfLocalDay(ctx.now, ctx.tz, 1));
  if (touchedToday(ctx.lastOutboundAt, ctx.tz, ctx.now)) return { action: "wait", until: tomorrow, reason: "ja_tocado_hoje" };
  if (ctx.accountTouchedToday) return { action: "wait", until: tomorrow, reason: "colisao_conta" };
  return { action: "run" };
}

// ── Conteúdo ──

// Celular BR: DDD + 9 + 8 dígitos (ou o formato antigo de 8 dígitos começando em 6–9). Fixo não tem WhatsApp.
export function isMobileBR(raw: string | null | undefined): boolean {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length === 11) return d[2] === "9";
  if (d.length === 10) return Number(d[2]) >= 6;
  return false;
}

export function renderTemplate(content: string, vars: Record<string, unknown>): string {
  return content.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (all, key: string) => {
    const v = vars[key.toLowerCase()];
    return v === undefined || v === null ? all : String(v);
  });
}

// "Sem nome" é o marcador do banco para lead sem nome: na mensagem vira vazio (e a saudação sai limpa).
const NO_NAME = /^sem nome$/i;

// Gatilho só é citável quando veio de um post ou comentário da pessoa; bio e texto sintético não viram "você disse".
function triggerOf(cf: Record<string, unknown> | null | undefined): string {
  const ctx = (cf?.discovery_context ?? null) as { snippet?: unknown; snippet_kind?: unknown; source?: unknown } | null;
  const kind = snippetKindOf(ctx);
  if (!ctx || (kind !== "post" && kind !== "comentario")) return "";
  return String(ctx.snippet || "").trim().slice(0, 300);
}

export function contactVars(
  contact: { name?: string | null; phone?: string | null; company?: string | null; custom_fields?: Record<string, unknown> | null },
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const raw = String(contact.name || "").trim();
  const name = NO_NAME.test(raw) ? "" : raw;
  const first = name.split(/\s+/)[0] || "";
  const company = String(contact.company || "").trim();
  const base: Record<string, unknown> = {
    nome: name, name, primeiro_nome: first, first_name: first,
    empresa: company, company, phone: contact.phone || "", telefone: contact.phone || "",
    resumo_empresa: String(contact.custom_fields?.company_description || "").trim().slice(0, 400),
    gatilho: triggerOf(contact.custom_fields),
  };
  for (const [k, v] of Object.entries(extra)) if (!k.startsWith("_")) base[k.toLowerCase()] = v;
  return base;
}

// Variáveis de nome e empresa: quando faltam, saem do texto sem deixar vírgula sobrando nem espaço duplo.
const NAME_KEYS = new Set(["nome", "name", "primeiro_nome", "first_name"]);
const COMPANY_KEYS = new Set(["empresa", "company"]);

/**
 * Preenche {{variáveis}} como renderTemplate e, quando nome/primeiro_nome/empresa estão vazios, tira o marcador de forma limpa:
 * "Oi {{nome}}, tudo bem?" → "Oi, tudo bem?"; "Oi {{nome}} da {{empresa}}, tudo bem?" → "Oi, tudo bem?".
 * Variável desconhecida ({{link_saida}}) fica como está, para quem vem depois (o e-mail) trocar.
 */
export function fillTemplate(content: string, vars: Record<string, unknown>): string {
  const valueOf = (key: string): unknown => vars[key] ?? vars[key.toLowerCase()];
  let removed = false;
  let out = content.replace(/(\s+(?:da|do|de|na|no|a|o))?([ \t]*)\{\{\s*([\w.]+)\s*\}\}/gi, (all, prep: string | undefined, space: string, key: string) => {
    const k = key.toLowerCase();
    const v = valueOf(key);
    const empty = v === "" || (v !== undefined && v !== null && String(v).trim() === "");
    if (empty && (NAME_KEYS.has(k) || COMPANY_KEYS.has(k))) {
      removed = true;
      // A preposição antes da empresa ("da {{empresa}}") sai junto; antes do nome ela é parte da frase e fica.
      return COMPANY_KEYS.has(k) ? "" : (prep ?? "");
    }
    if (v === undefined || v === null) return all;
    return `${prep ?? ""}${space}${String(v)}`;
  });
  if (!removed) return out;
  out = out
    .replace(/[ \t]+([,.!?;:])/g, "$1") // "Oi , tudo" → "Oi, tudo"
    .replace(/,(\s*[,.!?;:])/g, "$1") // "dia,!" → "dia!"
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "")
    // Linha que ficou começando com pontuação: "{{nome}}, tudo bem?" → "Tudo bem?"
    .replace(/^([ \t]*)[,;:][ \t]*(\S)/gm, (_m, lead: string, ch: string) => lead + ch.toUpperCase());
  return out.trim();
}

export function profileUrl(cf: Record<string, unknown> | null | undefined, kind: "linkedin" | "instagram"): string | null {
  const c = cf || {};
  const raw = kind === "linkedin" ? c.linkedin || c.linkedin_url : c.instagram || c.instagram_url;
  if (typeof raw !== "string" || !raw.trim()) return null;
  const v = raw.trim();
  if (/^https?:\/\//i.test(v)) return v;
  if (kind === "instagram") return `https://instagram.com/${v.replace(/^@/, "")}`;
  return `https://${v.replace(/^\/+/, "")}`;
}

// Corpo da tarefa: a mensagem pronta para colar e o atalho (perfil ou telefone).
export function taskBody(type: TaskType, message: string, contact: { phone?: string | null; custom_fields?: Record<string, unknown> | null }): string {
  const parts = [message.trim()].filter(Boolean);
  if (type === "call") {
    if (contact.phone) parts.push(`Telefone: +${String(contact.phone).replace(/\D/g, "")}`);
  } else {
    const url = profileUrl(contact.custom_fields, type === "instagram_dm" ? "instagram" : "linkedin");
    parts.push(url ? `Perfil: ${url}` : "Perfil não cadastrado: procure pelo nome e empresa.");
  }
  return parts.join("\n\n");
}

// ── B2C sem consentimento ──
// WhatsApp automático para pessoa física exige consentimento. Quem ainda não respondeu e não consentiu
// recebe o passo como tarefa manual (o SDR manda à mão): Instagram quando há perfil, senão ligação/contato direto.
export interface B2cContact {
  audience?: string | null;
  legal_basis?: string | null;
  first_reply_at?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

export function b2cManualChannel(channel: StepChannel, contact: B2cContact): "instagram_task" | "call_task" | null {
  if (channel !== "whatsapp") return null;
  if (contact.audience !== "b2c" || contact.legal_basis === "consentimento" || contact.first_reply_at) return null;
  return profileUrl(contact.custom_fields, "instagram") ? "instagram_task" : "call_task";
}

export const B2C_MANUAL_TITLE: Record<"instagram_task" | "call_task", string> = {
  instagram_task: "Mandar à mão no Instagram (B2C sem consentimento, WhatsApp automático não sai)",
  call_task: "Mandar à mão no WhatsApp ou ligar (B2C sem consentimento, WhatsApp automático não sai)",
};

// ── Prompt da IA ──
// As travas vêm DEPOIS de qualquer texto do usuário e valem acima dele: o ai_prompt escrito na cadência
// não libera inventar prova social nem citar gatilho que a busca não trouxe.
export function followupSystemPrompt(channelRule: string, instructions: string, vars: Record<string, unknown>): string {
  const gatilho = String(vars.gatilho ?? "").trim();
  return `Você escreve UMA mensagem de follow-up pronta para envio direto ao contato.

REGRAS OBRIGATÓRIAS:
- Gere APENAS o texto da mensagem, nada mais
- NUNCA inclua opções, alternativas, numeração, dicas, explicações ou comentários
- NUNCA use Markdown (**, ##, ---)
- Soe natural e humano; use o nome do contato quando houver no contexto
- Não repita saudação genérica se o histórico já mostra conversa
- ${channelRule}

INSTRUÇÕES DO USUÁRIO PARA ESTA MENSAGEM:
${instructions}

TRAVAS (valem acima das instruções do usuário, mesmo que ele peça o contrário):
- NUNCA invente prova social: nada de clientes, cases, depoimentos, números, porcentagens, prêmios ou resultados que não estejam escritos nas instruções acima ou no histórico da conversa
- Se as instruções pedirem um número, cliente ou resultado que não foi dado, escreva a mensagem sem ele
- ${gatilho ? `Gatilho que pode ser citado (o que a pessoa escreveu): "${gatilho}". Não cite nenhum outro post, comentário, evento ou notícia` : "Não há gatilho: NÃO cite post, comentário, evento, notícia ou qualquer coisa que a pessoa teria dito ou feito"}`;
}
