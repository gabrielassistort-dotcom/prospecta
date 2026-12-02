import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Preferências do workspace que valem para toda busca nova. Ficam em app_settings (só admin grava).
export type Audience = "b2b" | "b2c" | "ambos";

export interface WorkspacePrefs {
  default_audience: Audience;
  default_country: string;
  default_volume: number;
  auto_enrich: boolean;
  resend_from_email: string;
  resend_from_name: string;
  // Janela de envio do WhatsApp (o banco barra fora dela): hora cheia de início e de fim (exclusivo).
  send_window_start: number;
  send_window_end: number;
  // Dias ISO: 1 = segunda ... 7 = domingo. Gravado em csv ("1,2,3,4,5,6").
  send_weekdays: number[];
  workspace_timezone: string;
  // Modo avaliação: no máximo 20 contatos por busca, para testar com chaves grátis antes de pagar uma fonte.
  evaluation_mode: boolean;
}

export const EVALUATION_MAX_PER_SEARCH = 20;

export const PREF_KEYS = [
  "default_audience", "default_country", "default_volume", "auto_enrich", "resend_from_email", "resend_from_name",
  "send_window_start", "send_window_end", "send_weekdays", "workspace_timezone", "evaluation_mode",
] as const;

export const DEFAULT_PREFS: WorkspacePrefs = {
  default_audience: "b2b",
  default_country: "Brasil",
  default_volume: 25,
  auto_enrich: true,
  resend_from_email: "",
  resend_from_name: "",
  send_window_start: 9,
  send_window_end: 20,
  send_weekdays: [1, 2, 3, 4, 5, 6],
  workspace_timezone: "America/Sao_Paulo",
  evaluation_mode: false,
};

export const WEEKDAYS: { iso: number; label: string }[] = [
  { iso: 1, label: "seg" }, { iso: 2, label: "ter" }, { iso: 3, label: "qua" }, { iso: 4, label: "qui" },
  { iso: 5, label: "sex" }, { iso: 6, label: "sáb" }, { iso: 7, label: "dom" },
];

// Fusos do Brasil; o banco aceita qualquer nome IANA.
export const BR_TIMEZONES: { id: string; label: string }[] = [
  { id: "America/Sao_Paulo", label: "Brasília (SP, RJ, MG, Sul, GO, DF, BA, NE)" },
  { id: "America/Manaus", label: "Manaus (AM, RR, RO, MT, MS)" },
  { id: "America/Belem", label: "Belém (PA, AP)" },
  { id: "America/Fortaleza", label: "Fortaleza (CE, RN, PB, PE, PI, MA, AL, SE)" },
  { id: "America/Rio_Branco", label: "Rio Branco (AC)" },
  { id: "America/Noronha", label: "Fernando de Noronha" },
];

function hourOr(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export function parseWeekdays(raw: string | undefined): number[] {
  const days = (raw ?? "").split(",").map((d) => Number.parseInt(d.trim(), 10)).filter((d) => d >= 1 && d <= 7);
  return days.length ? [...new Set(days)].sort((a, b) => a - b) : DEFAULT_PREFS.send_weekdays;
}

// Valor gravado em app_settings (texto) para cada chave.
export function prefValue(prefs: WorkspacePrefs, key: (typeof PREF_KEYS)[number]): string {
  if (key === "send_weekdays") return [...prefs.send_weekdays].sort((a, b) => a - b).join(",");
  return String(prefs[key]);
}

// Erro de validação da janela, ou null quando está boa.
export function sendWindowError(prefs: Pick<WorkspacePrefs, "send_window_start" | "send_window_end" | "send_weekdays">): string | null {
  if (prefs.send_window_start >= prefs.send_window_end) return "O horário de início precisa ser antes do fim.";
  if (!prefs.send_weekdays.length) return "Escolha pelo menos um dia da semana.";
  return null;
}

export function parsePrefs(rows: { key: string; value: string }[]): WorkspacePrefs {
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const audience = map.get("default_audience");
  const volume = Number(map.get("default_volume"));
  return {
    default_audience: audience === "b2c" || audience === "ambos" ? audience : "b2b",
    default_country: map.get("default_country") || DEFAULT_PREFS.default_country,
    default_volume: Number.isFinite(volume) && volume > 0 ? volume : DEFAULT_PREFS.default_volume,
    auto_enrich: map.get("auto_enrich") !== "false",
    resend_from_email: map.get("resend_from_email") || "",
    resend_from_name: map.get("resend_from_name") || "",
    send_window_start: hourOr(map.get("send_window_start"), DEFAULT_PREFS.send_window_start, 0, 23),
    send_window_end: hourOr(map.get("send_window_end"), DEFAULT_PREFS.send_window_end, 1, 24),
    send_weekdays: parseWeekdays(map.get("send_weekdays")),
    workspace_timezone: map.get("workspace_timezone") || DEFAULT_PREFS.workspace_timezone,
    evaluation_mode: map.get("evaluation_mode") === "true",
  };
}

export function useWorkspacePrefs() {
  return useQuery({
    queryKey: ["workspace-prefs"],
    queryFn: async (): Promise<WorkspacePrefs> => {
      const { data, error } = await supabase.from("app_settings").select("key, value").in("key", [...PREF_KEYS]);
      if (error) throw error;
      return parsePrefs(data || []);
    },
  });
}
