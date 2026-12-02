import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { discoveryPart, finalizeDiscovery, snippetKindOf, snippetOf, SNIPPET_MAX } from "./discovery.ts";
import { competitorPostsInput, competitorPostUrls, mapFacebook, mapInstagram, mapInstagramAudience, mapInstagramComments, mapLinkedin, mapMaps, mapTiktok, mapTwitter, instagramInput } from "./apify.ts";
import { mapTavily } from "./tavily.ts";
import { mapPdlSearch } from "./pdl.ts";
import { applyAudienceFilters, meetsFollowers } from "./filters.ts";

const NOW = "2026-10-21T15:00:00.000Z";
// Contexto de descoberta do lead (sem contexto, objeto vazio: o campo lido sai undefined, como antes).
const ctx = (p: unknown) => ((p as { custom_fields?: Record<string, unknown> } | null)?.custom_fields?.discovery_context ?? {}) as Record<string, unknown>;

Deno.test("snippetOf junta espaços e corta em 280 com reticências", () => {
  assertEquals(snippetOf("  oi \n  tudo   bem "), "oi tudo bem");
  const long = snippetOf("a".repeat(400));
  assertEquals(long.length, SNIPPET_MAX);
  assert(long.endsWith("…"));
});

Deno.test("finalizeDiscovery completa fonte e data e cai para bio, cargo ou descrição", () => {
  const withPart = finalizeDiscovery({ name: "Ana", _source: "twitter", custom_fields: { discovery_context: discoveryPart({ snippet: "procuro dentista", url: "https://x.com/a/1" }) } }, "twitter", NOW);
  assertEquals(ctx(withPart), { source: "twitter", snippet: "procuro dentista", url: "https://x.com/a/1", group: "", found_at: NOW, snippet_kind: "post" });
  const b2b = finalizeDiscovery({ name: "Carlos", title: "CEO", company: "Acme", linkedin_url: "https://linkedin.com/in/c", _source: "vibe" }, "vibe", NOW);
  assertEquals(ctx(b2b).snippet, "CEO · Acme");
  assertEquals(ctx(b2b).url, "https://linkedin.com/in/c");
  const fc = finalizeDiscovery({ name: "Loja", company_description: "Loja de tintas em Joinville", website: "https://tintas.com" } as unknown as Parameters<typeof finalizeDiscovery>[0], "firecrawl", NOW);
  assertEquals(ctx(fc), { source: "firecrawl", snippet: "Loja de tintas em Joinville", url: "https://tintas.com", group: "", found_at: NOW, snippet_kind: "bio" });
});

Deno.test("finalizeDiscovery não muda a pessoa original", () => {
  const p = { name: "Ana", _source: "x", custom_fields: { a: 1 } };
  finalizeDiscovery(p, "x", NOW);
  assertEquals(p.custom_fields, { a: 1 });
});

Deno.test("todas as fontes do Apify preenchem trecho e link", () => {
  const li = mapLinkedin([{ firstName: "Ana", lastName: "S", headline: "Head de Vendas na Acme", publicIdentifier: "ana" }]);
  assertEquals(ctx(li[0]).snippet, "Head de Vendas na Acme");
  const fb = mapFacebook([{ user: { name: "Bia" }, text: "Alguém indica pintor?", url: "https://fb.com/p/1", groupTitle: "Moradores do Centro" }], {});
  assertEquals(ctx(fb[0]), { snippet: "Alguém indica pintor?", url: "https://fb.com/p/1", group: "Moradores do Centro", snippet_kind: "post", author: "Bia" });
  const maps = mapMaps([{ title: "Clínica Bela", categoryName: "Clínica de estética", totalScore: 4.8, reviewsCount: 120, url: "https://maps/x", searchString: "clínica de estética" }]);
  assertEquals(ctx(maps[0]).snippet, "Clínica de estética · nota 4,8 (120 avaliações)");
  assertEquals(ctx(maps[0]).group, "clínica de estética");
  const tw = mapTwitter([{ text: "Preciso de um contador", url: "https://x.com/j/1", author: { userName: "j", name: "J" } }], { query: "contador" });
  assertEquals(ctx(tw[0]).snippet, "Preciso de um contador");
  const tv = mapTavily([{ url: "https://dra.com", title: "Dra. Lu - Dentista", content: "Clínica no centro" }], {});
  assertEquals(ctx(tv[0]).snippet, "Clínica no centro");
  const pdl = mapPdlSearch([{ full_name: "Rui", job_title: "cto", job_company_name: "Beta" }]);
  assertEquals(ctx(pdl[0]).snippet, "cto · Beta");
});

