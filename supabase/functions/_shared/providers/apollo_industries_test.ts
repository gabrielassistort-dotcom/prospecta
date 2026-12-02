import { assertEquals } from "jsr:@std/assert@1";
import { APOLLO_INDUSTRY_TAGS, apolloIndustryIds } from "./apollo_industries.ts";

Deno.test("setor em português ou inglês vira o id do Apollo; desconhecido fica de fora", () => {
  assertEquals(apolloIndustryIds(["Advocacia"]), [APOLLO_INDUSTRY_TAGS["law practice"]]);
  assertEquals(apolloIndustryIds(["real estate", "imobiliária"]), [APOLLO_INDUSTRY_TAGS["real estate"]]);
  assertEquals(apolloIndustryIds(["Clínica de estética", "SaaS"]).length, 2);
  assertEquals(apolloIndustryIds(["contabilidade", "", null]), []);
});
