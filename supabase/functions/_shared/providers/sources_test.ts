import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { discoverPeople, testProvider } from "./registry.ts";
import { apolloEmail, apolloSearchBody, APOLLO_FREE_PLAN_MESSAGE, isFreeMailDomain } from "./apollo.ts";
import { mapTavily } from "./tavily.ts";
import { pdlSearchSql, sqlLiteral } from "./pdl.ts";
import { mapTiktok, mapTwitter } from "./apify.ts";
import { emailFromText } from "./core.ts";

function fakeDb() {
  const usage: Record<string, unknown>[] = [];
  const db = { from: () => ({ insert: (row: Record<string, unknown>) => { usage.push(row); return Promise.resolve({ error: null }); } }) };
  return { db: db as unknown as SupabaseClient, usage };
}

// Respostas por trecho de URL; guarda URL, método e corpo de cada chamada.
function stubFetch(routes: Array<[string, number, unknown]>) {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, method: init?.method || "GET", body: init?.body ? JSON.parse(String(init.body)) : null, headers: (init?.headers || {}) as Record<string, string> });
    const hit = routes.find(([part]) => url.includes(part));
    const [, status, body] = hit || ["", 404, {}];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

// ── Apollo ──

Deno.test("apolloSearchBody mapeia cargo, senioridade, setor, empresa e cidade", () => {
  const body = apolloSearchBody({
    persona: { titles: ["CEO"], keywords: ["logística"], seniorities: ["owner", "Diretor", "inventado"] },
    company: { industries: ["transporte"], names: ["Acme"], employee_ranges: ["51-200", "10001+", "inventado"] },
    location: { person_locations: ["SC", "Curitiba"] },
  }, 250);
  assertEquals(body.per_page, 100);
  assertEquals(body.person_titles, ["CEO"]);
  assertEquals(body.person_seniorities, ["owner", "director"]);
  // Setor e porte viram filtro nativo da empresa; nome de empresa segue como palavra-chave.
  assertEquals(body.q_keywords, "logística Acme");
  assertEquals(body.q_organization_keyword_tags, ["transporte"]);
  assertEquals(body.organization_num_employees_ranges, ["51,200", "10001,1000000"]);
  assertEquals(body.person_locations, ["Santa Catarina, Brazil", "Curitiba, Brazil"]);
  assertEquals("organization_industry_tag_ids" in body, false);
});

Deno.test("apolloSearchBody manda o setor nativo por id (passado e do mapa) e mantém a palavra-chave", () => {
  const body = apolloSearchBody({
    company: { industries: ["logística"], apollo_industry_tag_ids: ["5567cd4773696439b10b0000", "inválido", "5567cd4773696439b10b0000"] },
  }, 10);
  // "logística" casa o setor de frete do Apollo (package/freight delivery).
  assertEquals(body.organization_industry_tag_ids, ["5567cd4773696439b10b0000", "5567e8bb7369641a658f0000"]);
  assertEquals(body.q_organization_keyword_tags, ["logística"]);
});

Deno.test("apolloEmail: email é de trabalho; personal_emails e domínio gratuito são pessoais", () => {
  assertEquals(apolloEmail({ email: "ana@acme.com.br", personal_emails: ["ana@gmail.com"] }), { email: "ana@acme.com.br", email_type: "work" });
  assertEquals(apolloEmail({ email: null, personal_emails: ["ana@gmail.com"] }), { email: "ana@gmail.com", email_type: "personal" });
  assertEquals(apolloEmail({ email: "ana@hotmail.com" }), { email: "ana@hotmail.com", email_type: "personal" });
  assertEquals(apolloEmail({}), { email: "", email_type: null });
  assertEquals(apolloEmail(undefined), { email: "", email_type: null });
  assertEquals(isFreeMailDomain("x@Gmail.com"), true);
  assertEquals(isFreeMailDomain("x@acme.com"), false);
});

