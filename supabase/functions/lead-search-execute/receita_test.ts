import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { attachCompanyStatus, attachSituacao, cnpjOfLead, cnpjsToLookup, RECEITA_LOOKUP_LIMIT } from "../_shared/receita.ts";

// CNPJs com dígito verificador válido.
const A = "11222333000181";
const B = "11444777000161";

Deno.test("cnpjOfLead lê custom_fields.cnpj (com máscara) e descarta número inválido", () => {
  assertEquals(cnpjOfLead({ custom_fields: { cnpj: "11.222.333/0001-81" } }), A);
  assertEquals(cnpjOfLead({ cnpj: B }), B);
  assertEquals(cnpjOfLead({ custom_fields: { cnpj: "11222333000100" } }), null);
  assertEquals(cnpjOfLead({}), null);
});

Deno.test("consulta só B2B com CNPJ fora do cache, sem repetir nem quem já tem situação", () => {
  const leads = [
    { custom_fields: { cnpj: A } },
    { custom_fields: { cnpj: A } }, // repetido
    { custom_fields: { cnpj: B }, situacao_cadastral: "ATIVA" }, // já sabe
    { custom_fields: { cnpj: B, audience: "b2c" } }, // pessoa física
    { custom_fields: {} },
  ];
  assertEquals(cnpjsToLookup(leads, new Set()), [A]);
  assertEquals(cnpjsToLookup(leads, new Set([A])), []);
  assertEquals(cnpjsToLookup([{ custom_fields: { cnpj: A } }], new Set(), "b2c"), []);
  assertEquals(cnpjsToLookup([{ custom_fields: { cnpj: A } }, { custom_fields: { cnpj: B } }], new Set(), "b2b", 1), [A]);
});

Deno.test("teto de consultas por busca", () => {
  // Gera CNPJs válidos distintos a partir da raiz.
  const valid: string[] = [];
  const dv = (base: string) => {
    const calc = (s: string, w: number[]) => { const r = w.reduce((a, x, i) => a + x * Number(s[i]), 0) % 11; return r < 2 ? 0 : 11 - r; };
    const d1 = calc(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = calc(base + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return `${base}${d1}${d2}`;
  };
  for (let i = 10; valid.length < 30; i++) valid.push(dv(`${String(i).padStart(8, "0")}0001`));
  assertEquals(cnpjsToLookup(valid.map((cnpj) => ({ cnpj })), new Set()).length, RECEITA_LOOKUP_LIMIT);
});

Deno.test("situação liga pelo CNPJ antes do domínio", () => {
  const out = attachSituacao(
    [{ custom_fields: { cnpj: A }, website: "https://www.x.com.br" }, { website: "x.com.br/contato" }, { website: "" }],
    new Map([[A, "BAIXADA"]]),
    new Map([["x.com.br", "ATIVA"]]),
  );
  assertEquals(out.map((c) => c.situacao_cadastral), ["BAIXADA", "ATIVA", undefined]);
});

Deno.test("BrasilAPI preenche o que o cache não tem e grava via upsert_company; 429 para as consultas", async () => {
  const rpcs: Array<{ name: string; args: { p: { receita: { situacao?: string } } } }> = [];
  const db = {
    from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }),
    rpc: async (name: string, args: Record<string, unknown>) => { rpcs.push({ name, args: args as { p: { receita: { situacao?: string } } } }); return { data: "co1", error: null }; },
  } as unknown as SupabaseClient;
  const calls: string[] = [];
  const fetcher = async (cnpj: string) => {
    calls.push(cnpj);
    if (cnpj === B) return { ok: false as const, reason: "rate_limited" as const };
    return { ok: true as const, company: { cnpj, name: "X", legal_name: "X LTDA", city: "Floripa", state: "SC", industry: "Contabilidade", cnae: "6920601", employees_range: "micro (ME)", phone: "", email: "", status: "BAIXADA", qsa: [] } };
  };
  const { leads, stats } = await attachCompanyStatus(db, [{ company: "X", custom_fields: { cnpj: A } }, { custom_fields: { cnpj: B } }], "b2b", fetcher);
  assertEquals(calls.sort(), [A, B].sort());
  assertEquals(leads[0].situacao_cadastral, "BAIXADA");
  assertEquals(stats.rate_limited, true);
  assertEquals(rpcs.length, 1);
  assertEquals(rpcs[0].name, "upsert_company");
  assertEquals(rpcs[0].args.p.receita.situacao, "BAIXADA");
});
