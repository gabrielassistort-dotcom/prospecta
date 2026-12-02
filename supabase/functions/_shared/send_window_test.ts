import { assertEquals } from "jsr:@std/assert@1";
import { isInWindow, nextWindowStart, parseSendWindow, withinReplyWindow, type SendWindow } from "./send_window.ts";

const SP: SendWindow = { startHour: 9, endHour: 20, weekdays: [1, 2, 3, 4, 5, 6], timeZone: "America/Sao_Paulo" };

Deno.test("parseSendWindow lê app_settings e cai no padrão quando vem lixo", () => {
  const w = parseSendWindow(new Map([["send_window_start", "8"], ["send_window_end", "18"], ["send_weekdays", "1, 2,3,9"], ["workspace_timezone", "America/Manaus"]]));
  assertEquals(w, { startHour: 8, endHour: 18, weekdays: [1, 2, 3], timeZone: "America/Manaus" });
  const d = parseSendWindow({ send_window_start: "x", send_weekdays: "", workspace_timezone: "Lua/Base" });
  assertEquals(d, { startHour: 9, endHour: 20, weekdays: [1, 2, 3, 4, 5, 6], timeZone: "America/Sao_Paulo" });
});

Deno.test("janela no fuso do workspace", () => {
  // 2026-10-21 (quarta) 12:00 UTC = 09:00 em São Paulo
  assertEquals(isInWindow(new Date("2026-10-21T12:00:00Z"), SP), true);
  assertEquals(isInWindow(new Date("2026-10-21T11:59:00Z"), SP), false);
  // 20:00 local já está fora (fim exclusivo)
  assertEquals(isInWindow(new Date("2026-10-21T23:00:00Z"), SP), false);
  // domingo fora
  assertEquals(isInWindow(new Date("2026-10-25T15:00:00Z"), SP), false);
});

Deno.test("nextWindowStart: antes da abertura vai para as 9h do mesmo dia", () => {
  const next = nextWindowStart(new Date("2026-10-21T09:10:00Z"), SP); // 06:10 local
  assertEquals(next.toISOString(), "2026-10-21T12:00:00.000Z");
});

Deno.test("nextWindowStart: depois do fechamento vai para o dia seguinte", () => {
  const next = nextWindowStart(new Date("2026-10-21T23:30:00Z"), SP); // 20:30 local, quarta
  assertEquals(next.toISOString(), "2026-10-22T12:00:00.000Z");
});

Deno.test("nextWindowStart: sábado à noite pula o domingo", () => {
  const next = nextWindowStart(new Date("2026-10-24T23:30:00Z"), SP); // sábado 20:30 local
  assertEquals(next.toISOString(), "2026-10-26T12:00:00.000Z"); // segunda 09:00
});

Deno.test("nextWindowStart com nextDay (teto batido) pula o resto de hoje", () => {
  const next = nextWindowStart(new Date("2026-10-21T15:00:00Z"), SP, { nextDay: true }); // quarta 12:00 local
  assertEquals(next.toISOString(), "2026-10-22T12:00:00.000Z");
  // janela aberta e sem nextDay: é agora
  const now = new Date("2026-10-21T15:00:00Z");
  assertEquals(nextWindowStart(now, SP).getTime(), now.getTime());
});

Deno.test("withinReplyWindow: só nas últimas 24 h", () => {
  const now = Date.parse("2026-10-21T15:00:00Z");
  assertEquals(withinReplyWindow("2026-10-21T10:00:00Z", now), true);
  assertEquals(withinReplyWindow("2026-10-20T14:59:00Z", now), false);
  assertEquals(withinReplyWindow(null, now), false);
  assertEquals(withinReplyWindow("lixo", now), false);
});
