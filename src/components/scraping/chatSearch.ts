// O que o chat da busca com IA grava em lead_searches quando a busca veio de um playbook:
// a mesma repetição sugerida que a Nova busca aplica (schedule_minutes do playbook).
import type { Playbook, SearchConfig } from "@/lib/playbooks";

export interface ChatPendingSearch {
  name: string;
  source: string;
  target_list_id?: string;
  config: SearchConfig;
}

export interface ChatSearchParams {
  name: string;
  source: string;
  audience: "b2b" | "b2c";
  config: SearchConfig;
  target_list_id: string | null;
  autoExecute: true;
  scheduleMinutes: number | null;
}

export function chatSearchParams(pending: ChatPendingSearch, playbook: Pick<Playbook, "schedule_minutes"> | null): ChatSearchParams {
  return {
    name: pending.name,
    source: pending.source,
    audience: pending.config?.audience === "b2c" ? "b2c" : "b2b",
    config: pending.config,
    target_list_id: pending.target_list_id || null,
    autoExecute: true,
    scheduleMinutes: playbook?.schedule_minutes ?? null,
  };
}
