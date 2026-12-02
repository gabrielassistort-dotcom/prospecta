import { describe, expect, it } from "vitest";
import { parseTeamSettings, replyAlertError, teamSettingRows } from "./teamSettings";

describe("configurações da equipe", () => {
  it("padrões: distribuição desligada, alerta em 15 min, verificação de e-mail ligada", () => {
    expect(parseTeamSettings([])).toEqual({ auto_assign_owner: "off", reply_alert_minutes: 15, email_require_verification: true });
  });

  it("lê o que está gravado e ignora valor estranho", () => {
    const s = parseTeamSettings([
      { key: "auto_assign_owner", value: "round_robin" },
      { key: "reply_alert_minutes", value: "30" },
      { key: "email_require_verification", value: "off" },
    ]);
    expect(s).toEqual({ auto_assign_owner: "round_robin", reply_alert_minutes: 30, email_require_verification: false });
    expect(parseTeamSettings([{ key: "auto_assign_owner", value: "xyz" }, { key: "reply_alert_minutes", value: "abc" }]).reply_alert_minutes).toBe(15);
  });

  it("grava on/off e minutos como texto; valida o intervalo", () => {
    const rows = teamSettingRows({ auto_assign_owner: "off", reply_alert_minutes: 20, email_require_verification: true }, "t");
    expect(rows.map((r) => [r.key, r.value])).toEqual([["auto_assign_owner", "off"], ["reply_alert_minutes", "20"], ["email_require_verification", "on"]]);
    expect(replyAlertError(15)).toBeNull();
    expect(replyAlertError(2)).not.toBeNull();
    expect(replyAlertError(1.5)).not.toBeNull();
  });
});
