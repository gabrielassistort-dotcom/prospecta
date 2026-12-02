import { assertEquals } from "jsr:@std/assert@1";
import { inactivityAction, STALE_TASK_PREFIX, staleFor, staleTaskBody, staleTaskTitle } from "./inactivity.ts";

Deno.test("negócio parado com lead em negociação vira tarefa; os outros entram na cadência", () => {
  for (const s of ["respondeu", "qualificado", "reuniao", "venda"]) assertEquals(inactivityAction(s), "task", s);
  for (const s of ["novo", "contatado", "perdido", "", null]) assertEquals(inactivityAction(s as string), "enroll", String(s));
});

Deno.test("tempo parado em horas até 2 dias, depois em dias", () => {
  const now = new Date("2026-10-21T12:00:00Z");
  assertEquals(staleFor("2026-10-20T10:00:00Z", now), "26 h");
  assertEquals(staleFor("2026-10-18T12:00:00Z", now), "3 dias");
  assertEquals(staleFor("2026-10-19T12:00:00Z", now), "2 dias");
  assertEquals(staleFor(null, now), "algum tempo");
  assertEquals(staleTaskTitle("2026-10-18T12:00:00Z", now), "Negócio parado há 3 dias: retome a conversa");
  assertEquals(staleTaskTitle("2026-10-18T12:00:00Z", now).startsWith(STALE_TASK_PREFIX), true);
});

Deno.test("corpo da tarefa cita o negócio e o motivo", () => {
  const b = staleTaskBody({ title: "Plano anual", company: "Acme" }, "Maria");
  assertEquals(b.includes("Plano anual (Maria · Acme)"), true);
  assertEquals(b.includes("não entrou na cadência"), true);
});
