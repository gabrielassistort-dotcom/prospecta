// Webhook do Resend (público, sem JWT; quem prova a origem é a assinatura Svix).
// Segredo em app_secrets.resend_webhook_secret (Configurações → Integrações; o "Signing secret" do webhook).
// - Todo evento vira linha em email_events (idempotente pelo svix-id).
// - Entregue/aberto/bounce atualizam o status da mensagem enviada.
// - Bounce permanente e reclamação de spam vão para a supressão (o contato sai de toda cadência).
// - email.received (resposta que chegou) entra em conversation_messages como entrada de e-mail;
//   pedido de saída na resposta suprime o contato.
import { deliverOnReply } from "../_shared/flowcrm.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { json, serviceClient } from "../_shared/auth.ts";
import { detectOptOut, suppressContact } from "../_shared/compliance.ts";
import { fetchJson, getProviderKey } from "../_shared/providers/core.ts";
import { inboundText, mapResendEvent, MESSAGE_STATUS, stripQuoted, type MappedEvent } from "./events.ts";
import { verifySvix } from "./svix.ts";

const UNSUBSCRIBE_SUBJECT = /\b(unsubscribe|descadastr|remover|sair da lista)\b/i;

async function webhookSecret(db: SupabaseClient): Promise<string | null> {
  const { data, error } = await db.from("app_secrets").select("value").eq("key", "resend_webhook_secret").maybeSingle();
  if (error) throw new Error(`Falha ao ler o segredo do webhook: ${error.message}`);
  return data?.value || null;
}

