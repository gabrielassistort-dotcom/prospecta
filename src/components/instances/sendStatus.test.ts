import { describe, expect, it } from "vitest";
import { clampDailyCap, pausedUntilLabel, remainingToday, todayIn, warmupCap, warmupWeek } from "./sendStatus";

const DAY = 24 * 3_600_000;

describe("teto do número", () => {
  it("aquecimento dobra por semana a partir de 20 e para no teto", () => {
    const now = Date.parse("2026-10-21T12:00:00Z");
    const ago = (days: number) => new Date(now - days * DAY).toISOString();
    expect(warmupCap(ago(0), 80, now)).toBe(20);
    expect(warmupCap(ago(7), 80, now)).toBe(40);
    expect(warmupCap(ago(14), 80, now)).toBe(80);
    expect(warmupCap(ago(60), 80, now)).toBe(80);
    expect(warmupCap(ago(3), 10, now)).toBe(10);
    expect(warmupWeek(ago(15), now)).toBe(3);
  });

  it("teto editável fica entre 1 e 1000", () => {
    expect(clampDailyCap(0)).toBe(1);
    expect(clampDailyCap(5000)).toBe(1000);
    expect(clampDailyCap(79.6)).toBe(80);
    expect(clampDailyCap(Number.NaN)).toBe(1);
  });

  it("dia de hoje no fuso do workspace", () => {
    // 01:30 UTC ainda é dia 20 em São Paulo
    expect(todayIn("America/Sao_Paulo", new Date("2026-10-21T01:30:00Z"))).toBe("2026-10-20");
    expect(todayIn("Fuso/Inexistente", new Date("2026-10-21T15:00:00Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("restante do dia", () => {
    expect(remainingToday({ instanceId: "a", sentToday: 30, cap: 40 })).toBe(10);
    expect(remainingToday({ instanceId: "a", sentToday: 50, cap: 40 })).toBe(0);
    expect(remainingToday(undefined)).toBeNull();
  });
});

describe("pausedUntilLabel", () => {
  const now = Date.parse("2026-10-21T15:00:00Z");
  it("mostra a hora local quando a pausa ainda vale", () => {
    expect(pausedUntilLabel("2026-10-22T03:00:00Z", "America/Sao_Paulo", now)).toBe("00:00");
  });
  it("pausa vencida, vazia ou inválida não aparece", () => {
    expect(pausedUntilLabel("2026-10-21T14:00:00Z", "America/Sao_Paulo", now)).toBeNull();
    expect(pausedUntilLabel(null, "America/Sao_Paulo", now)).toBeNull();
    expect(pausedUntilLabel("ontem", "America/Sao_Paulo", now)).toBeNull();
  });
});
