import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { applyApolloPhones } from "./apply.ts";

type Row = { id: string; phone: string | null; custom_fields: Record<string, unknown> };

// Banco falso: contacts (com o índice único de phone) e provider_usage.
function fakeDb(rows: Row[]) {
  const usage: Record<string, unknown>[] = [];
  const db = {
    from: (table: string) => {
      if (table === "provider_usage") return { insert: (row: Record<string, unknown>) => { usage.push(row); return Promise.resolve({ error: null }); } };
      let apolloId = "";
      let patch: Partial<Row> | null = null;
      const q = {
        select: () => q,
        update: (p: Partial<Row>) => { patch = p; return q; },
        limit: () => Promise.resolve({ data: rows.filter((r) => r.custom_fields.apollo_id === apolloId).map((r) => structuredClone(r)), error: null }),
        eq: (col: string, v: string) => {
          if (col === "custom_fields->>apollo_id") { apolloId = v; return q; }
          const row = rows.find((r) => r.id === v)!;
          if (patch?.phone && rows.some((r) => r.id !== v && r.phone === patch!.phone)) {
            return Promise.resolve({ error: { message: "duplicate key value violates unique constraint \"idx_contacts_phone\"", code: "23505" } });
          }
          Object.assign(row, patch);
          return Promise.resolve({ error: null });
        },
      };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient, usage };
}

const pending = { status: "pendente", requested_at: "2026-11-12T12:00:00Z" };
const now = new Date("2026-11-12T12:05:00Z");
const mobile = (n: string) => ({ sanitized_number: n, type_cd: "mobile", status_cd: "valid_number" });

Deno.test("celular do Apollo entra no contato sem telefone e conta 8 créditos", async () => {
  const rows: Row[] = [{ id: "c1", phone: "", custom_fields: { apollo_id: "a1", apollo_phone: pending, source_search_id: "s1", email: "x@y.com" } }];
  const { db, usage } = fakeDb(rows);
  const r = await applyApolloPhones(db, { credits_consumed: 8, people: [{ id: "a1", status: "success", phone_numbers: [mobile("+5571988887777")] }] }, now);
  assertEquals(r, { received: 1, updated: 1, found: 1, notFound: 0, listIds: [] });
  assertEquals(rows[0].phone, "5571988887777");
  assertEquals(rows[0].custom_fields.email, "x@y.com");
  assertEquals(rows[0].custom_fields.phone_source, "apollo");
  assertEquals((rows[0].custom_fields.apollo_phone as { status: string }).status, "achado");
  assertEquals(usage[0], { ...usage[0], provider: "apollo", operation: "phone_reveal", units: 8, hits: 1, search_id: "s1", contact_id: "c1" });
});

Deno.test("entrega repetida do Apollo não grava nem cobra de novo", async () => {
  const rows: Row[] = [{ id: "c1", phone: "", custom_fields: { apollo_id: "a1", apollo_phone: pending } }];
  const { db, usage } = fakeDb(rows);
  const body = { credits_consumed: 8, people: [{ id: "a1", status: "success", phone_numbers: [mobile("+5571988887777")] }] };
  await applyApolloPhones(db, body, now);
  const again = await applyApolloPhones(db, body, now);
  assertEquals(again.updated, 0);
  assertEquals(usage.length, 1);
});

Deno.test("contato que já tem telefone não é sobrescrito; número de outro contato fica como duplicado", async () => {
  const rows: Row[] = [
    { id: "c1", phone: "557133334444", custom_fields: { apollo_id: "a1", apollo_phone: pending } },
    { id: "c2", phone: "", custom_fields: { apollo_id: "a2", apollo_phone: pending } },
    { id: "c3", phone: "5571911112222", custom_fields: {} },
  ];
  const { db } = fakeDb(rows);
  await applyApolloPhones(db, { people: [
    { id: "a1", status: "success", phone_numbers: [mobile("+5571988887777")] },
    { id: "a2", status: "success", phone_numbers: [mobile("+5571911112222")] },
  ] }, now);
  assertEquals(rows[0].phone, "557133334444");
  const first = rows[0].custom_fields.apollo_phone as { status: string; phone: string };
  assertEquals([first.status, first.phone], ["ja_tinha", "5571988887777"]);
  assertEquals(rows[1].phone, "");
  assertEquals((rows[1].custom_fields.apollo_phone as { status: string }).status, "duplicado");
});

Deno.test("Apollo sem número: marca sem_numero e não cobra; id desconhecido é ignorado", async () => {
  const rows: Row[] = [{ id: "c1", phone: "", custom_fields: { apollo_id: "a1", apollo_phone: pending } }];
  const { db, usage } = fakeDb(rows);
  const r = await applyApolloPhones(db, { people: [{ id: "a1", status: "no_phone_found", phone_numbers: [] }, { id: "zz", phone_numbers: [] }] }, now);
  assertEquals(r, { received: 2, updated: 1, found: 0, notFound: 1, listIds: [] });
  assertEquals((rows[0].custom_fields.apollo_phone as { status: string }).status, "sem_numero");
  assertEquals(usage.length, 0);
});
