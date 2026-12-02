import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { buildOpenerMessages, contactContext, parseOpeners, resolveMode, triggerKind } from "./openers.ts";

Deno.test("contactContext junta os dados úteis e ignora nome vazio", () => {
  const ctx = contactContext({
    name: "Sem nome",
    company: "Padaria Sol",
    city: "Recife",
    tags: ["padaria"],
    custom_fields: { title: "Dona", email: "x@y.com", bio: "Pães artesanais" },
  });
  assertEquals(ctx, "Empresa: Padaria Sol\nCidade: Recife\nTags: padaria\nCargo: Dona\nBio: Pães artesanais");
});

Deno.test("parseOpeners lê os argumentos da ferramenta", () => {
  const data = { choices: [{ message: { tool_calls: [{ function: { arguments: '{"openers":["Oi Ana, vi a padaria","Olá Ana, tudo bem?","E aí Ana, beleza?","quarto"]}' } }] } }] };
  assertEquals(parseOpeners(data), ["Oi Ana, vi a padaria", "Olá Ana, tudo bem?", "E aí Ana, beleza?"]);
});

Deno.test("parseOpeners aceita JSON em bloco de código e devolve vazio se não der", () => {
  const data = { choices: [{ message: { content: '```json\n{"openers":["Primeira mensagem"]}\n```' } }] };
  assertEquals(parseOpeners(data), ["Primeira mensagem"]);
  assertEquals(parseOpeners({ choices: [{ message: { content: "" } }] }), []);
});

// ── Montador de prompt: gatilho, modo B2B e B2C ──

const ana = {
  name: "Ana Souza", city: "Florianópolis", source: "facebook_groups",
  custom_fields: {
    source: "facebook_groups",
    discovery_context: {
      source: "facebook_groups", snippet: "Alguém indica clínica de estética boa no Itacorubi? Quero fazer limpeza de pele",
      url: "https://facebook.com/groups/x/posts/1", group: "Moradores do Itacorubi", found_at: "2026-10-21T12:00:00Z", intent: "procura",
    },
  },
};

const carlos = {
  name: "Carlos Lima", company: "Acme Logística", city: "Curitiba", source: "apollo",
  custom_fields: { title: "Diretor Comercial", industry: "logística", discovery_context: { source: "apollo", snippet: "Diretor Comercial · Acme Logística" } },
};

Deno.test("B2C com gatilho: cita o post, fala de pessoa e esconde empresa e setor", () => {
  const { mode, messages } = buildOpenerMessages(ana, { channel: "whatsapp", hint: "" });
  assertEquals(mode, "b2c");
  const [system, user] = messages;
  assertStringIncludes(system.content, "pessoa física (B2C)");
  assertStringIncludes(system.content, "Cite esse gatilho concreto em até 1 frase");
  assertStringIncludes(system.content, "problema do setor");
  assert(!system.content.includes("desafio comum do cargo"));
  assertStringIncludes(user.content, "GATILHO (onde e por que a pessoa apareceu): grupo de Facebook · Moradores do Itacorubi");
  assertStringIncludes(user.content, 'Trecho do post que a pessoa escreveu: "Alguém indica clínica de estética boa no Itacorubi?');
  assertStringIncludes(user.content, "Quando: 2026-10-21");
  assert(!user.content.includes("Empresa:"));
});

Deno.test("B2B com resumo da empresa: cargo, empresa, porte e resumo entram", () => {
  const company = { name: "Acme Logística", ai_summary: "Transportadora de carga fracionada no Sul.", industry: "Transporte", employees_range: "51-200" };
  const { mode, messages } = buildOpenerMessages(carlos, { channel: "email", hint: "Vendemos roteirizador", company });
  assertEquals(mode, "b2b");
  const [system, user] = messages;
  assertStringIncludes(system.content, "PÚBLICO: empresa (B2B)");
  assertStringIncludes(system.content, "E-MAIL frio");
  assertStringIncludes(system.content, "CONTEXTO DE QUEM ESTÁ ENVIANDO: Vendemos roteirizador");
  assertStringIncludes(user.content, "Empresa: Acme Logística");
  assertStringIncludes(user.content, "Cargo: Diretor Comercial");
  assertStringIncludes(user.content, "Porte: 51-200");
  assertStringIncludes(user.content, "Resumo da empresa: Transportadora de carga fracionada no Sul.");
});

