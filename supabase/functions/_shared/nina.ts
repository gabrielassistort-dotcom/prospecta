// Núcleo da entrega para a Nina (Nina Zernio), usado pelo botão da lista (deliver-nina) e pelo aquecimento
// automático (_shared/nina_auto.ts). Contrato da Nina: POST <nina_url> (lead-inbound) com Authorization: Bearer nina_...
// e uma lista de até 100 leads { id, name, phone, email, company, source, answers }. Idempotente por id: a Nina guarda
// o id antes de qualquer efeito e devolve "duplicado" na segunda vez, mesmo que a primeira não tenha mandado mensagem
// (sem modelo escolhido, erro no envio). Por isso cada tentativa que a Nina respondeu sem enviar gasta um id: a
// próxima vai com o id seguinte (ninaLeadId(contato, tentativa)). Resposta: { ok, resultados: [{ id, status,
// detalhe, contact_id }] }, status enviado | sem_primeiro_contato | duplicado | erro (HTTP 200, ou 207 com erro parcial).
// A Nina põe o primeiro nome na 1ª variável do modelo e source na 2ª: por isso source só leva o texto de origem
// (o do modelo de aquecimento da lista ou o padrão nina_origin_label), nunca o nome interno da lista.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const MAX_CONTACTS = 1000;
export const BATCH = 100;
export const TIMEOUT_MS = 30_000;
export const SKIP_STATUS = new Set(["optout", "perdido", "bloqueado", "descartado"]);

export interface Body { action?: unknown; contact_ids?: unknown; list_id?: unknown; whatsapp_only?: unknown }
export interface ContactRow {
  id: string; name: string | null; phone: string | null; company: string | null; city: string | null; status: string | null;
  audience: string | null; is_blacklisted: boolean | null; whatsapp_valid: boolean | null; list_id: string | null;
  custom_fields: Record<string, unknown> | null;
}
export type NinaStatus = "enviado" | "sem_primeiro_contato" | "duplicado" | "erro";
export type Outcome = { id: string; name: string; result: NinaStatus | "pulado"; detail?: string };

export const str = (v: unknown) => String(v ?? "").trim();

/**
 * Id do lead na Nina. O mesmo id nunca gera dois primeiros contatos; a tentativa só muda depois que a Nina
 * respondeu que NÃO enviou (erro do lead ou sem modelo), senão o reenvio voltaria "duplicado" sem mandar nada.
 */
export const ninaLeadId = (contactId: string, attempt = 1) =>
  attempt > 1 ? `prospecta-${contactId}-t${attempt}` : `prospecta-${contactId}`;

/** Marca gravada em custom_fields.nina. delivered_at só existe quando a Nina ficou com o lead de fato. */
export interface NinaMark {
  delivered_at?: string | null; status?: string | null; detail?: string | null; nina_contact_id?: string | null;
  error?: string | null; failed_at?: string | null; attempts?: number | null; auto?: boolean;
}
export const ninaMark = (c: Pick<ContactRow, "custom_fields">): NinaMark | null => {
  const m = c.custom_fields?.nina;
  return m && typeof m === "object" ? (m as NinaMark) : null;
};

/** Entregue = a Nina enviou o primeiro contato, ou já tinha este lead de um envio cujo retorno se perdeu. */
export function ninaDelivered(m: NinaMark | null): boolean {
  return !!m && !!m.delivered_at && (m.status === "enviado" || m.status === "duplicado");
}

/** Tentativas que a Nina respondeu sem enviar. Marca antiga (sem contador) com erro ou sem modelo conta 1. */
export function ninaFailedAttempts(m: NinaMark | null): number {
  if (!m || ninaDelivered(m)) return 0;
  const n = Math.floor(Number(m.attempts));
  if (Number.isFinite(n) && n > 0) return n;
  return m.error || m.status === "sem_primeiro_contato" ? 1 : 0;
}

type NinaAnswer = { status: NinaStatus; detail: string; ninaContactId: string | null };

/**
 * Marca nova do contato a partir da resposta da Nina para ele. got ausente = a Nina respondeu o lote mas não
 * devolveu este lead: fica como erro sem gastar o id (não dá para saber se ela o recebeu).
 */
