// Núcleo da entrega para o Flow CRM da suíte, usado pelo botão da lista (deliver-flowcrm) e pelo envio automático
// quando o lead responde (deliverOnReply, chamado pelos webhooks da Evolution, do Resend e da Nina).
// Contrato do Flow CRM: POST <flowcrm_url> (webhook-inbound) com Authorization: Bearer fcrm_... e o corpo
// { action: "contact.upsert", data: { name, phone, email, company, title, instagram, tags, source, custom_fields } }.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const MAX_CONTACTS = 1000;
export const CONCURRENCY = 5;
const TIMEOUT_MS = 15_000;
export const SKIP_STATUS = new Set(["optout", "perdido", "bloqueado", "descartado"]);

export interface Body { action?: unknown; contact_ids?: unknown; list_id?: unknown; verified_only?: unknown }
export interface ContactRow {
  id: string; name: string | null; phone: string | null; company: string | null; status: string | null; audience: string | null;
  is_blacklisted: boolean | null; list_id: string | null; custom_fields: Record<string, unknown> | null;
}
export type Outcome = { id: string; name: string; result: "enviado" | "erro" | "pulado"; detail?: string };

export const str = (v: unknown) => String(v ?? "").trim();

export function isVerified(cf: Record<string, unknown> | null | undefined): boolean {
  const wa = (cf?.whatsapp_check as { status?: unknown } | undefined)?.status === "verificado";
  const zb = (cf?.email_check as { verdict?: unknown } | undefined)?.verdict === "valid";
  const mx = (cf?.email_domain_check as { status?: unknown } | undefined)?.status === "valido_dominio";
  return wa || zb || mx;
}

export function flowCrmPayload(c: ContactRow, listName: string) {
  const cf = c.custom_fields || {};
  return {
    action: "contact.upsert",
    data: {
      name: str(c.name) || "Sem nome",
      phone: str(c.phone),
      email: str(cf.email).toLowerCase(),
      company: str(c.company),
      title: str(cf.title),
      instagram: str(cf.instagram),
      tags: ["prospecção", ...(listName ? [listName] : [])],
      source: "prospecta",
      custom_fields: { audience: c.audience || cf.audience || null, search_id: cf.search_id || null, prospecta_id: c.id },
    },
  };
}

export async function post(url: string, token: string, body: unknown): Promise<{ ok: boolean; status: number; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      method: "POST", signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = (await resp.text()).slice(0, 300);
    return { ok: resp.ok, status: resp.status, text };
  } catch (e) {
    return { ok: false, status: 0, text: e instanceof DOMException && e.name === "AbortError" ? "tempo esgotado" : String(e) };
  } finally {
    clearTimeout(timer);
  }
}


export interface FlowConfig { url: string; token: string }

/** URL e token do Flow CRM. null quando ainda não foi configurado em Integrações. */
export async function loadFlowConfig(db: SupabaseClient): Promise<FlowConfig | null> {
  const [{ data: urlRow }, { data: tokenRow }] = await Promise.all([
    db.from("app_settings").select("value").eq("key", "flowcrm_url").maybeSingle(),
    db.from("app_secrets").select("value").eq("key", "flowcrm_token").maybeSingle(),
  ]);
  const url = str((urlRow as { value?: unknown } | null)?.value);
  const token = str((tokenRow as { value?: unknown } | null)?.value);
  return /^https:\/\/.+/.test(url) && token ? { url, token } : null;
}

export type ReplyChannel = "whatsapp" | "email" | "nina";
export interface ReplyDelivery { sent: boolean; reason?: string }

/** Já foi para o Flow CRM (pelo botão ou por uma resposta anterior): não vai de novo. */
export function alreadyInFlow(cf: Record<string, unknown> | null | undefined): boolean {
  return !!(cf?.flowcrm as { delivered_at?: unknown } | undefined)?.delivered_at;
}

/**
 * Lead respondeu: se a opção "Enviar ao Flow CRM quando o lead responder" estiver ligada, o contato vai para o
 * Flow CRM com a tag prospecção, uma vez só. Nunca lança: quem chama é um webhook que não pode cair por isso.
 */
export async function deliverOnReply(db: SupabaseClient, contactId: string, channel: ReplyChannel, now = new Date()): Promise<ReplyDelivery> {
  try {
    const [{ data: opt }, { data: mod }] = await Promise.all([
      db.from("app_settings").select("value").eq("key", "flowcrm_on_reply").maybeSingle(),
      db.from("app_modules").select("enabled").eq("key", "entrega_flowcrm").maybeSingle(),
    ]);
    if (str((opt as { value?: unknown } | null)?.value) !== "true") return { sent: false, reason: "opção desligada" };
    if ((mod as { enabled?: boolean } | null)?.enabled !== true) return { sent: false, reason: "envio ao Flow CRM desligado" };
    const cfg = await loadFlowConfig(db);
    if (!cfg) return { sent: false, reason: "Flow CRM não configurado" };

    const { data, error } = await db.from("contacts")
      .select("id, name, phone, company, status, audience, is_blacklisted, list_id, custom_fields").eq("id", contactId).maybeSingle();
    if (error || !data) return { sent: false, reason: "contato não encontrado" };
    const c = data as ContactRow;
    if (alreadyInFlow(c.custom_fields)) return { sent: false, reason: "já está no Flow CRM" };
    if (c.is_blacklisted || SKIP_STATUS.has(String(c.status || ""))) return { sent: false, reason: "opt-out, perdido ou bloqueado" };
    const { data: sup } = await db.rpc("is_suppressed", { p_phone: c.phone || "", p_email: str(c.custom_fields?.email) || null });
    if (sup === true) return { sent: false, reason: "na lista de supressão" };

    let listName = "";
    if (c.list_id) {
      const { data: list } = await db.from("contact_lists").select("name").eq("id", c.list_id).maybeSingle();
      listName = str((list as { name?: unknown } | null)?.name);
    }
    const r = await post(cfg.url, cfg.token, flowCrmPayload(c, listName));
    const cf = c.custom_fields || {};
    const at = now.toISOString();
    const mark = r.ok
      ? { ...cf, flowcrm: { delivered_at: at, error: null, trigger: "resposta", channel } }
      : { ...cf, flowcrm: { ...(cf.flowcrm as object || {}), error: `${r.status}: ${r.text}`.slice(0, 200), failed_at: at, trigger: "resposta", channel } };
    await db.from("contacts").update({ custom_fields: mark }).eq("id", c.id);
    console.log(`[flowcrm] resposta por ${channel}: ${r.ok ? "enviado" : `erro ${r.status}`}`);
    return r.ok ? { sent: true } : { sent: false, reason: `Flow CRM respondeu ${r.status || "sem conexão"}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[flowcrm] envio na resposta:", msg);
    return { sent: false, reason: msg.slice(0, 200) };
  }
}
