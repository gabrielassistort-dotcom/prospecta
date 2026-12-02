// Distribuição de leads, alerta de resposta sem retorno e exigência de verificação de e-mail (app_settings).

export type AutoAssign = "off" | "round_robin";

export interface TeamSettings {
  auto_assign_owner: AutoAssign;
  reply_alert_minutes: number;
  email_require_verification: boolean;
}

export const TEAM_SETTING_KEYS = ["auto_assign_owner", "reply_alert_minutes", "email_require_verification"] as const;

export const DEFAULT_TEAM_SETTINGS: TeamSettings = {
  auto_assign_owner: "off",
  reply_alert_minutes: 15,
  email_require_verification: true,
};

export const REPLY_ALERT_MIN = 5;
export const REPLY_ALERT_MAX = 1440;

export function parseTeamSettings(rows: { key: string; value: string | null }[]): TeamSettings {
  const get = (k: string) => rows.find((r) => r.key === k)?.value ?? undefined;
  const minutes = Number(get("reply_alert_minutes"));
  return {
    auto_assign_owner: get("auto_assign_owner") === "round_robin" ? "round_robin" : "off",
    reply_alert_minutes: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : DEFAULT_TEAM_SETTINGS.reply_alert_minutes,
    email_require_verification: get("email_require_verification") !== "off",
  };
}

export function replyAlertError(minutes: number): string | null {
  if (!Number.isInteger(minutes)) return "Use minutos inteiros";
  if (minutes < REPLY_ALERT_MIN || minutes > REPLY_ALERT_MAX) return `Entre ${REPLY_ALERT_MIN} e ${REPLY_ALERT_MAX} minutos`;
  return null;
}

export function teamSettingRows(s: TeamSettings, now = new Date().toISOString()) {
  return [
    { key: "auto_assign_owner", value: s.auto_assign_owner, updated_at: now },
    { key: "reply_alert_minutes", value: String(s.reply_alert_minutes), updated_at: now },
    { key: "email_require_verification", value: s.email_require_verification ? "on" : "off", updated_at: now },
  ];
}
