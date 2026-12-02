import { assertEquals } from "jsr:@std/assert@1";
import { applyAudienceFilters, meetsContactRequirements } from "./filters.ts";

const people = [
  { name: "Ana Souza", title: "Nutricionista", phone: "5548991234567", email: "ana@x.com", instagram: "https://instagram.com/ana", _source: "instagram", custom_fields: { followers: 5000, gender: "female" } },
  { name: "Bruno Lima", title: "Nutricionista esportivo", phone: "", bio: "Atendo só online", _source: "twitter", custom_fields: { followers: 80, gender: "male" } },
  { name: "Carla Dias", title: "Estudante de nutrição", phone: "5511987654321", linkedin_url: "https://linkedin.com/in/carla", _source: "pdl_search", custom_fields: { email: "carla@y.com" } },
];

Deno.test("sem filtro configurado, ninguém sai", () => {
  assertEquals(applyAudienceFilters(people, {}).length, 3);
});

Deno.test("palavra excluída olha nome, título, empresa, cidade e bio", () => {
  const names = (cfg: Parameters<typeof applyAudienceFilters>[1]) => applyAudienceFilters(people, cfg).map((p) => p.name);
  assertEquals(names({ persona: { exclude_keywords: ["Estudante"] } }), ["Ana Souza", "Bruno Lima"]);
  assertEquals(names({ persona: { exclude_keywords: ["online"] } }), ["Ana Souza", "Carla Dias"]);
});

Deno.test("exigir telefone e e-mail aceita e-mail em custom_fields", () => {
  const r = applyAudienceFilters(people, { contact_requirements: { require_phone: true, require_email: true } });
  assertEquals(r.map((p) => p.name), ["Ana Souza", "Carla Dias"]);
});

Deno.test("redes sociais e mínimo de seguidores", () => {
  assertEquals(applyAudienceFilters(people, { social: { require_instagram: true } }).map((p) => p.name), ["Ana Souza"]);
  assertEquals(applyAudienceFilters(people, { social: { require_linkedin: true } }).map((p) => p.name), ["Carla Dias"]);
  assertEquals(applyAudienceFilters(people, { social: { min_followers: 100 } }).map((p) => p.name), ["Ana Souza"]);
});

Deno.test("gênero em português casa com o da fonte e quem não informa fica", () => {
  const r = applyAudienceFilters(people, { demographics: { gender: "Feminino" } });
  assertEquals(r.map((p) => p.name), ["Ana Souza", "Carla Dias"]);
});

Deno.test("não muda a lista de entrada", () => {
  const input = [...people];
  const out = applyAudienceFilters(input, { contact_requirements: { require_phone: true } });
  assertEquals(input.length, 3);
  assertEquals(out === input, false);
});

Deno.test("telefone exigido fica para depois do enriquecimento quando ele vai rodar", () => {
  const people = [{ name: "Ana", _source: "apollo" }, { name: "Bia", phone: "5511999999999", _source: "apollo" }];
  const config = { contact_requirements: { require_phone: true } };
  assertEquals(applyAudienceFilters(people, config, true).length, 2);
  assertEquals(applyAudienceFilters(people, config).map((p) => p.name), ["Bia"]);
  assertEquals(meetsContactRequirements({ name: "Ana", phone_found: "5511988887777" } as unknown as Parameters<typeof meetsContactRequirements>[0], config), true);
});

// ── matchesKeywords: radical e sem acento ──
import { applyIcpFilters, matchesKeywords, stem } from "./filters.ts";

Deno.test("matchesKeywords casa por radical: alugar/aluguel/alugo, comprar/compra/compro", () => {
  assertEquals(matchesKeywords("Procuro ALUGUEL no centro", ["alugar"]), true);
  assertEquals(matchesKeywords("alugo kitnet", ["alugar"]), true);
  assertEquals(matchesKeywords("Quero comprar um carro", ["compra"]), true);
  assertEquals(matchesKeywords("compro ouro", ["comprar"]), true);
  assertEquals(matchesKeywords("Vendo bicicleta", ["alugar", "comprar"]), false);
});

