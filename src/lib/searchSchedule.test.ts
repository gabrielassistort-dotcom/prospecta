import { describe, expect, it } from "vitest";
import { scheduleFields, scheduleLabel, timeAgo } from "./searchSchedule";

describe("busca recorrente", () => {
  it("rótulo da pill", () => {
    expect(scheduleLabel(15)).toBe("a cada 15 min");
    expect(scheduleLabel(60)).toBe("a cada 1 h");
    expect(scheduleLabel(360)).toBe("a cada 6 h");
    expect(scheduleLabel(1440)).toBe("todo dia");
    expect(scheduleLabel(null)).toBeNull();
  });

  it("última execução relativa", () => {
    const now = Date.parse("2026-10-21T12:00:00Z");
    expect(timeAgo("2026-10-21T11:59:40Z", now)).toBe("agora");
    expect(timeAgo("2026-10-21T11:45:00Z", now)).toBe("há 15 min");
    expect(timeAgo("2026-10-21T09:00:00Z", now)).toBe("há 3 h");
    expect(timeAgo("2026-10-19T12:00:00Z", now)).toBe("há 2 dias");
    expect(timeAgo(null, now)).toBeNull();
  });

  it("grava schedule_minutes dentro de 15..10080 e next_run_at = agora + intervalo; sem repetição zera", () => {
    const now = new Date("2026-10-21T12:00:00Z");
    expect(scheduleFields(30, now)).toEqual({ schedule_minutes: 30, next_run_at: "2026-10-21T12:30:00.000Z" });
    expect(scheduleFields(5, now).schedule_minutes).toBe(15);
    expect(scheduleFields(null, now)).toEqual({ schedule_minutes: null, next_run_at: null });
  });
});
