import { assertEquals } from "jsr:@std/assert@1";
import { afterRun, disabledMessage, failuresOf, nextRunAt, searchOwnerOf, tasksForNewLeads } from "./plan.ts";

const NOW = "2026-10-21T15:00:00.000Z";

Deno.test("nextRunAt soma os minutos do agendamento", () => {
  assertEquals(nextRunAt(new Date(NOW), 15), "2026-10-21T15:15:00.000Z");
  assertEquals(nextRunAt(new Date(NOW), 1440), "2026-10-22T15:00:00.000Z");
});

Deno.test("falhas seguidas: sucesso zera, a 3ª desliga", () => {
  assertEquals(afterRun(0, true), { failures: 0, disable: false });
  assertEquals(afterRun(2, true), { failures: 0, disable: false });
  assertEquals(afterRun(0, false), { failures: 1, disable: false });
  assertEquals(afterRun(1, false), { failures: 2, disable: false });
  assertEquals(afterRun(2, false), { failures: 3, disable: true });
  assertEquals(failuresOf({ recurring_failures: 2 }), 2);
  assertEquals(failuresOf({ recurring_failures: "x" }), 0);
  assertEquals(failuresOf(null), 0);
  assertEquals(disabledMessage("Apify 402").startsWith("Agendamento desligado depois de 3 falhas seguidas"), true);
});

Deno.test("tarefa só para lead novo que escreveu (post ou comentário), com dono do contato ou da busca", () => {
  const owner = "11111111-1111-1111-1111-111111111111";
  const leads = [
    { id: "c1", name: "Ana", snippet_kind: "post" as const, owner_id: null },
    { id: "c2", name: "Rui", snippet_kind: "comentario" as const, owner_id: null },
    { id: "c3", name: "Loja", snippet_kind: "bio" as const, owner_id: null },
    { id: "c4", name: "", snippet_kind: "sintetico" as const, owner_id: null },
  ];
  const rows = tasksForNewLeads(leads, "Aluguel Floripa", NOW, (id) => (id === "c2" ? "22222222-2222-2222-2222-222222222222" : null), owner);
  assertEquals(rows.map((r) => [r.contact_id, r.title, r.owner_id, r.type, r.due_at, r.status]), [
    ["c1", "Lead novo com intenção: Ana", owner, "custom", NOW, "open"],
    ["c2", "Lead novo com intenção: Rui", "22222222-2222-2222-2222-222222222222", "custom", NOW, "open"],
  ]);
  assertEquals(tasksForNewLeads(leads.slice(0, 1), "x", NOW, () => null, null)[0].owner_id, null);
});

Deno.test("dono da busca vem do config quando é um uuid", () => {
  assertEquals(searchOwnerOf({ owner_id: "11111111-1111-1111-1111-111111111111" }), "11111111-1111-1111-1111-111111111111");
  assertEquals(searchOwnerOf({ created_by: "abc" }), null);
  assertEquals(searchOwnerOf(null), null);
});

Deno.test("lead com @ vira tarefa de DM do Instagram; sem @, tarefa avulsa", () => {
  const rows = tasksForNewLeads([
    { id: "c1", name: "Ana", snippet_kind: "comentario", owner_id: null, instagram: "@ana" },
    { id: "c2", name: "Bia", snippet_kind: "post", owner_id: null },
  ], "Estética", "2026-10-21T12:00:00Z", () => null, null);
  assertEquals(rows.map((r) => r.type), ["instagram_dm", "custom"]);
});
