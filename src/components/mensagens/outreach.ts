// Funções puras das telas de Mensagens (Compor, Enviados, Caixa de entrada, Fila).
import { asRecord, cfString } from "@/lib/contactFields";
import type { Json } from "@/integrations/supabase/types";

export type OutreachChannel = "whatsapp" | "email" | "instagram_dm";
export type OutreachStatus = "pending" | "sent" | "delivered" | "read" | "failed" | "received";

export interface OutreachContactRef {
  id: string;
  name: string;
  phone: string;
  company: string | null;
  custom_fields: Json;
}

export interface OutreachMessage {
  id: string;
  contact_id: string;
  direction: "inbound" | "outbound";
  channel: OutreachChannel;
  status: OutreachStatus;
  content: string;
  source: string;
  instance_id: string | null;
  message_id: string | null;
  error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  contact: OutreachContactRef | null;
}

export const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  // Pills do DS: família navy pela etapa; verde só no check real (lida), coral só na falha.
  pending: { label: "na fila", className: "bg-[var(--via-navy-04)] text-muted-foreground border-[var(--via-navy-08)]" },
  sent: { label: "enviada", className: "bg-[var(--via-navy-06)] text-foreground border-[var(--via-navy-10)]" },
  delivered: { label: "entregue", className: "bg-[var(--via-navy-08)] text-foreground border-[var(--via-navy-12)]" },
  read: { label: "lida", className: "pill--success" },
  failed: { label: "falhou", className: "pill--danger" },
  received: { label: "recebida", className: "bg-card text-foreground border-[var(--via-navy-10)]" },
};

export const SOURCE_LABELS: Record<string, string> = {
  abordagem: "Abordagem",
  flow: "Fluxo",
  broadcast: "Disparo",
  webhook: "Resposta",
  followup: "Follow-up",
};

export function emailOf(customFields: Json | null | undefined): string {
  return cfString(asRecord(customFields), "email");
}

export function metaString(meta: Record<string, unknown> | null | undefined, key: string): string {
  const v = meta?.[key];
  return typeof v === "string" ? v : "";
}

// Para quem a mensagem foi: número usado no envio ou e-mail.
export function recipientOf(msg: Pick<OutreachMessage, "channel" | "metadata" | "contact">): string {
  if (msg.channel === "email") return metaString(msg.metadata, "email_to") || emailOf(msg.contact?.custom_fields) || "-";
  return metaString(msg.metadata, "resolved_phone") || msg.contact?.phone || "-";
}

export function timeAgo(dateStr: string, now: number = Date.now()): string {
  const mins = Math.floor((now - new Date(dateStr).getTime()) / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "ontem" : `${days} dias`;
}

export interface Conversation {
  contact_id: string;
  last: OutreachMessage;
  unreplied: number;
}

// Uma conversa por contato, a mais recente primeiro. `rows` já vem do mais novo para o mais velho.
// `unreplied` conta as mensagens que chegaram depois da nossa última resposta.
export function groupConversations(rows: readonly OutreachMessage[]): Conversation[] {
  const map = new Map<string, Conversation>();
  const answered = new Set<string>();
  for (const row of rows) {
    let conv = map.get(row.contact_id);
    if (!conv) {
      if (row.direction !== "inbound") { answered.add(row.contact_id); continue; }
      conv = { contact_id: row.contact_id, last: row, unreplied: 0 };
      map.set(row.contact_id, conv);
    }
    if (row.direction === "outbound") answered.add(row.contact_id);
    else if (!answered.has(row.contact_id)) conv.unreplied += 1;
  }
  return [...map.values()].sort((a, b) => b.last.created_at.localeCompare(a.last.created_at));
}

// Instância usada por último com esse contato, para a resposta sair do mesmo número.
export function lastInstanceId(thread: readonly OutreachMessage[]): string | undefined {
  for (let i = thread.length - 1; i >= 0; i--) if (thread[i].instance_id) return thread[i].instance_id!;
  return undefined;
}
