import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { findPhoneWaterfall, newWaterfallState } from "./registry.ts";
import { mapFacebook, mapInstagram, linkedinInput } from "./apify.ts";
import type { ActiveProvider } from "./core.ts";

// Banco falso: só registra o que entrou em provider_usage.
function fakeDb() {
  const usage: Record<string, unknown>[] = [];
  const db = { from: () => ({ insert: (row: Record<string, unknown>) => { usage.push(row); return Promise.resolve({ error: null }); } }) };
  return { db: db as unknown as SupabaseClient, usage };
}

// Troca o fetch global por respostas por trecho de URL e devolve as URLs chamadas.
function stubFetch(routes: Array<[string, number, unknown]>): { calls: string[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const hit = routes.find(([part]) => url.includes(part));
    const [, status, body] = hit || ["", 404, {}];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const providers: ActiveProvider[] = [
  { provider: "pdl", key: "fake", phone_priority: 2 },
  { provider: "crustdata", key: "fake", phone_priority: 1 },
];

Deno.test("cascata usa o telefone da bio sem chamar provedor pago", async () => {
  const { db, usage } = fakeDb();
  const f = stubFetch([]);
  try {
    const r = await findPhoneWaterfall(db, providers, { name: "Ana", bio: "Aulas: wa.me/5548991234567" }, "s1");
    assertEquals(r, { phone: "5548991234567", provider: "bio" });
    assertEquals(f.calls.length, 0);
    assertEquals(usage.length, 0);
  } finally { f.restore(); }
});

Deno.test("cascata segue a prioridade e para no primeiro que acha", async () => {
  const { db, usage } = fakeDb();
  const f = stubFetch([
    ["crustdata.com/person/contact/enrich", 200, [{ matches: [{ person_data: { contact: { phone_numbers_info: [{ type: "mobile", country_code: "+55", phone_number: "11987654321" }] } } }] }]],
  ]);
  try {
    const r = await findPhoneWaterfall(db, providers, { name: "Bruno Lima", linkedin_url: "https://linkedin.com/in/bruno" }, "s1");
    assertEquals(r.phone, "5511987654321");
    assertEquals(r.provider, "crustdata");
    assertEquals(f.calls.some((u) => u.includes("peopledatalabs")), false);
    assertEquals(usage[0].provider, "crustdata");
    assertEquals(usage[0].units, 2);
  } finally { f.restore(); }
});

Deno.test("cascata cai para o próximo quando o primeiro não acha", async () => {
  const { db } = fakeDb();
  const f = stubFetch([
    ["crustdata.com/person/contact/enrich", 200, [{ matches: [] }]],
    ["peopledatalabs.com/v5/person/enrich", 200, { data: { mobile_phone: "+5521987654321", work_email: "c@x.com" } }],
  ]);
  try {
    const r = await findPhoneWaterfall(db, providers, { name: "Carla", linkedin_url: "https://linkedin.com/in/carla" }, "s1");
    assertEquals(r, { phone: "5521987654321", email: "c@x.com", provider: "pdl", paidTried: true });
  } finally { f.restore(); }
});

Deno.test("provedor fora do ar não derruba a cascata", async () => {
  const { db } = fakeDb();
  const f = stubFetch([
    ["crustdata.com", 500, { message: "boom" }],
    ["peopledatalabs.com", 404, {}],
  ]);
  try {
    const r = await findPhoneWaterfall(db, providers, { name: "Davi", linkedin_url: "https://linkedin.com/in/davi" }, "s1");
    assertEquals(r.phone, undefined);
  } finally { f.restore(); }
});

Deno.test("mapInstagram tira o WhatsApp da bio", () => {
  const people = mapInstagram([{ username: "prof.ana", fullName: "Ana Souza", biography: "Beach tennis 🎾 (48) 99123-4567", externalUrl: "" }]);
  assertEquals(people[0].phone, "5548991234567");
  assertEquals(people[0].instagram, "https://www.instagram.com/prof.ana/");
});

Deno.test("mapFacebook sem IA casa por radical e sem acento; com IA não corta antes", () => {
  const items = [
    { user: { name: "Ana" }, text: "Procuro ALUGUEL de apartamento no Centro" },
    { user: { name: "Bob" }, text: "Alugo kitnet mobiliada" },
    { user: { name: "Cid" }, text: "Vendo bicicleta" },
  ];
  assertEquals(mapFacebook(items, { query: "alugar" }).map((p) => p.name), ["Ana", "Bob"]);
  assertEquals(mapFacebook(items, { query: "alugar" }, false).map((p) => p.name), ["Ana", "Bob", "Cid"]);
});

Deno.test("mapFacebook mantém só posts que falam do termo", () => {
  const items = [
    { user: { name: "Eva", profileUrl: "https://fb.com/eva" }, text: "Alguém indica professor de beach tennis?" },
    { user: { name: "Fábio", profileUrl: "https://fb.com/fabio" }, text: "Vendo bicicleta" },
  ];
  const people = mapFacebook(items, { query: "beach tennis" });
  assertEquals(people.map((p) => p.name), ["Eva"]);
});

Deno.test("linkedinInput usa modo Short e Brasil quando não há cidade", () => {
  const input = linkedinInput({ query: "fisioterapeuta", persona: { titles: ["Fisioterapeuta"] } }, 60);
  assertEquals(input.profileScraperMode, "Short");
  assertEquals(input.locations, ["Brazil"]);
  assertEquals(input.takePages, 3);
});

Deno.test("telefone da empresa não vira telefone da pessoa", async () => {
  const { db } = fakeDb();
  const f = stubFetch([["crustdata.com", 200, [{ matches: [] }]], ["peopledatalabs.com", 404, {}]]);
  try {
    const r = await findPhoneWaterfall(db, providers, { name: "Gil", company: "Acme", company_phone: "(11) 3456-7890" }, "s1");
    assertEquals(r.phone, undefined);
  } finally { f.restore(); }
});

Deno.test("chave sem crédito tira o provedor da cascata na mesma execução", async () => {
  const { db } = fakeDb();
  const f = stubFetch([["crustdata.com", 402, { message: "no credits" }], ["peopledatalabs.com", 404, {}]]);
  const state = newWaterfallState();
  try {
    await findPhoneWaterfall(db, providers, { name: "Hugo", linkedin_url: "https://linkedin.com/in/hugo" }, "s1", state);
    const before = f.calls.filter((u) => u.includes("crustdata")).length;
    await findPhoneWaterfall(db, providers, { name: "Iara", linkedin_url: "https://linkedin.com/in/iara" }, "s1", state);
    assertEquals(f.calls.filter((u) => u.includes("crustdata")).length, before);
    assertEquals(state.excluded.has("crustdata"), true);
    // O motivo fica guardado para o relatório da busca, e as consultas pagas são contadas.
    assertEquals(state.errors.get("crustdata"), "Sem créditos no provedor. Recarregue o plano e teste de novo.");
    assertEquals(state.lookups > 0, true);
  } finally { f.restore(); }
});

Deno.test("sem permissão de gasto, só a bio é consultada", async () => {
  const { db } = fakeDb();
  const f = stubFetch([]);
  try {
    const r = await findPhoneWaterfall(db, providers, { name: "Joana", linkedin_url: "https://linkedin.com/in/joana" }, "s1", newWaterfallState(), false);
    assertEquals(r, {});
    assertEquals(f.calls.length, 0);
  } finally { f.restore(); }
});