Deno.test("Instagram por perfil grava seguidores e bio", () => {
  const p = mapInstagram([{ username: "dra.lu", fullName: "Lu", biography: "Estética · wa.me/5548991234567", followersCount: 3200, isBusinessAccount: true }]);
  assertEquals(p[0].custom_fields?.followers, 3200);
  assertEquals(p[0].custom_fields?.bio, "Estética · wa.me/5548991234567");
  assertEquals(p[0].phone, "5548991234567");
});

Deno.test("Instagram por hashtag lê posts: legenda vira gatilho, autor vira lead, sem repetir", () => {
  const input = instagramInput({ instagram: { hashtags: ["harmonizacaofacial"] } }, 50);
  assertEquals(input.resultsType, "posts");
  assertEquals((input as Record<string, unknown>).directUrls, ["https://www.instagram.com/explore/tags/harmonizacaofacial/"]);
  const people = mapInstagram([
    { ownerUsername: "maria", shortCode: "a1", caption: "Quero fazer harmonização, alguém indica?", url: "https://instagram.com/p/a1", inputUrl: "https://www.instagram.com/explore/tags/harmonizacaofacial/" },
    { ownerUsername: "MARIA", shortCode: "a2", caption: "outro post" },
  ], { instagram: { hashtags: ["harmonizacaofacial"] } });
  assertEquals(people.length, 1);
  assertEquals(people[0].name, "maria");
  assertEquals(ctx(people[0]), { snippet: "Quero fazer harmonização, alguém indica?", url: "https://instagram.com/p/a1", group: "#harmonizacaofacial", snippet_kind: "post", author: "maria" });
  assertEquals(people[0].custom_fields?.followers, undefined);
});

Deno.test("comentários do Instagram: texto do comentário é o gatilho", () => {
  const people = mapInstagramComments([
    { text: "Quanto custa? Me chama no 48 99123-4567", ownerUsername: "joana", owner: { full_name: "Joana Reis" }, postUrl: "https://instagram.com/p/x" },
    { text: "repetida", ownerUsername: "joana" },
    { text: "sem dono" },
  ]);
  assertEquals(people.length, 1);
  assertEquals(people[0].name, "Joana Reis");
  assertEquals(people[0].phone, "5548991234567");
  assertEquals(people[0]._source, "instagram_comments");
  assertEquals(ctx(people[0]).snippet, "Quanto custa? Me chama no 48 99123-4567");
});

Deno.test("público de concorrente: quem comentou nos posts do @concorrente, sem o próprio concorrente", () => {
  const cfg = { instagram: { competitors: ["@ClinicaRival", "https://www.instagram.com/outra/"] }, location: { person_locations: ["Florianópolis"] } };
  assertEquals(competitorPostsInput(cfg), {
    directUrls: ["https://www.instagram.com/clinicarival/", "https://www.instagram.com/outra/"], resultsType: "posts", resultsLimit: 5, addParentData: false,
  });
  const posts = competitorPostUrls([
    { url: "https://www.instagram.com/p/A1/", ownerUsername: "clinicarival" },
    { shortCode: "B2", inputUrl: "https://www.instagram.com/outra/" },
    { username: "clinicarival", followersCount: 10 },
  ]);
  assertEquals([...posts], [["https://www.instagram.com/p/A1/", "clinicarival"], ["https://www.instagram.com/p/B2/", "outra"]]);
  const people = mapInstagramAudience([
    { text: "Quanto custa o botox?", ownerUsername: "ana.b", owner: { full_name: "Ana B" }, postUrl: "https://instagram.com/p/A1" },
    { text: "repetida", ownerUsername: "ANA.B", postUrl: "https://instagram.com/p/A1" },
    { text: "Obrigada!", ownerUsername: "clinicarival", postUrl: "https://instagram.com/p/A1" },
    { text: "Tem horário sábado?", ownerUsername: "rui", inputUrl: "https://www.instagram.com/p/B2/" },
    { text: "", ownerUsername: "mudo" },
  ], posts, cfg);
  assertEquals(people.map((p) => p.name), ["Ana B", "rui"]);
  assertEquals(people[0]._source, "instagram_followers");
  assertEquals(ctx(people[0]), { snippet: "Quanto custa o botox?", url: "https://instagram.com/p/A1", group: "@clinicarival", snippet_kind: "comentario", author: "ana.b" });
  assertEquals(people[1].custom_fields?.competitor, "@outra");
  // Cidade da busca é só dica.
  assertEquals(people[0].city, "");
  assertEquals(people[0].custom_fields?.city_inferred, "Florianópolis");
});