// Primeiro pela mensagem que nós enviamos (id do Resend), depois pelo e-mail do contato.
async function findContactId(db: SupabaseClient, ev: MappedEvent): Promise<string | null> {
  if (ev.providerMessageId && ev.type !== "received") {
    const { data } = await db.from("conversation_messages").select("contact_id")
      .eq("message_id", ev.providerMessageId).eq("channel", "email").limit(1).maybeSingle();
    if (data?.contact_id) return data.contact_id;
  }
  if (!ev.email) return null;
  const pattern = ev.email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data } = await db.from("contacts").select("id").ilike("custom_fields->>email", pattern)
    .order("created_at", { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function updateMessageStatus(db: SupabaseClient, ev: MappedEvent): Promise<void> {
  const next = MESSAGE_STATUS[ev.type];
  if (!next || !ev.providerMessageId) return;
  // Status só sobe: entregue não desfaz lido, e nada desfaz falha.
  const from = next === "delivered" ? ["pending", "sent"] : next === "read" ? ["pending", "sent", "delivered"] : ["pending", "sent", "delivered", "read"];
  const patch: Record<string, unknown> = { status: next };
  if (next === "failed") patch.error_message = `Bounce: ${ev.bounceDetail || "endereço recusou"}`;
  const { error } = await db.from("conversation_messages").update(patch)
    .eq("message_id", ev.providerMessageId).eq("channel", "email").eq("direction", "outbound").in("status", from);
  if (error) console.error("[resend-webhook] falha ao atualizar status:", error.message);
}

async function suppress(db: SupabaseClient, ev: MappedEvent, contactId: string | null): Promise<void> {
  if (!ev.suppress) return;
  const note = ev.type === "bounced" ? ev.bounceDetail || "bounce" : "reclamação de spam";
  if (contactId) {
    await suppressContact(db, contactId, ev.suppress, "resend-webhook", note);
    return;
  }
  if (!ev.email) return;
  // Sem contato na base: o endereço entra na supressão mesmo assim (protege o domínio).
  const { error } = await db.from("suppression_list").insert({ email: ev.email, reason: ev.suppress, source: "resend-webhook", note });
  if (error && error.code !== "23505") console.error("[resend-webhook] falha ao suprimir e-mail:", error.message);
}

// O evento de entrada pode vir sem o corpo; nesse caso buscamos na API de e-mails recebidos.
async function receivedBody(db: SupabaseClient, data: Record<string, unknown>, emailId: string | null): Promise<string> {
  const direct = inboundText(data);
  if ((typeof data.text === "string" && data.text.trim()) || (typeof data.html === "string" && data.html.trim()) || !emailId) return direct;
  try {
    const key = await getProviderKey(db, "resend");
    if (!key) return direct;
    const { status, body } = await fetchJson("resend", `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (status !== 200 || !body) return direct;
    return inboundText({ text: body.text, html: body.html, subject: data.subject }) || direct;
  } catch (e) {
    console.warn("[resend-webhook] corpo da entrada indisponível:", e instanceof Error ? e.message : String(e));
    return direct;
  }
}

async function handleInbound(db: SupabaseClient, ev: MappedEvent, data: Record<string, unknown>, contactId: string | null): Promise<void> {
  const text = await receivedBody(db, data, ev.providerMessageId);
  // Endereço que não casa com contato (alias, encaminhado) e pede para sair: o e-mail entra na supressão mesmo assim.
  if (!contactId) {
    if (ev.email && detectOptOut(text)) {
      // Índice único é parcial em lower(email): o PostgREST não faz upsert nele; duplicado (23505) já está suprimido.
      const { error } = await db.from("suppression_list").insert({ email: ev.email.toLowerCase(), reason: "optout", source: "resend-inbound" });
      if (error && error.code !== "23505") console.error("[resend-webhook] supressão de endereço sem contato:", error.message);
    }
    return;
  }
  const { error } = await db.from("conversation_messages").insert({
    contact_id: contactId,
    direction: "inbound",
    channel: "email",
    content: text,
    source: "resend",
    message_id: ev.providerMessageId,
    status: "received",
    metadata: { from: ev.email, subject: ev.subject, to: data.to ?? null },
  });
  if (error) console.error("[resend-webhook] falha ao gravar a resposta:", error.message);
  if (UNSUBSCRIBE_SUBJECT.test(ev.subject) || detectOptOut(stripQuoted(text))) {
    await suppressContact(db, contactId, "optout", "email-reply", ev.subject.slice(0, 200) || undefined);
    return;
  }
  // Opção "Enviar ao Flow CRM quando o lead responder": quem pediu para sair acima não vai.
  await deliverOnReply(db, contactId, "email");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const db = serviceClient();
  const raw = await req.text();

  try {
    const secret = await webhookSecret(db);
    if (!secret) return json({ error: "Segredo do webhook do Resend não configurado." }, 503);
    const check = await verifySvix(secret, {
      id: req.headers.get("svix-id"),
      timestamp: req.headers.get("svix-timestamp"),
      signature: req.headers.get("svix-signature"),
    }, raw);
    if (!check.ok) return json({ error: "Assinatura inválida.", reason: check.reason }, 401);

    let payload: { type?: string; data?: Record<string, unknown> };
    try { payload = JSON.parse(raw); } catch { return json({ error: "Corpo inválido." }, 400); }
    const ev = mapResendEvent(payload);
    if (!ev) return json({ ok: true, ignored: payload?.type ?? null });

    const contactId = await findContactId(db, ev);
    const { error: insErr } = await db.from("email_events").insert({
      provider_event_id: req.headers.get("svix-id"),
      provider_message_id: ev.providerMessageId,
      type: ev.type,
      email: ev.email,
      contact_id: contactId,
      payload,
    });
    // Reentrega do mesmo evento: já processado.
    if (insErr?.code === "23505") return json({ ok: true, duplicate: true });
    if (insErr) throw new Error(`Falha ao gravar o evento: ${insErr.message}`);

    try {
      await updateMessageStatus(db, ev);
      await suppress(db, ev, contactId);
      if (ev.type === "received") await handleInbound(db, ev, payload.data || {}, contactId);
    } catch (e) {
      // Desfaz o registro para a reentrega do Resend processar de novo (supressão não pode se perder).
      await db.from("email_events").delete().eq("provider_event_id", req.headers.get("svix-id"));
      throw e;
    }

    return json({ ok: true, type: ev.type, contact_id: contactId });
  } catch (e) {
    console.error("[resend-webhook] erro:", e);
    // 500 faz o Resend reentregar; a idempotência pelo svix-id segura a repetição.
    return json({ error: e instanceof Error ? e.message : "Erro inesperado." }, 500);
  }
});
