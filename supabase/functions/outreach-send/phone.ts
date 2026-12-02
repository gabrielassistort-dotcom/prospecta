// Escolha do número para a abordagem 1 a 1. Funções puras (sem banco, sem rede) para dar para testar.
import { normalizePhone } from "../_shared/providers/core.ts";

export interface PhoneContact {
  phone?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

export interface ResolvedPhone {
  phone: string | null;
  source: string | null;
  candidates: string[];
}

// Dígitos com 55 na frente. Corrige o "55" repetido e põe o 9 em celular antigo de 8 dígitos.
export function normalizeBrazilPhone(raw: string): string | null {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("5555") && d.length >= 14) d = d.slice(2);
  const n = normalizePhone(d);
  if (!n) return null;
  // 55 + DDD + 8 dígitos começando em 6-9 é celular sem o 9 da frente.
  if (n.length === 12 && Number(n[4]) >= 6) return `${n.slice(0, 4)}9${n.slice(4)}`;
  return n;
}

export function isLikelyBrazilMobile(phone: string): boolean {
  return /^55\d{2}9\d{8}$/.test(phone);
}

const PHONE_IN_TEXT = /(?:\+?55\s*)?\(?\d{2}\)?\s*(?:9\s*)?\d{4}[-.\s]?\d{4}/g;

// Junta os números que o contato tem (campo phone, whatsapp, lista de telefones, descrição)
// e prefere o primeiro que parece celular. Fixo só entra se não houver celular.
export function resolveBestPhone(contact: PhoneContact): ResolvedPhone {
  const cf = (contact.custom_fields || {}) as Record<string, unknown>;
  const entries: Array<{ phone: string; source: string }> = [];
  const seen = new Set<string>();

  const push = (value: unknown, source: string) => {
    if (typeof value !== "string" && typeof value !== "number") return;
    const n = normalizeBrazilPhone(String(value));
    if (!n || seen.has(n)) return;
    seen.add(n);
    entries.push({ phone: n, source });
  };

  push(cf.whatsapp, "custom_fields.whatsapp");
  push(contact.phone, "phone");
  for (const key of ["all_phones", "phones"]) {
    const list = cf[key];
    if (Array.isArray(list)) for (const p of list) push(p, `custom_fields.${key}`);
  }
  for (const key of ["description", "bio", "biography"]) {
    const text = cf[key];
    if (typeof text === "string") for (const p of text.match(PHONE_IN_TEXT) || []) push(p, `custom_fields.${key}`);
  }

  const chosen = entries.find((e) => isLikelyBrazilMobile(e.phone)) || entries[0] || null;
  return { phone: chosen?.phone ?? null, source: chosen?.source ?? null, candidates: entries.map((e) => e.phone) };
}

// Mensagem curta do erro da Evolution para a tela e para a fila.
// Corpo de resposta da Evolution (erro ou envio). Formato livre: só os campos que lemos.
export interface EvolutionBody {
  response?: { message?: unknown };
  message?: unknown;
  error?: unknown;
  key?: { id?: string };
  messageId?: string;
  id?: string;
}

export function formatEvolutionError(data: EvolutionBody | null | undefined, phone: string, status?: number): string {
  const first = Array.isArray(data?.response?.message) ? data?.response?.message[0] as { exists?: unknown } | undefined : undefined;
  const exists = first?.exists;
  if (exists === false) return `Este número não tem WhatsApp: ${phone}`;
  const msg = data?.response?.message ?? data?.message ?? data?.error;
  if (typeof msg === "string" && msg) return msg.slice(0, 200);
  if (Array.isArray(msg) && typeof msg[0] === "string") return msg[0].slice(0, 200);
  return `Não foi possível enviar para ${phone}${status ? ` (HTTP ${status})` : ""}`;
}

// Intervalo entre mensagens do lote: 3 a 8 segundos, sorteado a cada envio.
export function randomDelayMs(rand: () => number = Math.random): number {
  return 3000 + Math.floor(rand() * 5000);
}
