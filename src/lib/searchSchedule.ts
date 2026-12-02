// Busca recorrente: a mesma busca roda de novo sozinha e só itens novos entram (lead_searches.schedule_minutes).

export const SCHEDULE_OPTIONS: { minutes: number | null; label: string }[] = [
  { minutes: null, label: "Não repetir" },
  { minutes: 15, label: "A cada 15 min" },
  { minutes: 30, label: "A cada 30 min" },
  { minutes: 60, label: "A cada 1 h" },
  { minutes: 360, label: "A cada 6 h" },
  { minutes: 1440, label: "Diário" },
];

export const SCHEDULE_MIN = 15;
export const SCHEDULE_MAX = 10080;

/** "a cada 15 min", "a cada 6 h", "todo dia", "a cada 2 dias". */
export function scheduleLabel(minutes: number | null | undefined): string | null {
  if (!minutes || minutes < SCHEDULE_MIN) return null;
  if (minutes === 1440) return "todo dia";
  if (minutes % 1440 === 0) return `a cada ${minutes / 1440} dias`;
  if (minutes % 60 === 0) return `a cada ${minutes / 60} h`;
  return `a cada ${minutes} min`;
}

/** "agora", "há 5 min", "há 3 h", "há 2 dias". */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} dia${d === 1 ? "" : "s"}`;
}

/** Campos gravados na busca. A busca roda agora; a próxima volta é daqui a `minutes` (senão a 1ª rodaria em dobro). */
export function scheduleFields(minutes: number | null, now = new Date()): { schedule_minutes: number | null; next_run_at: string | null } {
  if (!minutes) return { schedule_minutes: null, next_run_at: null };
  const clamped = Math.min(SCHEDULE_MAX, Math.max(SCHEDULE_MIN, Math.round(minutes)));
  return { schedule_minutes: clamped, next_run_at: new Date(now.getTime() + clamped * 60_000).toISOString() };
}
