import { assertEquals } from "jsr:@std/assert@1";
import { contactTemplateVars, mergeTemplateVars, triggerSnippet } from "./variables.ts";

Deno.test("contactTemplateVars lê cargo, gatilho e resumo da empresa", () => {
  const vars = contactTemplateVars({
    name: "Ana", company: "Clínica Sorriso", city: "Floripa",
    custom_fields: { title: "Diretora", discovery_context: { snippet: "procurando fornecedor de software", url: "x", source: "facebook_groups" } },
  }, "Rede de 3 clínicas odontológicas");
  assertEquals(vars, {
    cargo: "Diretora", gatilho: "procurando fornecedor de software", resumo_empresa: "Rede de 3 clínicas odontológicas",
    nome: "Ana", empresa: "Clínica Sorriso", cidade: "Floripa",
  });
});

Deno.test("sem contato as três variáveis novas existem e ficam vazias", () => {
  assertEquals(mergeTemplateVars({ nome: "Bia" }, contactTemplateVars(null)), { cargo: "", gatilho: "", resumo_empresa: "", nome: "Bia" });
});

Deno.test("valor do destinatário vence; vazio do destinatário não apaga o do contato", () => {
  const merged = mergeTemplateVars({ nome: "Ana Paula", cargo: "" }, { cargo: "CEO", gatilho: "", resumo_empresa: "", nome: "Ana" });
  assertEquals(merged.nome, "Ana Paula");
  assertEquals(merged.cargo, "CEO");
});

Deno.test("triggerSnippet ignora formato inesperado", () => {
  assertEquals(triggerSnippet({ discovery_context: "texto solto" }), "");
  assertEquals(triggerSnippet(null), "");
});

Deno.test("campanha: 'Sem nome' vira vazio e só post/comentário vira gatilho", async () => {
  const { fillTemplate } = await import("../_shared/followup_schedule.ts");
  const vars = mergeTemplateVars({ nome: "Sem nome" }, contactTemplateVars({ name: "Sem nome", custom_fields: {
    discovery_context: { snippet: "Perfil que o Instagram relaciona a @x", snippet_kind: "sintetico" } } }));
  assertEquals(vars.gatilho, "");
  assertEquals(fillTemplate("Oi {{nome}}, tudo bem?", vars), "Oi, tudo bem?");
  assertEquals(triggerSnippet({ discovery_context: { snippet: "alguém indica?", snippet_kind: "comentario" } }), "alguém indica?");
});