export function nextNinaMark(prev: NinaMark | null, got: NinaAnswer | undefined, now: string, auto = false): NinaMark {
  const base = prev || {};
  const flag = auto ? { auto: true } : {};
  // Já tinha recebido o primeiro contato e a Nina só confirmou: a marca de entrega não muda (o teto conta por ela).
  if (ninaDelivered(prev) && (!got || got.status === "duplicado")) return { ...base };
  if (got?.status === "enviado" || got?.status === "duplicado") {
    return {
      ...base, delivered_at: base.delivered_at || now, status: got.status, detail: got.detail,
      nina_contact_id: got.ninaContactId ?? base.nina_contact_id ?? null, error: null, failed_at: null, ...flag,
    };
  }
  const spent = got ? ninaFailedAttempts(prev) + 1 : ninaFailedAttempts(prev);
  const detail = (got?.detail || "A Nina não devolveu resultado para este contato.").slice(0, 200);
  return {
    ...base, delivered_at: null, status: got?.status === "sem_primeiro_contato" ? "sem_primeiro_contato" : "erro", detail,
    nina_contact_id: got?.ninaContactId ?? base.nina_contact_id ?? null, error: detail, failed_at: now, attempts: spent, ...flag,
  };
}

export function hasWhatsApp(c: Pick<ContactRow, "whatsapp_valid" | "custom_fields">): boolean {
  return c.whatsapp_valid === true || (c.custom_fields?.whatsapp_check as { status?: unknown } | undefined)?.status === "verificado";
}

export function ninaLead(c: ContactRow, listName: string, originLabel: string, attempt = 1) {
  const cf = c.custom_fields || {};
  const answers: Record<string, string> = {
    origem: listName ? `Prospecta AI · ${listName}` : "Prospecta AI",
    cargo: str(cf.title || cf.cargo),
    cidade: str(c.city),
    instagram: str(cf.instagram),
    linkedin: str(cf.linkedin),
    site: str(cf.website),
    publico: str(c.audience || cf.audience),
  };
  for (const k of Object.keys(answers)) if (!answers[k]) delete answers[k];
  return {
    id: ninaLeadId(c.id, attempt),
    name: str(c.name) || null,
    phone: str(c.phone),
    email: str(cf.email).toLowerCase() || null,
    company: str(c.company) || null,
    source: originLabel || null,
    answers,
  };
}

/** Lê a resposta da lead-inbound e devolve o status de cada lead pelo id enviado. */
export function readResults(body: unknown): Map<string, { status: NinaStatus; detail: string; ninaContactId: string | null }> {
  const out = new Map<string, { status: NinaStatus; detail: string; ninaContactId: string | null }>();
  const rows = (body as { resultados?: unknown })?.resultados;
  if (!Array.isArray(rows)) return out;
  for (const r of rows as Record<string, unknown>[]) {
    const id = str(r.id);
    const s = str(r.status);
    if (!id) continue;
    const status: NinaStatus = s === "enviado" || s === "sem_primeiro_contato" || s === "duplicado" ? s : "erro";
    out.set(id, { status, detail: str(r.detalhe), ninaContactId: str(r.contact_id) || null });
  }
  return out;
}