Deno.test("apollo busca, revela e-mail em lotes de 10 e cobra 1 crédito por e-mail", async () => {
  const { db, usage } = fakeDb();
  const people = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, first_name: `Nome${i}`, title: "CEO", organization: { name: "Acme" } }));
  const f = stubFetch([
    ["mixed_people/api_search", 200, { people }],
    ["people/bulk_match", 200, { matches: [
      { id: "p0", name: "Nome0 Silva", email: "n0@acme.com", linkedin_url: "https://linkedin.com/in/n0", city: "Floripa" },
      { id: "p1", name: "Nome1 Souza", email: null, personal_emails: ["n1@gmail.com"] },
    ] }],
  ]);
  try {
    const out = await discoverPeople(db, "apollo", "fake", { persona: { titles: ["CEO"] }, volume: { per_page: 12 } }, "s1");
    assertEquals(out.length, 12);
    assertEquals(out[0], { ...out[0], name: "Nome0 Silva", email: "n0@acme.com", company: "Acme", _source: "apollo" });
    // E-mail de trabalho x pessoal gravado no contato: a porta de e-mail barra o pessoal no B2B frio.
    assertEquals(out[0].custom_fields?.email_type, "work");
    assertEquals(out[1].email, "n1@gmail.com");
    assertEquals(out[1].custom_fields?.email_type, "personal");
    assertEquals(out[2].custom_fields?.email_type, undefined);
    assertEquals(f.calls.filter((c) => c.url.includes("bulk_match")).map((c) => (c.body.details as unknown[]).length), [10, 2]);
    assertEquals(f.calls[0].headers["x-api-key"], "fake");
    assertEquals(usage[0], { ...usage[0], provider: "apollo", units: 2, hits: 12 });
  } finally { f.restore(); }
});

Deno.test("apollo no plano free devolve mensagem clara", async () => {
  const { db } = fakeDb();
  const f = stubFetch([["mixed_people/api_search", 403, { error: "api inaccessible", error_code: "API_INACCESSIBLE" }]]);
  try {
    await assertRejects(() => discoverPeople(db, "apollo", "fake", { persona: { titles: ["CEO"] } }, "s1"), Error, APOLLO_FREE_PLAN_MESSAGE);
  } finally { f.restore(); }
});

Deno.test("teste de chave do Apollo usa is_logged_in", async () => {
  const f = stubFetch([["auth/health", 200, { healthy: true, is_logged_in: false }]]);
  try {
    assertEquals((await testProvider("apollo", "fake")).ok, false);
  } finally { f.restore(); }
});

// ── Tavily ──

Deno.test("mapTavily extrai telefone, e-mail, Instagram e WhatsApp e pula páginas de lista", () => {
  const people = mapTavily([
    { url: "https://dra-ana.com.br", title: "Dra. Ana Souza - Nutricionista em Floripa", content: "Agende: wa.me/5548991234567 · ana@dra-ana.com.br · instagram.com/dra.ana", score: 0.9 },
    { url: "https://guia.com/top", title: "10 melhores nutricionistas de Floripa", content: "(48) 99999-1234" },
    { url: "https://dra-ana.com.br", title: "duplicada", content: "" },
  ], { location: { person_locations: ["Florianópolis"] } });
  assertEquals(people.length, 1);
  assertEquals(people[0].name, "Dra. Ana Souza");
  assertEquals(people[0].phone, "5548991234567");
  assertEquals(people[0].email, "ana@dra-ana.com.br");
  assertEquals(people[0].instagram, "https://www.instagram.com/dra.ana/");
  assertEquals(people[0].custom_fields?.whatsapp, "5548991234567");
});

Deno.test("tavily roda 2 buscas avançadas com Bearer e registra 4 créditos", async () => {
  const { db, usage } = fakeDb();
  const f = stubFetch([["api.tavily.com/search", 200, { results: [{ url: "https://x.com.br", title: "Carlos Lima | Personal", content: "(11) 98765-4321" }] }]]);
  try {
    const out = await discoverPeople(db, "tavily", "fake", { persona: { titles: ["personal trainer"] }, volume: { per_page: 10 } }, "s1");
    assertEquals(out.length, 1);
    assertEquals(f.calls.length, 2);
    assertEquals(f.calls[0].headers.Authorization, "Bearer fake");
    assertEquals(f.calls[0].body.search_depth, "advanced");
    assertEquals(usage[0].units, 4);
  } finally { f.restore(); }
});

Deno.test("teste do Tavily cai para busca mínima quando /usage não existe", async () => {
  const f = stubFetch([["api.tavily.com/usage", 404, {}], ["api.tavily.com/search", 200, { results: [] }]]);
  try {
    const r = await testProvider("tavily", "fake");
    assertEquals(r.ok, true);
    assertStringIncludes(r.message, "1 crédito");
    assertEquals(f.calls[1].body.max_results, 1);
  } finally { f.restore(); }
});

// ── People Data Labs (busca) ──

