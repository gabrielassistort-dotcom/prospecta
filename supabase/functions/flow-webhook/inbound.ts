// Mensagem que chega no WhatsApp: lead para número desconhecido, negócio na primeira resposta
// e pedido do titular (LGPD) virando tarefa para o dono do lead. Nada aqui envia mensagem.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// ── Funções puras (testadas em inbound_test.ts) ──

// pushName do WhatsApp vira nome do lead; vazio, só número ou emoji não serve.
export function leadNameFromPushName(pushName: unknown): string {
  // Tira caracteres de controle do nome que o WhatsApp manda (é exatamente o que a regra no-control-regex vigia).
  // eslint-disable-next-line no-control-regex
  const s = String(pushName ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return /\p{L}/u.test(s) ? s : "";
}

export const DATA_SUBJECT_TASK_TITLE = "Responder pedido do titular (LGPD)";

// Corpo da tarefa: o que a pessoa perguntou e de onde veio o dado (para o vendedor responder com a origem real).
export function dataSubjectTaskBody(
  contact: { name?: string | null; source?: string | null; consent_source?: string | null; legal_basis?: string | null },
  text: string,
): string {
  const origin = String(contact.consent_source || "").trim() || "não registrada";
  const source = String(contact.source || "").trim() || "não registrada";
  const quote = String(text || "").replace(/\s+/g, " ").trim().slice(0, 280);
  return [
    `${contact.name && contact.name !== "Sem nome" ? contact.name : "O contato"} perguntou de onde veio o contato dele:`,
    `"${quote}"`,
    "",
    `Origem do dado (consent_source): ${origin}`,
    `Fonte do lead (source): ${source}`,
    `Base legal registrada: ${String(contact.legal_basis || "").trim() || "não registrada"}`,
    "",
    "Responda à pessoa com a origem acima e ofereça a exclusão. Nada foi enviado automaticamente.",
  ].join("\n");
}

// ── Banco ──

export interface InboundLead { id: string | null; isNew: boolean; excluded: boolean }

// Número sem contato vira lead (source 'inbound'): a mensagem não se perde e a pessoa aparece na Caixa de entrada.
export async function ensureInboundContact(db: SupabaseClient, phone: string, pushName: unknown): Promise<InboundLead> {
  const { data, error } = await db.rpc("upsert_lead_contact", {
    p_name: leadNameFromPushName(pushName),
    p_phone: phone,
    p_source: "inbound",
    p_custom_fields: { source: "inbound" },
  });
  if (error) throw new Error(`Falha ao criar o lead da mensagem recebida: ${error.message}`);
  const res = (data || {}) as { id?: string | null; is_new?: boolean; excluded?: boolean };
  if (res.excluded) return { id: null, isNew: false, excluded: true };
  if (res.id && res.is_new) {
    // Quem escreveu primeiro não veio de fonte pública: a origem do dado é a própria mensagem.
    const { error: upErr } = await db.from("contacts")
      .update({ consent_source: "inbound: a pessoa escreveu primeiro no WhatsApp" }).eq("id", res.id);
    if (upErr) console.warn(`[flow-webhook] Falha ao gravar a origem do lead inbound: ${upErr.message}`);
  }
  return { id: res.id ?? null, isNew: !!res.is_new, excluded: false };
}

// O negócio nasce quando o lead responde (antes nascia a cada disparo). Só cria se não houver negócio aberto.
export async function ensureOpenDeal(db: SupabaseClient, contactId: string, phoneVariants: string[]): Promise<string | null> {
  const { data: byContact } = await db.from("deals").select("id")
    .eq("contact_id", contactId).is("won_at", null).is("lost_at", null).limit(1);
  if (byContact?.length) return null;
  const { data: byPhone } = await db.from("deals").select("id")
    .in("contact_phone", phoneVariants).is("won_at", null).is("lost_at", null).limit(1);
  if (byPhone?.length) return null;

  // Get first pipeline stage
  const { data: firstStage } = await db
    .from("pipeline_stages")
    .select("id")
    .eq("is_active", true)
    .order("position", { ascending: true })
    .limit(1)
    .single();
  if (!firstStage) return null;

  const { data: contact } = await db.from("contacts").select("name, company, phone, company_id").eq("id", contactId).maybeSingle();
  const contactName = contact?.name && contact.name !== "Sem nome" ? contact.name : "";
  const contactPhone = contact?.phone || phoneVariants[0] || "";
  const { data: deal, error } = await db.from("deals").insert({
    contact_id: contactId,
    // Empresa global do contato (companies): o negócio aparece na conta da empresa.
    company_id: contact?.company_id || null,
    title: contactName || contactPhone,
    company: contact?.company || "",
    contact_phone: contactPhone,
    contact_name: contactName || null,
    stage_id: firstStage.id,
    value: 0,
    priority: "medium",
    tags: ["auto-resposta"],
  }).select("id").single();
  if (error) {
    console.warn(`[flow-webhook] Falha ao criar o negócio da resposta: ${error.message}`);
    return null;
  }
  return deal?.id ?? null;
}

// Pedido do titular: tarefa para o dono do lead com a origem do dado. Uma aberta por contato basta.
export async function createDataSubjectTask(db: SupabaseClient, contactId: string, text: string): Promise<string | null> {
  const { data: open } = await db.from("sdr_tasks").select("id")
    .eq("contact_id", contactId).eq("type", "custom").eq("status", "open").eq("title", DATA_SUBJECT_TASK_TITLE).limit(1);
  if (open?.length) return open[0].id;
  const { data: contact, error: cErr } = await db.from("contacts")
    .select("name, source, consent_source, legal_basis, owner_id").eq("id", contactId).maybeSingle();
  if (cErr || !contact) throw new Error(`Falha ao ler o contato do pedido do titular: ${cErr?.message || "não encontrado"}`);
  const { data, error } = await db.from("sdr_tasks").insert({
    contact_id: contactId,
    type: "custom",
    title: DATA_SUBJECT_TASK_TITLE,
    body: dataSubjectTaskBody(contact, text),
    due_at: new Date().toISOString(),
    owner_id: contact.owner_id || null,
  }).select("id").single();
  if (error) throw new Error(`Falha ao criar a tarefa do pedido do titular: ${error.message}`);
  return data?.id ?? null;
}
