// Pedido de saída recebido no WhatsApp: confirma uma vez e tira o número de tudo.
// A regra de supressão é do banco (suppress_contact / suppression_list); aqui só orquestramos.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { OPT_OUT_CONFIRMATION, detectOptOut, isAmbiguousOptOut, isPhoneSuppressed, suppressContact } from "../_shared/compliance.ts";

// ── Decisão (pura com o classificador injetado; testada em optout_test.ts) ──

export type OptOutVia = "regra" | "ia";
export interface OptOutDecision { optOut: boolean; via: OptOutVia | null; ambiguous: boolean }

export interface OptOutDecisionInput {
  text: string;
  /** O contato está num fluxo esperando resposta de pergunta: "não" ali é resposta, não saída. */
  waitingFlowReply: boolean;
  /** Segunda opinião (IA). true = pedido de saída; false ou null (falhou) = não suprime. */
  classify: (text: string) => Promise<boolean | null>;
}

export async function decideOptOut(input: OptOutDecisionInput): Promise<OptOutDecision> {
  if (detectOptOut(input.text)) return { optOut: true, via: "regra", ambiguous: false };
  if (!isAmbiguousOptOut(input.text)) return { optOut: false, via: null, ambiguous: false };
  if (input.waitingFlowReply) return { optOut: false, via: null, ambiguous: true };
  let verdict: boolean | null = null;
  try {
    verdict = await input.classify(input.text);
  } catch (e) {
    // Classificador fora do ar: na dúvida, não suprime (o humano marca na tela).
    console.warn("[flow-webhook] classificador de saída falhou:", e instanceof Error ? e.message : e);
  }
  return verdict === true ? { optOut: true, via: "ia", ambiguous: true } : { optOut: false, via: null, ambiguous: true };
}

export interface OptOutInput {
  contactId: string | null;
  phone: string;
  phoneVariants: string[];
  instanceId: string | null;
  text: string;
}

export interface OptOutOutcome {
  confirmed: boolean;
  confirmation_skipped?: string;
  suppressed: boolean;
  enrollments_cancelled?: number;
  flows_cancelled: number;
}

export async function handleOptOut(db: SupabaseClient, input: OptOutInput): Promise<OptOutOutcome> {
  const note = input.text.slice(0, 200);
  // Já estava na supressão: não confirma de novo (quem repete "pare" não recebe outra mensagem).
  const already = await isPhoneSuppressed(db, input.phone);

  // 1. Confirmação curta ANTES de suprimir (depois a porta de envio barraria o próprio número).
  // Resposta a quem acabou de escrever: ignora a janela de horário; o teto do dia vale.
  let confirmed = false;
  let confirmationSkipped: string | undefined;
  if (already) confirmationSkipped = "ja_suprimido";
  else if (!input.instanceId) confirmationSkipped = "sem_instancia";
  else {
    const { data, error } = await db.functions.invoke("send-evolution-message", {
      body: { instance_id: input.instanceId, phone_number: input.phone, content: OPT_OUT_CONFIRMATION, message_type: "text", ignore_window: true },
    });
    confirmed = !error && data?.success === true;
    if (!confirmed) confirmationSkipped = data?.reason || data?.error || error?.message || "falha_no_envio";
    if (confirmed && input.contactId) {
      await db.from("conversation_messages").insert({
        contact_id: input.contactId, direction: "outbound", channel: "whatsapp", content: OPT_OUT_CONFIRMATION,
        source: "optout", instance_id: input.instanceId, message_id: data?.messageId ?? null, status: "sent",
        metadata: { optout_confirmation: true, resolved_phone: input.phone },
      });
    }
  }

  // 2. Supressão: com contato, a transação completa do banco; sem contato (veio de CSV), só o número.
  let suppressed = false;
  let enrollmentsCancelled: number | undefined;
  if (input.contactId) {
    const r = await suppressContact(db, input.contactId, "optout", "flow-webhook", note);
    suppressed = r.ok;
    enrollmentsCancelled = r.enrollments_cancelled;
  } else if (!already) {
    const { data: normalized } = await db.rpc("normalize_phone_br", { p: input.phone });
    const { error } = await db.from("suppression_list").insert({
      phone: typeof normalized === "string" && normalized ? normalized : input.phone,
      reason: "optout", source: "flow-webhook", note,
    });
    // 23505: o número já estava lá (corrida entre duas mensagens).
    suppressed = !error || error.code === "23505";
    if (error && error.code !== "23505") console.error(`[flow-webhook] Falha ao suprimir ${input.phone}: ${error.message}`);
  } else {
    suppressed = true;
  }

  // 3. Fluxo em andamento ou esperando resposta deste número para aqui (suppress_contact não cobre in_progress).
  const { data: cancelled } = await db.from("flow_executions")
    .update({ status: "cancelled", completed_at: new Date().toISOString() })
    .in("status", ["waiting", "in_progress"])
    .in("variables->>phone", input.phoneVariants)
    .select("id");

  return {
    confirmed,
    ...(confirmationSkipped ? { confirmation_skipped: confirmationSkipped } : {}),
    suppressed,
    ...(enrollmentsCancelled !== undefined ? { enrollments_cancelled: enrollmentsCancelled } : {}),
    flows_cancelled: cancelled?.length ?? 0,
  };
}