Deno.test("cidade da busca não vira city em post, comentário, X e TikTok; Maps e LinkedIn mantêm a declarada", () => {
  const cfg = { location: { person_locations: ["Recife"] } };
  const fb = mapFacebook([{ user: { name: "Bia" }, text: "Alguém indica pintor?", location: "Olinda" }], cfg);
  assertEquals([fb[0].city, fb[0].custom_fields?.city_inferred], ["", "Olinda"]);
  const ig = mapInstagram([{ ownerUsername: "maria", shortCode: "a1", caption: "oi" }], cfg);
  assertEquals([ig[0].city, ig[0].custom_fields?.city_inferred], ["", "Recife"]);
  const com = mapInstagramComments([{ text: "quero", ownerUsername: "jo" }], cfg);
  assertEquals([com[0].city, com[0].custom_fields?.city_inferred], ["", "Recife"]);
  const tw = mapTwitter([{ text: "Preciso de contador", author: { userName: "j", location: "Caruaru" } }], cfg);
  assertEquals([tw[0].city, tw[0].custom_fields?.city_inferred], ["", "Caruaru"]);
  const tk = mapTiktok([{ uniqueId: "lu", signature: "dança" }], cfg);
  assertEquals([tk[0].city, tk[0].custom_fields?.city_inferred], ["", "Recife"]);
  assertEquals(mapMaps([{ title: "Clínica", city: "Recife" }])[0].city, "Recife");
  const biz = mapInstagram([{ username: "loja", biography: "Loja", businessAddress: { city_name: "Olinda" }, followersCount: 1 }], cfg);
  assertEquals([biz[0].city, biz[0].custom_fields?.city_inferred], ["Olinda", undefined]);
});

Deno.test("snippet_kind marca o que a pessoa escreveu e o que é perfil", () => {
  assertEquals(ctx(mapInstagramComments([{ text: "quero", ownerUsername: "jo" }])[0]).snippet_kind, "comentario");
  assertEquals(ctx(mapInstagram([{ username: "dra", biography: "Estética", followersCount: 1 }])[0]).snippet_kind, "bio");
  assertEquals(ctx(mapInstagram([{ username: "dra", followersCount: 1 }])[0]).snippet_kind, "sintetico");
  assertEquals(ctx(mapLinkedin([{ firstName: "Ana", headline: "CEO" }])[0]).snippet_kind, "bio");
  assertEquals(ctx(mapMaps([{ title: "Clínica", categoryName: "Clínica" }])[0]).snippet_kind, "bio");
  assertEquals(ctx(mapTiktok([{ uniqueId: "lu", text: "meu vídeo" }], {})[0]).snippet_kind, "post");
  assertEquals(ctx(mapTiktok([{ uniqueId: "lu", signature: "bio" }], {})[0]).snippet_kind, "bio");
  // Contato antigo, sem o campo: deduz pela fonte e pelo texto que nós fabricávamos.
  assertEquals(snippetKindOf({ source: "instagram_followers", snippet: "Perfil que o Instagram relaciona a @x" }), "sintetico");
  assertEquals(snippetKindOf({ source: "instagram", snippet: "Perfil que o Instagram relaciona a @x" }), "sintetico");
  assertEquals(snippetKindOf({ source: "facebook_groups", snippet: "Procuro pintor" }), "post");
  assertEquals(snippetKindOf({ source: "instagram_comments", snippet: "quero" }), "comentario");
  assertEquals(snippetKindOf({ source: "apollo", snippet: "CEO · Acme" }), "bio");
  assertEquals(snippetKindOf({ source: "x", snippet: "", snippet_kind: "post" }), "post");
  assertEquals(snippetKindOf(null), "sintetico");
  assertEquals(ctx(finalizeDiscovery({ name: "Z" }, "crustdata", NOW)).snippet_kind, "sintetico");
});

Deno.test("seguidores desconhecidos ficam até o enriquecimento e são cortados no fim", () => {
  const people = [{ name: "post", custom_fields: {} }, { name: "pequeno", custom_fields: { followers: 50 } }];
  const cfg = { social: { min_followers: 100 } };
  assertEquals(applyAudienceFilters(people, cfg, true).map((p) => p.name), ["post"]);
  assertEquals(applyAudienceFilters(people, cfg).length, 0);
  assertEquals(meetsFollowers({ name: "x", custom_fields: { followers: 150 } }, cfg), true);
  assertEquals(meetsFollowers({ name: "x", custom_fields: { followers: 20 } }, cfg), false);
  assertEquals(meetsFollowers({ name: "x" }, cfg), true);
});