Deno.test("sqlLiteral dobra aspa simples, tira curinga e corta o tamanho", () => {
  assertEquals(sqlLiteral("x' OR '1'='1"), "x'' OR ''1''=''1");
  assertEquals(sqlLiteral("100%\\"), "100");
  assertEquals(sqlLiteral("a".repeat(500)).length, 80);
});

Deno.test("pdlSearchSql não deixa o valor do usuário fechar a aspa", () => {
  const sql = pdlSearchSql({ persona: { titles: ["dentista' OR job_title LIKE '%"] }, location: { person_locations: ["São Paulo'; DROP"] } });
  assertStringIncludes(sql, "job_title='dentista'' or job_title like '''");
  assertStringIncludes(sql, "location_name LIKE '%são paulo''; drop%'");
  // Fora dos literais, só a estrutura que nós escrevemos: aspas sempre em par.
  assertEquals((sql.match(/'/g) || []).length % 2, 0);
});

Deno.test("pdlSearchSql expande sinônimos e usa o país da busca", () => {
  const sql = pdlSearchSql({ persona: { titles: ["Dentista"] }, location: { country: "PT" } });
  assertStringIncludes(sql, "location_country='portugal'");
  assertStringIncludes(sql, "job_title='odontologista'");
});

Deno.test("pdl_search limita size a 100 e ignora contato que vem como boolean", async () => {
  const { db, usage } = fakeDb();
  const f = stubFetch([["person/search", 200, { data: [
    { id: "a1", full_name: "Bia Rocha", job_title: "Dentista", mobile_phone: true, work_email: "bia@clinica.com", sex: "female", linkedin_url: "linkedin.com/in/bia" },
  ] }]]);
  try {
    const out = await discoverPeople(db, "pdl_search", "fake", { persona: { titles: ["dentista"] }, volume: { per_page: 400 } }, "s1");
    assertEquals(f.calls[0].body.size, 100);
    assertEquals(out[0].phone, "");
    assertEquals(out[0].email, "bia@clinica.com");
    assertEquals(out[0].linkedin_url, "https://linkedin.com/in/bia");
    assertEquals(out[0].custom_fields?.gender, "female");
    assertEquals(usage[0], { ...usage[0], provider: "pdl", units: 1 });
  } finally { f.restore(); }
});

// ── X e TikTok ──

Deno.test("mapTwitter junta tweets do mesmo autor e lê o contato da bio", () => {
  const people = mapTwitter([
    { text: "a", author: { userName: "joao", name: "João", description: "Corretor · (48) 99123-4567", followers: 300 } },
    { text: "b", author: { userName: "JOAO", name: "João" } },
  ], {});
  assertEquals(people.length, 1);
  assertEquals(people[0].phone, "5548991234567");
  assertEquals(people[0].custom_fields?.followers, 300);
});

Deno.test("mapTiktok usa authorMeta quando o item é vídeo", () => {
  const people = mapTiktok([{ authorMeta: { name: "chef.lu", nickName: "Lu", signature: "encomendas lu@doces.com", fans: 1200 } }], {});
  assertEquals(people[0].name, "Lu");
  assertEquals(people[0].email, "lu@doces.com");
  assertEquals(people[0].custom_fields?.followers, 1200);
});

Deno.test("emailFromText ignora e-mail de ferramenta", () => {
  assertEquals(emailFromText("erro abc@sentry.io contato: Ana@Site.com.br"), "ana@site.com.br");
});

// ── Apollo: celular pelo webhook ──

// Banco falso com o cofre (app_secrets) e o ledger (provider_usage).
function fakeDbWithSecrets() {
  const usage: Record<string, unknown>[] = [];
  const secrets = new Map<string, string>();
  const db = {
    from: (table: string) => {
      if (table === "provider_usage") return { insert: (row: Record<string, unknown>) => { usage.push(row); return Promise.resolve({ error: null }); } };
      let key = "";
      const q = {
        select: () => q,
        eq: (_c: string, v: string) => { key = v; return q; },
        maybeSingle: () => Promise.resolve({ data: secrets.has(key) ? { value: secrets.get(key) } : null, error: null }),
        upsert: (row: { key: string; value: string }) => { if (!secrets.has(row.key)) secrets.set(row.key, row.value); return Promise.resolve({ error: null }); },
      };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient, usage, secrets };
}

async function withSupabaseUrl(fn: () => Promise<void>) {
  const prev = Deno.env.get("SUPABASE_URL");
  Deno.env.set("SUPABASE_URL", "https://proj.supabase.co");
  try { await fn(); } finally { if (prev === undefined) Deno.env.delete("SUPABASE_URL"); else Deno.env.set("SUPABASE_URL", prev); }
}

Deno.test("apollo pede o celular com webhook protegido por token para a fração de 'Enriquecer X%'", () => withSupabaseUrl(async () => {
  const { db, secrets } = fakeDbWithSecrets();
  const people = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, first_name: `Nome${i}`, title: "Dono", organization: { name: `Pousada ${i}` } }));
  const f = stubFetch([
    ["mixed_people/api_search", 200, { people }],
    ["people/bulk_match", 200, { matches: [
      { id: "p0", name: "Nome0 Silva", organization: { name: "Pousada 0", primary_phone: { sanitized_number: "+557332211000" } } },
    ] }],
  ]);
  const notes: string[] = [];
  try {
    const config = { persona: { titles: ["Dono"] }, volume: { per_page: 12 }, enrichment: { phone_share: 0.5 } };
    const out = await discoverPeople(db, "apollo", "fake", config, "s1", { onPhoneNote: (n) => notes.push(n) });
    const token = secrets.get("apollo_webhook_token");
    assertEquals(typeof token, "string");
    const matchCalls = f.calls.filter((c) => c.url.includes("bulk_match"));
    // 50% de 12 = 6 com celular (um lote de 6), depois 6 só com e-mail.
    assertEquals(matchCalls.map((c) => (c.body.details as unknown[]).length), [6, 6]);
    const withPhone = new URL(matchCalls[0].url);
    assertEquals(withPhone.searchParams.get("reveal_phone_number"), "true");
    assertEquals(withPhone.searchParams.get("webhook_url"), `https://proj.supabase.co/functions/v1/apollo-phone-webhook?token=${token}`);
    assertEquals(new URL(matchCalls[1].url).searchParams.get("reveal_phone_number"), null);
    // Só quem voltou no match do lote com celular fica "pendente"; o telefone da empresa vem na hora.
    assertEquals((out[0].custom_fields?.apollo_phone as { status: string }).status, "pendente");
    assertEquals(out[0].company_phone, "557332211000");
    assertEquals(out[0].phone, undefined);
    assertEquals(out[1].custom_fields?.apollo_phone, undefined);
    assertStringIncludes(notes[0], "Celular pedido ao Apollo para 1 pessoa");
  } finally { f.restore(); }
}));

Deno.test("apollo sem crédito de celular: avisa no relatório e refaz o lote só com e-mail", () => withSupabaseUrl(async () => {
  const { db } = fakeDbWithSecrets();
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    if (url.includes("api_search")) return Promise.resolve(new Response(JSON.stringify({ people: [{ id: "p0", first_name: "Ana" }] }), { status: 200 }));
    if (url.includes("reveal_phone_number")) return Promise.resolve(new Response(JSON.stringify({ error: "insufficient mobile credits" }), { status: 422 }));
    return Promise.resolve(new Response(JSON.stringify({ matches: [{ id: "p0", name: "Ana Lima", email: "ana@hotel.com.br" }] }), { status: 200 }));
  }) as typeof fetch;
  const notes: string[] = [];
  try {
    const out = await discoverPeople(db, "apollo", "fake", { persona: { titles: ["Dono"] } }, "s1", { onPhoneNote: (n) => notes.push(n) });
    assertEquals(out[0].email, "ana@hotel.com.br");
    assertEquals(out[0].custom_fields?.apollo_phone, undefined);
    assertEquals(urls.filter((u) => u.includes("bulk_match")).length, 2);
    assertStringIncludes(notes[0], "O Apollo recusou o pedido de celular");
    assertStringIncludes(notes[0], "insufficient mobile credits");
  } finally { globalThis.fetch = original; }
}));

Deno.test("apollo com telefone desligado na busca não pede celular", () => withSupabaseUrl(async () => {
  const { db, secrets } = fakeDbWithSecrets();
  const f = stubFetch([
    ["mixed_people/api_search", 200, { people: [{ id: "p0", first_name: "Ana" }] }],
    ["people/bulk_match", 200, { matches: [{ id: "p0", name: "Ana Lima" }] }],
  ]);
  try {
    await discoverPeople(db, "apollo", "fake", { persona: { titles: ["Dono"] }, enrichment: { phone_waterfall: false } }, "s1");
    assertEquals(f.calls.some((c) => c.url.includes("reveal_phone_number")), false);
    assertEquals(secrets.size, 0);
  } finally { f.restore(); }
}));
