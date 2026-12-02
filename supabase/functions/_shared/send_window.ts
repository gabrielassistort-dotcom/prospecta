// Janela de envio no fuso do workspace: funções puras (sem banco) para testar.
// A regra que barra é do banco (in_send_window / reserve_instance_send); aqui só calculamos
// QUANDO a janela abre de novo, para reagendar a campanha em vez de insistir a cada minuto.

export interface SendWindow {
  startHour: number; // 0-23, inclusive
  endHour: number; // 1-24, exclusivo
  weekdays: number[]; // ISO: 1 = segunda ... 7 = domingo
  timeZone: string;
}

export const DEFAULT_WINDOW: SendWindow = { startHour: 9, endHour: 20, weekdays: [1, 2, 3, 4, 5, 6], timeZone: "America/Sao_Paulo" };

const STEP_MS = 15 * 60_000;
const MAX_STEPS = 8 * 24 * 4; // 8 dias em passos de 15 min

// Lê as chaves de app_settings (send_window_start, send_window_end, send_weekdays, workspace_timezone).
export function parseSendWindow(map: Map<string, string> | Record<string, string | undefined>): SendWindow {
  const get = (k: string) => (map instanceof Map ? map.get(k) : map[k]) ?? "";
  const start = Number.parseInt(get("send_window_start"), 10);
  const end = Number.parseInt(get("send_window_end"), 10);
  const days = get("send_weekdays").split(",").map((d) => Number.parseInt(d.trim(), 10)).filter((d) => d >= 1 && d <= 7);
  const tz = get("workspace_timezone").trim();
  return {
    startHour: Number.isFinite(start) && start >= 0 && start <= 23 ? start : DEFAULT_WINDOW.startHour,
    endHour: Number.isFinite(end) && end >= 1 && end <= 24 ? end : DEFAULT_WINDOW.endHour,
    weekdays: days.length ? [...new Set(days)] : DEFAULT_WINDOW.weekdays,
    timeZone: isValidTimeZone(tz) ? tz : DEFAULT_WINDOW.timeZone,
  };
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface LocalParts { date: string; hour: number; isoDow: number }

const DOW: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function localParts(at: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24, isoDow: DOW[get("weekday")] ?? 1 };
}

export function isInWindow(at: Date, w: SendWindow): boolean {
  const p = localParts(at, w.timeZone);
  return p.hour >= w.startHour && p.hour < w.endHour && w.weekdays.includes(p.isoDow);
}

// Próximo instante em que a janela está aberta. Com nextDay, pula o resto do dia local de hoje
// (teto diário batido: só amanhã). Devolve `from` se a janela já está aberta e nextDay é falso.
export function nextWindowStart(from: Date, w: SendWindow, opts: { nextDay?: boolean } = {}): Date {
  const today = localParts(from, w.timeZone).date;
  if (!opts.nextDay && isInWindow(from, w)) return from;
  let t = Math.ceil(from.getTime() / STEP_MS) * STEP_MS;
  for (let i = 0; i < MAX_STEPS; i++, t += STEP_MS) {
    const at = new Date(t);
    if (opts.nextDay && localParts(at, w.timeZone).date === today) continue;
    if (isInWindow(at, w)) return at;
  }
  // Janela impossível (ex.: início >= fim): tenta de novo em 1 hora.
  return new Date(from.getTime() + 3_600_000);
}

// Resposta a quem escreveu nas últimas 24 h pode sair fora da janela de horário (o teto do dia continua valendo).
export const REPLY_WINDOW_MS = 24 * 3_600_000;

export function withinReplyWindow(lastInboundAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const t = new Date(lastInboundAt).getTime();
  return Number.isFinite(t) && t <= now + 60_000 && now - t < REPLY_WINDOW_MS;
}