Deno.test("matchesKeywords ignora acento e caixa e exige todas as palavras do termo", () => {
  assertEquals(matchesKeywords("Clínica de ESTÉTICA no bairro", ["estetica"]), true);
  assertEquals(matchesKeywords("aulas de beach tennis", ["Beach Tennis"]), true);
  assertEquals(matchesKeywords("aulas de tennis", ["beach tennis"]), false);
  assertEquals(matchesKeywords("qualquer coisa", []), true);
  assertEquals(matchesKeywords("", ["pintor"]), false);
  // Radical curto (menos de 4 letras) não casa por prefixo.
  assertEquals(matchesKeywords("carro novo", ["car"]), false);
  assertEquals(stem("alugar"), "alug");
  assertEquals(stem("Aluguéis"), "alugu");
});

// ── applyIcpFilters ──
const icp = { company: { employee_ranges: ["11-50", "51-200"], industries: ["estética"] } };

Deno.test("applyIcpFilters corta porte e setor fora do ICP e mantém quem não tem o dado, marcado", () => {
  const leads: Parameters<typeof applyIcpFilters>[0] = [
    { name: "Grande", employees_count: 900, industry: "Clínica de estética" },
    { name: "Certa", employees_count: "30", industry: "Estética avançada" },
    { name: "Faixa", custom_fields: { employees_range: "51-200" }, industry: "estetica" },
    { name: "Outro setor", employees_count: 20, industry: "Oficina mecânica" },
    { name: "Sem dados" },
    { name: "Pessoa com bio", bio: "mãe e corredora" },
  ];
  const { kept, removed } = applyIcpFilters(leads, icp);
  assertEquals(kept.map((l) => l.name), ["Certa", "Faixa", "Sem dados", "Pessoa com bio"]);
  assertEquals(removed, 2);
  assertEquals(kept[2].custom_fields?.icp_unknown, ["porte", "setor", "situacao"]);
  // Bio de pessoa (sem empresa) não serve de setor: fica como desconhecido, não é cortada.
  assertEquals(kept[3].custom_fields?.icp_unknown, ["porte", "setor", "situacao"]);
  assertEquals(leads[4], { name: "Sem dados" });
});

Deno.test("applyIcpFilters descarta situação cadastral BAIXADA, INAPTA, SUSPENSA e NULA", () => {
  const leads = [
    { name: "Ativa", situacao_cadastral: "ATIVA" },
    { name: "Baixada", situacao_cadastral: "BAIXADA" },
    { name: "Inapta", custom_fields: { receita: { situacao: "inapta" } } },
    { name: "Suspensa", custom_fields: { situacao_cadastral: "SUSPENSA" } },
    { name: "Nula", situacao_cadastral: "NULA" },
    { name: "Sem situação" },
  ];
  const { kept, removed } = applyIcpFilters(leads, {});
  assertEquals(kept.map((l) => l.name), ["Ativa", "Sem situação"]);
  assertEquals(removed, 4);
  assertEquals(kept[1].custom_fields, undefined);
});

Deno.test("applyIcpFilters: categoria do Google Maps e bio de perfil de empresa contam como setor", () => {
  const leads = [
    { name: "Maps", title: "Clínica de estética", _source: "google_maps" },
    { name: "IG empresa", bio: "Estética facial e corporal", custom_fields: { is_business: true } },
    { name: "IG empresa errada", bio: "Pizzaria delivery", custom_fields: { is_business: true } },
  ];
  const { kept } = applyIcpFilters(leads, { company: { industries: ["estética"] } });
  assertEquals(kept.map((l) => l.name), ["Maps", "IG empresa"]);
});

Deno.test("telefone exigido: celular pedido ao Apollo e ainda a caminho conta como telefone", () => {
  const cfg = { contact_requirements: { require_phone: true } };
  assertEquals(meetsContactRequirements({ custom_fields: { apollo_phone: { status: "pendente" } } }, cfg), true);
  assertEquals(meetsContactRequirements({ custom_fields: { apollo_phone: { status: "sem_numero" } } }, cfg), false);
});
