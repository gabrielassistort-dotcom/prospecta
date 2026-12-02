import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { DATA_SUBJECT_TASK_TITLE, dataSubjectTaskBody, ensureInboundContact, ensureOpenDeal, leadNameFromPushName } from "./inbound.ts";

Deno.test("pushName vira nome do lead só quando tem letra", () => {
  assertEquals(leadNameFromPushName("  Ana   Souza "), "Ana Souza");
  assertEquals(leadNameFromPushName("5511987654321"), "");
  assertEquals(leadNameFromPushName("🙂"), "");
  assertEquals(leadNameFromPushName(undefined), "");
});

Deno.test("tarefa do titular traz a pergunta e a origem do dado", () => {
  const body = dataSubjectTaskBody(
    { name: "Ana", source: "google_maps", consent_source: "fonte pública: google_maps", legal_basis: "legitimo_interesse" },
    "De onde vocês tiraram meu número?",
  );
  assertStringIncludes(body, "Ana perguntou");
  assertStringIncludes(body, "\"De onde vocês tiraram meu número?\"");
  assertStringIncludes(body, "Origem do dado (consent_source): fonte pública: google_maps");
  assertStringIncludes(body, "Fonte do lead (source): google_maps");
  assertStringIncludes(dataSubjectTaskBody({ name: "Sem nome" }, "x"), "O contato perguntou");
  assertStringIncludes(dataSubjectTaskBody({}, "x"), "Origem do dado (consent_source): não registrada");
  assertEquals(DATA_SUBJECT_TASK_TITLE, "Responder pedido do titular (LGPD)");
});

Deno.test("número desconhecido vira lead inbound; na lista de exclusão não", async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const updates: Record<string, unknown>[] = [];
  const db = (result: Record<string, unknown>) => ({
    rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: result, error: null }; },
    from: () => ({ update: (v: Record<string, unknown>) => { updates.push(v); return { eq: async () => ({ error: null }) }; } }),
  }) as unknown as SupabaseClient;

  const lead = await ensureInboundContact(db({ id: "c1", is_new: true }), "5511987654321", "Ana");
  assertEquals(lead, { id: "c1", isNew: true, excluded: false });
  assertEquals(calls[0], { fn: "upsert_lead_contact", args: { p_name: "Ana", p_phone: "5511987654321", p_source: "inbound", p_custom_fields: { source: "inbound" } } });
  assertStringIncludes(String(updates[0].consent_source), "inbound");

  assertEquals(await ensureInboundContact(db({ id: null, is_new: false, excluded: true }), "5511987654321", ""), { id: null, isNew: false, excluded: true });
});

Deno.test("negócio da 1ª resposta leva a empresa global do contato (company_id)", async () => {
  const inserted: Record<string, unknown>[] = [];
  // Consulta encadeável que devolve `rows` em qualquer ponto final (limit, maybeSingle, single).
  const query = (rows: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "in", "order"]) q[m] = () => q;
    q.limit = () => Object.assign(Promise.resolve({ data: Array.isArray(rows) ? rows : [], error: null }), q);
    q.single = async () => ({ data: Array.isArray(rows) ? rows[0] : rows, error: null });
    q.maybeSingle = q.single;
    return q;
  };
  const db = {
    from: (table: string) => {
      if (table === "deals") {
        const q = query([]);
        q.insert = (row: Record<string, unknown>) => { inserted.push(row); return query({ id: "d1" }); };
        return q;
      }
      if (table === "pipeline_stages") return query([{ id: "s1" }]);
      return query({ name: "Ana", company: "Acme", phone: "5511987654321", company_id: "co-1" });
    },
  } as unknown as SupabaseClient;
  assertEquals(await ensureOpenDeal(db, "c1", ["5511987654321"]), "d1");
  assertEquals(inserted[0].company_id, "co-1");
  assertEquals(inserted[0].company, "Acme");
  assertEquals(inserted[0].contact_id, "c1");
});
