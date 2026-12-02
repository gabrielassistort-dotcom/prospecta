import { assertEquals } from "jsr:@std/assert@1";
import { cnpjFromText, decisoresFromQsa, fetchCnpj, isValidCnpj, mapReceita } from "./brasilapi.ts";

Deno.test("isValidCnpj confere o dígito verificador", () => {
  assertEquals(isValidCnpj("11.222.333/0001-81"), true);
  assertEquals(isValidCnpj("11222333000182"), false);
  assertEquals(isValidCnpj("11111111111111"), false);
});

Deno.test("cnpjFromText acha o CNPJ válido no rodapé e ignora número parecido", () => {
  assertEquals(cnpjFromText("Tel 48 3333-4444 · CNPJ 11.222.333/0001-81 · Todos os direitos"), "11222333000181");
  assertEquals(cnpjFromText("pedido 11222333000182", undefined, "cnpj: 11222333000181"), "11222333000181");
  assertEquals(cnpjFromText("sem cnpj aqui"), null);
});

Deno.test("mapReceita traduz porte, CNAE, cidade e telefone", () => {
  const c = mapReceita({ cnpj: "11222333000181", razao_social: "ACME LTDA", nome_fantasia: "", municipio: "SAO JOSE", uf: "SC", cnae_fiscal: 6201501, cnae_fiscal_descricao: "Desenvolvimento de programas", porte: "EMPRESA DE PEQUENO PORTE", ddd_telefone_1: "4833334444", descricao_situacao_cadastral: "ATIVA" });
  assertEquals(c, { cnpj: "11222333000181", name: "ACME LTDA", legal_name: "ACME LTDA", city: "Sao Jose", state: "SC", industry: "Desenvolvimento de programas", cnae: "6201501", employees_range: "pequena (EPP)", phone: "554833334444", email: "", status: "ATIVA", qsa: [] });
});

Deno.test("decisoresFromQsa lê nome e qualificação, sem repetir e sem nome vazio", () => {
  const qsa = [
    { nome_socio: "MARIA  DA SILVA", qualificacao_socio: "Sócio-Administrador", cnpj_cpf_do_socio: "***123***" },
    { nome_socio: "maria da silva", qualificacao_socio: "Sócio" },
    { nome_socio: "", qualificacao_socio: "Sócio" },
    { nome_socio: "JOÃO SOUZA" },
  ];
  assertEquals(decisoresFromQsa(qsa), [{ nome: "MARIA DA SILVA", qualificacao: "Sócio-Administrador" }, { nome: "JOÃO SOUZA", qualificacao: "" }]);
  assertEquals(decisoresFromQsa(undefined), []);
  assertEquals(mapReceita({ cnpj: "11222333000181", razao_social: "ACME", qsa })?.qsa.length, 2);
});

function stub(status: number, body: unknown) {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = ((u: string) => { urls.push(String(u)); return Promise.resolve(new Response(JSON.stringify(body), { status })); }) as typeof fetch;
  return { urls, restore: () => { globalThis.fetch = original; } };
}

Deno.test("fetchCnpj trata 404 e 429 e não chama a API com CNPJ inválido", async () => {
  let s = stub(404, { message: "not found" });
  try { assertEquals(await fetchCnpj("11222333000181"), { ok: false, reason: "not_found" }); } finally { s.restore(); }
  s = stub(429, {});
  try { assertEquals(await fetchCnpj("11222333000181"), { ok: false, reason: "rate_limited" }); } finally { s.restore(); }
  s = stub(200, {});
  try {
    assertEquals(await fetchCnpj("123"), { ok: false, reason: "not_found" });
    assertEquals(s.urls.length, 0);
  } finally { s.restore(); }
  s = stub(200, { cnpj: "11222333000181", razao_social: "ACME" });
  try {
    const r = await fetchCnpj("11.222.333/0001-81");
    assertEquals(r.ok, true);
    assertEquals(s.urls[0], "https://brasilapi.com.br/api/cnpj/v1/11222333000181");
  } finally { s.restore(); }
});
