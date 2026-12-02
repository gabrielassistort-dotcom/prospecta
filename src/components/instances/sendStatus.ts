// Teto diário por número e aquecimento: funções puras (espelham instance_effective_cap do banco, que é quem decide).

export const DAILY_CAP_MIN = 1;
export const DAILY_CAP_MAX = 1000;
export const WARMUP_START = 20;
const WEEK_MS = 7 * 24 * 3_600_000;
const MAX_DOUBLINGS = 6;

// Dia de hoje (AAAA-MM-DD) no fuso do workspace: é a chave de instance_daily_usage.
export function todayIn(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  }
}

// Rampa: 20 na 1ª semana, 40 na 2ª, 80 na 3ª... sem passar do teto escolhido.
export function warmupCap(startedAt: string | null | undefined, dailyCap: number, now: number = Date.now()): number {
  const start = startedAt ? Date.parse(startedAt) : now;
  const weeks = Math.max(0, Math.floor(((Number.isFinite(start) ? now - start : 0)) / WEEK_MS));
  return Math.min(dailyCap, WARMUP_START * 2 ** Math.min(MAX_DOUBLINGS, weeks));
}

export function warmupWeek(startedAt: string | null | undefined, now: number = Date.now()): number {
  const start = startedAt ? Date.parse(startedAt) : now;
  return Math.max(0, Math.floor(((Number.isFinite(start) ? now - start : 0)) / WEEK_MS)) + 1;
}

export function clampDailyCap(value: number): number {
  if (!Number.isFinite(value)) return DAILY_CAP_MIN;
  return Math.min(DAILY_CAP_MAX, Math.max(DAILY_CAP_MIN, Math.round(value)));
}

export interface InstanceSendStatus {
  instanceId: string;
  sentToday: number;
  cap: number | null;
}

export function remainingToday(s: InstanceSendStatus | undefined): number | null {
  if (!s || s.cap === null) return null;
  return Math.max(0, s.cap - s.sentToday);
}

/** Número pausado pela saúde do envio (paused_until no futuro). Devolve a hora "HH:mm" no fuso do workspace, ou null. */
export function pausedUntilLabel(pausedUntil: string | null | undefined, timeZone = "America/Sao_Paulo", now: number = Date.now()): string | null {
  if (!pausedUntil) return null;
  const until = Date.parse(pausedUntil);
  if (Number.isNaN(until) || until <= now) return null;
  const opts: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };
  try {
    return new Intl.DateTimeFormat("pt-BR", { ...opts, timeZone }).format(until);
  } catch {
    return new Intl.DateTimeFormat("pt-BR", opts).format(until);
  }
}
