import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ninaDelivered, ninaFailedAttempts, ninaLeadId, nextNinaMark, sendToNina, type ContactRow } from "./nina.ts";

const NOW = "2026-11-18T12:00:00.000Z";
const contact = (id: string, nina?: Record<string, unknown>): ContactRow => ({
  id, name: "Ana", phone: "5548999990001", company: "", city: "", status: "novo", audience: "b2b",
  is_blacklisted: false, whatsapp_valid: null, list_id: "l1", custom_fields: nina ? { nina } : {},
});

/** Banco falso: nunca suprime e guarda o que foi gravado em cada contato. */
function fakeDb() {
  const saved = new Map<string, Record<string, unknown>>();
  const db = {
    rpc: () => Promise.resolve({ data: false }),
    from: () => ({
      update: (row: { custom_fields: Record<string, unknown> }) => ({
        eq: (_col: string, id: string) => { saved.set(id, row.custom_fields.nina as Record<string, unknown>); return Promise.resolve({ error: null }); },
      }),
    }),
  } as unknown as SupabaseClient;
  return { db, saved };
}

/** Troca o fetch pela resposta dada e devolve os ids que a Nina teria recebido. */
function stubNina(reply: (ids: string[]) => Response) {
  const real = globalThis.fetch;
  const seen: string[][] = [];
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    const ids = (JSON.parse(String(init?.body)) as { id: string }[]).map((l) => l.id);
    seen.push(ids);
    return Promise.resolve(reply(ids));
  }) as typeof fetch;
  return { seen, restore: () => { globalThis.fetch = real; } };
}
const cfg = { url: "https://nina.test/functions/v1/lead-inbound", token: "nina_x", originLabel: "" };
const jsonResp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.test("id da Nina: o primeiro é estável e cada tentativa que não enviou gasta um", () => {
  assertEquals(ninaLeadId("c1"), "prospecta-c1");
  assertEquals(ninaLeadId("c1", 1), "prospecta-c1");
  assertEquals(ninaLeadId("c1", 3), "prospecta-c1-t3");
});

Deno.test("sem modelo na Nina não conta como entregue e gasta a tentativa", () => {
  const mark = nextNinaMark(null, { status: "sem_primeiro_contato", detail: "Escolha o template", ninaContactId: "n1" }, NOW);
  assertEquals(ninaDelivered(mark), false);
  assertEquals(mark.delivered_at, null);
  assertEquals(mark.error, "Escolha o template");
  assertEquals(mark.attempts, 1);
  assertEquals(ninaFailedAttempts(mark), 1);
});

Deno.test("marca antiga 'sem primeiro contato' gravada como entregue volta a contar como pendente", () => {
  const old = { delivered_at: "2026-11-15T10:00:00Z", status: "sem_primeiro_contato", detail: "Escolha o template", error: null };
  assertEquals(ninaDelivered(old), false);
  assertEquals(ninaFailedAttempts(old), 1);
});

Deno.test("quem já recebeu e volta 'duplicado' mantém a marca de enviado (o teto conta por ela)", () => {
  const sent = { delivered_at: "2026-11-18T09:00:00Z", status: "enviado", detail: "ok", error: null };
  const mark = nextNinaMark(sent, { status: "duplicado", detail: "Evento já recebido.", ninaContactId: null }, NOW);
  assertEquals(mark.status, "enviado");
  assertEquals(mark.delivered_at, "2026-11-18T09:00:00Z");
});

Deno.test("falha 1: chave recusada não marca ninguém, então o contato continua na fila", async () => {
  const { db, saved } = fakeDb();
  const nina = stubNina(() => jsonResp({ error: "Chave inválida." }, 401));
  try {
    const out = await sendToNina(db, cfg, [contact("c1"), contact("c2")], { auto: true, now: new Date(NOW) });
    assertEquals(out.map((o) => o.result), ["erro", "erro"]);
    assertEquals(out[0].detail, "401: Chave inválida.");
    assertEquals(saved.size, 0);
  } finally { nina.restore(); }
});

Deno.test("falha 2: enviado sem modelo e reenviado depois vai com id novo e é entregue de verdade", async () => {
  const { db, saved } = fakeDb();
  // A Nina real devolve "duplicado" para um id que ela já viu, mesmo sem ter mandado mensagem.
  const known = new Set<string>();
  let hasTemplate = false;
  const nina = stubNina((ids) => jsonResp({
    ok: true,
    resultados: ids.map((id) => {
      if (known.has(id)) return { id, status: "duplicado", detalhe: "Evento já recebido." };
      known.add(id);
      return hasTemplate
        ? { id, status: "enviado", detalhe: "Primeiro contato enviado (zernio).", contact_id: "n1" }
        : { id, status: "sem_primeiro_contato", detalhe: "Escolha o template de primeiro contato.", contact_id: "n1" };
    }),
  }));
  try {
    const first = await sendToNina(db, cfg, [contact("c1")], { now: new Date(NOW) });
    assertEquals(first[0].result, "sem_primeiro_contato");
    assertEquals(ninaDelivered(saved.get("c1")!), false);

    hasTemplate = true;
    const second = await sendToNina(db, cfg, [contact("c1", saved.get("c1"))], { now: new Date(NOW) });
    assertEquals(nina.seen, [["prospecta-c1"], ["prospecta-c1-t2"]]);
    assertEquals(second[0].result, "enviado");
    assertEquals(saved.get("c1")!.status, "enviado");
    assertEquals(ninaDelivered(saved.get("c1")!), true);
  } finally { nina.restore(); }
});

Deno.test("erro só de um lead marca só ele, com o motivo, e o resto do lote é entregue", async () => {
  const { db, saved } = fakeDb();
  const nina = stubNina((ids) => jsonResp({
    ok: false,
    resultados: [
      { id: ids[0], status: "enviado", detalhe: "Primeiro contato enviado (zernio).", contact_id: "n1" },
      { id: ids[1], status: "erro", detalhe: "Telefone ausente ou inválido." },
    ],
  }, 207));
  try {
    const out = await sendToNina(db, cfg, [contact("c1"), contact("c2")], { now: new Date(NOW) });
    assertEquals(out.map((o) => o.result).sort(), ["enviado", "erro"]);
    assertEquals(saved.get("c1")!.status, "enviado");
    assertEquals(saved.get("c2")!.error, "Telefone ausente ou inválido.");
    assertEquals(saved.get("c2")!.attempts, 1);
    assertEquals(saved.get("c2")!.delivered_at, null);
  } finally { nina.restore(); }
});
