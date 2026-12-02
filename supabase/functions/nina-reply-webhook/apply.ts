// A Nina avisa o Prospecta pelo Webhook de saída dela (Configurações › Canais e leads › Webhooks de saída).
// Contrato real da Nina (subido-nina-plataforma-de-sdr-com-ia-zernio, _shared/webhook-saida.ts):
//   { event, id, occurred_at, data: { contact: { name, phone, email, origem }, deal: { stage, value }, summary, conversation_url } }
// Eventos: lead.qualified, deal.stage_changed, appointment.scheduled, handoff.requested, opt_out.registered e webhook.test.
// A Nina não tem um evento "primeira resposta": os quatro primeiros só acontecem depois que o lead respondeu,
// então o primeiro deles que chegar vale como a resposta do lead (vira "respondeu", para a cadência, aparece na
// Caixa de entrada e, com a opção ligada, o contato vai ao Flow CRM, uma vez só). opt_out.registered suprime o
// contato no Prospecta. O lead é achado pelo telefone (data.contact.phone): o id do evento é da Nina, não o nosso.
//
// Também aceita o formato simples (um aviso, uma lista, ou { events | leads | resultados: [...] }) com
// id | lead_id | external_id = "prospecta-<id do contato>", contact_id (id na Nina) ou phone | telefone,
// e message | text | mensagem, para quem avisa por Make ou n8n.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { detectOptOut, suppressContact } from "../_shared/compliance.ts";
import { deliverOnReply } from "../_shared/flowcrm.ts";

export type NinaEvent = "lead.qualified" | "deal.stage_changed" | "appointment.scheduled" | "handoff.requested" | "opt_out.registered" | "webhook.test";
export interface NinaReply {
  leadId: string | null; ninaContactId: string | null; phone: string | null; text: string; messageId: string | null;
  /** Evento do webhook de saída da Nina; null no formato simples. */
  event: NinaEvent | null;
}
export const NINA_EVENT_LABEL: Record<NinaEvent, string> = {
  "lead.qualified": "A Nina qualificou o lead",
  "deal.stage_changed": "O negócio mudou de etapa na Nina",
  "appointment.scheduled": "O lead marcou uma reunião com a Nina",
  "handoff.requested": "O lead pediu para falar com uma pessoa",
  "opt_out.registered": "O lead pediu para parar na conversa com a Nina",
  "webhook.test": "Teste do webhook de saída da Nina",
};
export interface ApplyResult { received: number; matched: number; notFound: number; sentToFlow: number; optOuts: number; tests: number }

