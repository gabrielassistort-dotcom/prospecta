// Regras puras da busca recorrente: próxima execução, falhas seguidas e tarefas do SDR.
import type { NewLead } from "../_shared/lead_search_run.ts";

export const MAX_CONSECUTIVE_FAILURES = 3;
// Contador de falhas seguidas: lead_searches não tem coluna para isso, fica no config.
export const FAILURES_KEY = "recurring_failures";

export function nextRunAt(now: Date, scheduleMinutes: number): string {
  return new Date(now.getTime() + scheduleMinutes * 60_000).toISOString();
}

export function failuresOf(config: unknown): number {
  const n = Number((config as Record<string, unknown> | null)?.[FAILURES_KEY]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export interface RunOutcome { failures: number; disable: boolean }

// Sucesso zera; a 3ª falha seguida desliga o agendamento.
export function afterRun(previousFailures: number, ok: boolean): RunOutcome {
  if (ok) return { failures: 0, disable: false };
  const failures = previousFailures + 1;
  return { failures, disable: failures >= MAX_CONSECUTIVE_FAILURES };
}

export function disabledMessage(error: string): string {
  return `Agendamento desligado depois de ${MAX_CONSECUTIVE_FAILURES} falhas seguidas. Último erro: ${error}`.slice(0, 500);
}

export interface SdrTaskRow {
  contact_id: string;
  type: "custom" | "instagram_dm";
  title: string;
  body: string;
  due_at: string;
  status: "open";
  owner_id: string | null;
}

// Só quem escreveu (post ou comentário) tem intenção para o SDR agir já. Dono: o do contato
// (distribuição automática), senão o dono da busca.
export function tasksForNewLeads(
  leads: readonly NewLead[], searchName: string, nowIso: string,
  ownerOfContact: (id: string) => string | null, searchOwner: string | null,
): SdrTaskRow[] {
  return leads
    .filter((l) => l.snippet_kind === "post" || l.snippet_kind === "comentario")
    .map((l) => ({
      contact_id: l.id,
      // Com @ a tarefa já é a DM: concluir registra o toque e "Respondeu" encerra a cadência.
      type: l.instagram ? "instagram_dm" as const : "custom" as const,
      title: `Lead novo com intenção: ${(l.name || "Sem nome").slice(0, 120)}`,
      body: `Apareceu na busca recorrente "${searchName}" com ${l.snippet_kind === "post" ? "um post" : "um comentário"}. Abra o contato e responda enquanto o assunto está quente.`,
      due_at: nowIso,
      status: "open" as const,
      owner_id: ownerOfContact(l.id) || searchOwner || null,
    }));
}

// Dono da busca: lead_searches não tem coluna de dono; a tela pode gravar config.owner_id / created_by.
export function searchOwnerOf(config: unknown): string | null {
  const c = (config || {}) as Record<string, unknown>;
  const v = c.owner_id || c.created_by;
  return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}
