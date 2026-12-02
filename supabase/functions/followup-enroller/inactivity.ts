// Negócio parado (gatilho pipeline_inactivity): quem já está em conversa com o time não entra em cadência
// automática; o dono recebe uma tarefa para retomar. Funções puras (testadas em inactivity_test.ts).
import { IN_NEGOTIATION } from "../_shared/compliance.ts";

export type InactivityAction = "task" | "enroll";

// Respondeu, qualificado, reunião ou venda: cadência no meio da negociação atropela o vendedor.
export function inactivityAction(status: string | null | undefined): InactivityAction {
  return (IN_NEGOTIATION as readonly string[]).includes(String(status || "")) ? "task" : "enroll";
}

// Prefixo fixo do título: é por ele que a tarefa aberta igual (mesmo contato) não se repete.
export const STALE_TASK_PREFIX = "Negócio parado há";

// "3 dias", "1 dia", "26 h" (menos de 2 dias conta em horas).
export function staleFor(updatedAt: string | null | undefined, now = new Date()): string {
  const t = updatedAt ? new Date(updatedAt).getTime() : NaN;
  if (!Number.isFinite(t)) return "algum tempo";
  const hours = Math.max(1, Math.floor((now.getTime() - t) / 3_600_000));
  if (hours < 48) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "dia" : "dias"}`;
}

export function staleTaskTitle(updatedAt: string | null | undefined, now = new Date()): string {
  return `${STALE_TASK_PREFIX} ${staleFor(updatedAt, now)}: retome a conversa`;
}

export function staleTaskBody(deal: { title?: string | null; company?: string | null }, contactName?: string | null): string {
  const who = [contactName, deal.company].filter((v) => v && String(v).trim()).join(" · ");
  return [
    `Negócio: ${deal.title || "sem título"}${who ? ` (${who})` : ""}.`,
    "O lead está em negociação, então não entrou na cadência automática. Retome você a conversa pelo canal em que ela parou.",
  ].join("\n");
}