const str = (v: unknown) => String(v ?? "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "prospecta-<uuid>" → uuid do contato; qualquer outra coisa → null. */
export function contactIdFromLeadId(value: unknown): string | null {
  const m = /^prospecta-(.+)$/i.exec(str(value));
  return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
}

/** Lê os avisos do corpo, em qualquer um dos formatos aceitos. Aviso sem nenhum identificador é descartado. */
export function parseNinaReplies(body: unknown): NinaReply[] {
  const b = body as Record<string, unknown> | unknown[] | null;
  const items: unknown[] = Array.isArray(b) ? b
    : Array.isArray((b as Record<string, unknown> | null)?.events) ? (b as { events: unknown[] }).events
    : Array.isArray((b as Record<string, unknown> | null)?.leads) ? (b as { leads: unknown[] }).leads
    : Array.isArray((b as Record<string, unknown> | null)?.resultados) ? (b as { resultados: unknown[] }).resultados
    : b && typeof b === "object" ? [b] : [];
  const out: NinaReply[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const lead = (r.lead && typeof r.lead === "object" ? r.lead : {}) as Record<string, unknown>;
    // Webhook de saída da Nina: { event, id, data: { contact: { phone }, summary, stage } }.
    const data = (r.data && typeof r.data === "object" ? r.data : {}) as Record<string, unknown>;
    const contact = (data.contact && typeof data.contact === "object" ? data.contact : {}) as Record<string, unknown>;
    const event = (str(r.event) in NINA_EVENT_LABEL ? str(r.event) : null) as NinaEvent | null;
    if (event === "webhook.test") { out.push({ leadId: null, ninaContactId: null, phone: null, text: "", messageId: null, event }); continue; }
    const leadId = contactIdFromLeadId(r.id) || contactIdFromLeadId(r.lead_id) || contactIdFromLeadId(r.external_id) || contactIdFromLeadId(lead.id);
    const ninaContactId = str(r.contact_id || lead.contact_id) || null;
    const digits = str(r.phone || r.telefone || lead.phone || contact.phone).replace(/\D/g, "");
    const phone = digits.length >= 10 ? digits : null;
    if (!leadId && !ninaContactId && !phone) continue;
    out.push({
      leadId, ninaContactId, phone,
      text: event
        ? [`${NINA_EVENT_LABEL[event]}${str(data.stage) ? ` (${str(data.stage)})` : ""}.`, str(data.summary)].filter(Boolean).join(" ").slice(0, 4000)
        : str(r.message || r.text || r.mensagem).slice(0, 4000),
      // No webhook de saída, o id do evento serve para não gravar a mesma entrega duas vezes.
      messageId: str(r.message_id) || (event ? str(r.id) : "") || null,
      event,
    });
  }
  return out;
}

async function findContact(db: SupabaseClient, r: NinaReply): Promise<string | null> {
  if (r.leadId) {
    const { data } = await db.from("contacts").select("id").eq("id", r.leadId).maybeSingle();
    if (data?.id) return data.id as string;
  }
  if (r.ninaContactId) {
    const { data } = await db.from("contacts").select("id").eq("custom_fields->nina->>nina_contact_id", r.ninaContactId).limit(1).maybeSingle();
    if (data?.id) return data.id as string;
  }
  if (r.phone) {
    // Com e sem o 55 na frente: o telefone do contato pode estar gravado de um jeito ou de outro.
    const variants = [...new Set([r.phone, r.phone.startsWith("55") ? r.phone.slice(2) : `55${r.phone}`])];
    const { data } = await db.from("contacts").select("id").in("phone", variants).limit(1).maybeSingle();
    if (data?.id) return data.id as string;
  }
  return null;
}

export async function applyNinaReplies(db: SupabaseClient, body: unknown, now = new Date()): Promise<ApplyResult> {
  const replies = parseNinaReplies(body);
  const out: ApplyResult = { received: replies.length, matched: 0, notFound: 0, sentToFlow: 0, optOuts: 0, tests: 0 };
  for (const r of replies) {
    if (r.event === "webhook.test") { out.tests++; continue; }
    const contactId = await findContact(db, r);
    if (!contactId) { out.notFound++; continue; }
    out.matched++;

    // Pedido de saída registrado pela Nina: o contato entra na supressão do Prospecta e não vai para o Flow CRM.
    if (r.event === "opt_out.registered") {
      try { await suppressContact(db, contactId, "optout", "nina"); out.optOuts++; }
      catch (e) { console.error("[nina-reply-webhook] supressão:", e instanceof Error ? e.message : String(e)); }
      continue;
    }

    // Entrega repetida da mesma mensagem: não grava de novo.
    if (r.messageId) {
      const { data: dup } = await db.from("conversation_messages").select("id")
        .eq("message_id", r.messageId).eq("source", "nina").limit(1).maybeSingle();
      if (dup?.id) continue;
    }
    // A mensagem de entrada marca o contato como "respondeu" e encerra a cadência (trigger do banco).
    const { error } = await db.from("conversation_messages").insert({
      contact_id: contactId, direction: "inbound", channel: "whatsapp", source: "nina", status: "received",
      content: r.text || "O lead respondeu à Nina pelo WhatsApp. A conversa continua na Nina.",
      message_id: r.messageId, metadata: { via: "nina", nina_contact_id: r.ninaContactId, nina_event: r.event },
    });
    if (error) console.error("[nina-reply-webhook] gravar a resposta:", error.message);

    const { data: row } = await db.from("contacts").select("custom_fields").eq("id", contactId).maybeSingle();
    const cf = ((row as { custom_fields?: Record<string, unknown> | null } | null)?.custom_fields) || {};
    const nina = (cf.nina as Record<string, unknown> | undefined) || {};
    if (!nina.replied_at) {
      await db.from("contacts").update({ custom_fields: { ...cf, nina: { ...nina, replied_at: now.toISOString() } } }).eq("id", contactId);
    }

    // Pediu para sair na resposta: entra na supressão e não vai para o Flow CRM.
    if (!r.event && r.text && detectOptOut(r.text)) {
      try { await suppressContact(db, contactId, "optout", "nina-reply"); } catch (e) { console.error("[nina-reply-webhook] supressão:", e instanceof Error ? e.message : String(e)); }
      continue;
    }
    const delivery = await deliverOnReply(db, contactId, "nina", now);
    if (delivery.sent) out.sentToFlow++;
  }
  return out;
}