export async function post(url: string, token: string, body: unknown): Promise<{ ok: boolean; status: number; data: unknown; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      method: "POST", signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await resp.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { /* resposta sem JSON: fica o texto */ }
    return { ok: resp.ok || resp.status === 207, status: resp.status, data, text: text.slice(0, 300) };
  } catch (e) {
    return { ok: false, status: 0, data: null, text: e instanceof DOMException && e.name === "AbortError" ? "tempo esgotado" : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

export const errorText = (r: { status: number; data: unknown; text: string }) =>
  str((r.data as { error?: unknown; message?: unknown } | null)?.error ?? (r.data as { message?: unknown } | null)?.message) || r.text || "sem detalhe";


export interface NinaConfig { url: string; token: string; originLabel: string }

/** URL, chave e texto de origem padrão. null quando a Nina ainda não foi configurada em Integrações. */
export async function loadNinaConfig(db: SupabaseClient): Promise<NinaConfig | null> {
  const [{ data: settings }, { data: tokenRow }] = await Promise.all([
    db.from("app_settings").select("key, value").in("key", ["nina_url", "nina_origin_label"]),
    db.from("app_secrets").select("value").eq("key", "nina_token").maybeSingle(),
  ]);
  const byKey = new Map(((settings || []) as { key: string; value: string | null }[]).map((r) => [r.key, str(r.value)]));
  const url = byKey.get("nina_url") || "";
  const token = str((tokenRow as { value?: unknown } | null)?.value);
  if (!/^https:\/\/.+/.test(url) || !token) return null;
  return { url, token, originLabel: byKey.get("nina_origin_label") || "" };
}

export interface SendOptions {
  whatsappOnly?: boolean;
  listNames?: Map<string, string>;
  /** Texto de origem (2ª variável) deste contato; sem ele vale o padrão da configuração. */
  originFor?: (c: ContactRow) => string | null | undefined;
  /** Marca o envio como automático em custom_fields.nina (aquecimento da lista). */
  auto?: boolean;
  /** Quem chama já tirou os suprimidos da fila (o aquecimento confere antes, para não gastar vaga do teto). */
  suppressionChecked?: boolean;
  now?: Date;
}

/** Telefone ou e-mail do contato está na lista de supressão? */
export async function isSuppressed(db: SupabaseClient, c: Pick<ContactRow, "phone" | "custom_fields">): Promise<boolean> {
  const { data } = await db.rpc("is_suppressed", { p_phone: c.phone || "", p_email: str(c.custom_fields?.email) || null });
  return data === true;
}

/** Filtra quem não pode receber, envia em lotes de 100 e grava o resultado de cada contato em custom_fields.nina. */
export async function sendToNina(db: SupabaseClient, cfg: NinaConfig, contacts: ContactRow[], opts: SendOptions = {}): Promise<Outcome[]> {
  const listNames = opts.listNames ?? new Map<string, string>();
  const outcomes: Outcome[] = [];
  const queue: ContactRow[] = [];
  for (const c of contacts) {
    const name = str(c.name) || "Sem nome";
    if (c.is_blacklisted || SKIP_STATUS.has(String(c.status || ""))) { outcomes.push({ id: c.id, name, result: "pulado", detail: "opt-out, perdido ou bloqueado" }); continue; }
    if (str(c.phone).replace(/\D/g, "").length < 10) { outcomes.push({ id: c.id, name, result: "pulado", detail: "sem telefone" }); continue; }
    if (opts.whatsappOnly && !hasWhatsApp(c)) { outcomes.push({ id: c.id, name, result: "pulado", detail: "WhatsApp não verificado" }); continue; }
    if (!opts.suppressionChecked && await isSuppressed(db, c)) { outcomes.push({ id: c.id, name, result: "pulado", detail: "na lista de supressão" }); continue; }
    queue.push(c);
  }

  const now = (opts.now ?? new Date()).toISOString();
  const attemptOf = (c: ContactRow) => ninaFailedAttempts(ninaMark(c)) + 1;
  for (let i = 0; i < queue.length; i += BATCH) {
    const batch = queue.slice(i, i + BATCH);
    const r = await post(cfg.url, cfg.token, batch.map((c) => ninaLead(c, listNames.get(c.list_id || "") || "", str(opts.originFor?.(c)) || cfg.originLabel, attemptOf(c))));
    const results = r.ok ? readResults(r.data) : new Map<string, NinaAnswer>();

    // O lote inteiro falhou (chave recusada, endereço errado, tempo esgotado): o problema é da conexão, não do
    // contato. Ninguém é marcado, para a próxima rodada tentar de novo com o mesmo id, e os lotes seguintes não saem.
    if (!r.ok || results.size === 0) {
      const batchError = (r.ok ? "A Nina respondeu sem o resultado dos leads." : `${r.status || "sem conexão"}: ${errorText(r)}`).slice(0, 200);
      for (const c of queue.slice(i)) outcomes.push({ id: c.id, name: str(c.name) || "Sem nome", result: "erro", detail: batchError });
      break;
    }

    let noTemplate = 0;
    await Promise.all(batch.map(async (c) => {
      const name = str(c.name) || "Sem nome";
      const got = results.get(ninaLeadId(c.id, attemptOf(c)));
      const mark = nextNinaMark(ninaMark(c), got, now, opts.auto === true);
      await db.from("contacts").update({ custom_fields: { ...(c.custom_fields || {}), nina: mark } }).eq("id", c.id);
      const status: NinaStatus = ninaDelivered(mark) ? (got?.status === "enviado" ? "enviado" : "duplicado") : (mark.status === "sem_primeiro_contato" ? "sem_primeiro_contato" : "erro");
      if (status === "sem_primeiro_contato") noTemplate++;
      outcomes.push({ id: c.id, name, result: status, ...(status === "enviado" ? {} : { detail: mark.detail || got?.detail || "" }) });
    }));

    // Nina sem modelo de primeiro contato: o resto da fila teria o mesmo fim e gastaria uma tentativa à toa.
    if (noTemplate === batch.length && i + BATCH < queue.length) {
      const detail = outcomes[outcomes.length - 1]?.detail || "A Nina está sem modelo de primeiro contato.";
      for (const c of queue.slice(i + BATCH)) outcomes.push({ id: c.id, name: str(c.name) || "Sem nome", result: "pulado", detail });
      break;
    }
  }
  return outcomes;
}

export function summarize(outcomes: Outcome[]) {
  const count = (k: Outcome["result"]) => outcomes.filter((o) => o.result === k).length;
  return { sent: count("enviado"), waiting: count("sem_primeiro_contato"), duplicated: count("duplicado"), errors: count("erro"), skipped: count("pulado") };
}