Deno.test("sem contexto de descoberta: não pede gatilho e não inventa", () => {
  const { messages } = buildOpenerMessages({ name: "Bia", company: "Padaria Sol" }, { channel: "whatsapp", hint: "" });
  assertStringIncludes(messages[0].content, "Sem gatilho nos dados");
  assert(!messages[0].content.includes("Cite esse gatilho"));
  assert(!messages[1].content.includes("GATILHO"));
});

Deno.test("contato vazio ainda gera prompt válido", () => {
  const { mode, messages } = buildOpenerMessages({}, { channel: "whatsapp", hint: "" });
  assertEquals(mode, "b2c");
  assertStringIncludes(messages[1].content, "(sem dados além do contato existir)");
});

Deno.test("resolveMode: parâmetro manda, depois público gravado, depois fonte, depois empresa", () => {
  assertEquals(resolveMode(ana, "b2b"), "b2b");
  assertEquals(resolveMode({ ...carlos, custom_fields: { audience: "b2c" } }), "b2c");
  assertEquals(resolveMode({ source: "instagram_comments" }), "b2c");
  assertEquals(resolveMode({ company: "Acme", source: "google_maps" }), "b2b");
  assertEquals(resolveMode({ source: "linkedin" }), "b2c");
});

// ── Gatilho honesto: só post e comentário são citados ──

const withCtx = (discovery_context: Record<string, unknown>, source = "instagram") =>
  ({ name: "Lia", source, custom_fields: { source, discovery_context } });

Deno.test("comentário: pede para citar e marca que a pessoa escreveu", () => {
  const c = withCtx({ source: "instagram_followers", snippet: "Quanto custa o botox?", group: "@rival", snippet_kind: "comentario" }, "instagram_followers");
  const { messages: [system, user] } = buildOpenerMessages(c, { channel: "whatsapp", hint: "" });
  assertStringIncludes(system.content, "Cite esse gatilho concreto");
  assertStringIncludes(system.content, "um comentário");
  assertStringIncludes(user.content, 'Trecho do comentário que a pessoa escreveu: "Quanto custa o botox?"');
  assert(!user.content.includes("@rival"));
});

Deno.test("bio: usa como contexto e proíbe dizer que a pessoa escreveu", () => {
  const c = withCtx({ source: "instagram", snippet: "Mãe, corredora, Floripa", snippet_kind: "bio" });
  const { messages: [system, user] } = buildOpenerMessages(c, { channel: "whatsapp", hint: "" });
  assert(!system.content.includes("Cite esse gatilho"));
  assertStringIncludes(system.content, 'NUNCA diga "você escreveu"');
  assertStringIncludes(user.content, 'Perfil (contexto, não é post nem mensagem): "Mãe, corredora, Floripa"');
  assert(!user.content.includes("GATILHO"));
  assert(!user.content.includes("Trecho"));
});

Deno.test("sintético: nunca cita, proíbe 'vi que você segue' e não manda o texto fabricado", () => {
  const c = withCtx({ source: "instagram_followers", snippet: "Perfil que o Instagram relaciona a @rival", group: "@rival" }, "instagram_followers");
  assertEquals(triggerKind(c), "sintetico");
  const { messages: [system, user] } = buildOpenerMessages(c, { channel: "whatsapp", hint: "" });
  assert(!system.content.includes("Cite esse gatilho"));
  assertStringIncludes(system.content, 'NUNCA diga "vi que você segue @..."');
  assert(!user.content.includes("relaciona"));
  assert(!user.content.includes("@rival"));
  assert(!user.content.includes("GATILHO"));
});

Deno.test("contato antigo de grupo de Facebook sem snippet_kind continua citável", () => {
  assertEquals(triggerKind(ana), "post");
  assertEquals(triggerKind(carlos), "bio");
  assertEquals(triggerKind({ name: "x" }), null);
});
