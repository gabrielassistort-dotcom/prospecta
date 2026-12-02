import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import {
  countVariables, fetchTemplates, renderTemplateBody, metaErrorMessage, metaSendErrorMessage, sendMetaMessage, templateParams, templatePayload, testMetaConnection,
  textPayload, toTemplateRow, validateMetaConfig,
} from "./meta_whatsapp.ts";

const cfg = { phoneNumberId: "123456789012345", wabaId: "987654321098765", token: "EAAG" + "x".repeat(40) };

// fetch falso: responde por trecho da URL.
function fakeFetch(routes: Record<string, { status: number; body: unknown }>) {
  const calls: string[] = [];
  const fn = (url: string) => {
    calls.push(url);
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    const r = hit ? hit[1] : { status: 404, body: { error: { code: 100 } } };
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
  };
  return { fn, calls };
}

Deno.test("validação: IDs só com números e token completo", () => {
  assertEquals(validateMetaConfig(cfg), null);
  assertMatch(validateMetaConfig({ ...cfg, phoneNumberId: "abc" })!, /Phone Number ID/);
  assertMatch(validateMetaConfig({ ...cfg, wabaId: "" })!, /WABA/);
  assertMatch(validateMetaConfig({ ...cfg, token: "curto" })!, /token/);
});

Deno.test("conectado: número da conta, com nome verificado e qualidade", async () => {
  const { fn, calls } = fakeFetch({
    [`${cfg.phoneNumberId}?fields=`]: { status: 200, body: { display_phone_number: "+55 48 99999-0001", verified_name: "Acme", quality_rating: "GREEN" } },
    [`${cfg.wabaId}/phone_numbers`]: { status: 200, body: { data: [{ id: cfg.phoneNumberId }] } },
  });
  const r = await testMetaConnection(cfg, fn);
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.account.quality_rating, "GREEN");
    assertMatch(r.message, /\+55 48 99999-0001 \(Acme\)/);
  }
  assertEquals(calls.every((u) => u.startsWith("https://graph.facebook.com/v21.0/")), true);
});

Deno.test("número de outra conta: recusa", async () => {
  const { fn } = fakeFetch({
    [`${cfg.phoneNumberId}?fields=`]: { status: 200, body: { display_phone_number: "+55 1" } },
    [`${cfg.wabaId}/phone_numbers`]: { status: 200, body: { data: [{ id: "111111111" }] } },
  });
  const r = await testMetaConnection(cfg, fn);
  assertEquals(r.ok, false);
  assertMatch(r.message, /não pertence/);
});

Deno.test("token inválido: mensagem do token, sem chamar a segunda URL", async () => {
  const { fn, calls } = fakeFetch({ [`${cfg.phoneNumberId}?fields=`]: { status: 401, body: { error: { code: 190 } } } });
  const r = await testMetaConnection(cfg, fn);
  assertMatch(r.message, /Token inválido/);
  assertEquals(calls.length, 1);
});

Deno.test("erros da Graph em português", () => {
  assertMatch(metaErrorMessage(403, { error: { code: 200 } }), /permiss/);
  assertMatch(metaErrorMessage(400, { error: { code: 100 } }), /não encontrou/);
  assertMatch(metaErrorMessage(500, { error: { message: "boom" } }), /HTTP 500: boom/);
});


Deno.test("variáveis: maior {{n}} do corpo", () => {
  assertEquals(countVariables("Oi {{1}}, vi a {{2}}. {{1}}?"), 2);
  assertEquals(countVariables("Sem variável"), 0);
  assertEquals(countVariables(null), 0);
});

Deno.test("modelo da Graph vira linha: corpo, variáveis e motivo de recusa", () => {
  const row = toTemplateRow({
    id: "111", name: "abertura_b2b", language: "pt_BR", category: "MARKETING", status: "APPROVED", rejected_reason: "NONE",
    components: [{ type: "HEADER", format: "TEXT", text: "Olá" }, { type: "BODY", text: "Oi {{1}}, tudo bem na {{2}}?" }],
  })!;
  assertEquals(row.body_text, "Oi {{1}}, tudo bem na {{2}}?");
  assertEquals(row.variable_count, 2);
  assertEquals(row.rejected_reason, null);
  assertEquals(toTemplateRow({ name: "sem_id" }), null);
  assertEquals(toTemplateRow({ id: "1\") or (1", name: "x", language: "pt_BR" }), null);
});

Deno.test("sincronização segue a paginação da Graph e ignora next de outro host", async () => {
  const pages: Record<string, unknown> = {
    first: { data: [{ id: "1", name: "a", language: "pt_BR", status: "APPROVED", components: [] }], paging: { next: "https://graph.facebook.com/v21.0/next-page" } },
    second: { data: [{ id: "2", name: "b", language: "pt_BR", status: "PENDING", components: [] }], paging: { next: "https://evil.example.com/steal" } },
  };
  const calls: string[] = [];
  const fn = (url: string) => {
    calls.push(url);
    const body = url.includes("next-page") ? pages.second : pages.first;
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };
  const r = await fetchTemplates({ wabaId: cfg.wabaId, token: cfg.token }, fn);
  assertEquals(r.ok && r.rows.map((x) => x.name), ["a", "b"]);
  assertEquals(calls.length, 2);
  assertEquals(calls.some((u) => u.includes("evil")), false);
});

Deno.test("sincronização com token sem permissão: mensagem da Graph em português", async () => {
  const fn = () => Promise.resolve(new Response(JSON.stringify({ error: { code: 200 } }), { status: 403 }));
  const r = await fetchTemplates({ wabaId: cfg.wabaId, token: cfg.token }, fn);
  assertEquals(r.ok, false);
  if (!r.ok) assertMatch(r.message, /permiss/);
});

Deno.test("parâmetros do modelo na ordem das variáveis; vazio aponta o que faltou", () => {
  assertEquals(templateParams(["nome", "empresa"], { nome: "Ana", empresa: "Acme" }), { ok: true, params: ["Ana", "Acme"] });
  assertEquals(templateParams(["nome", "empresa"], { nome: "Ana", empresa: "  " }), { ok: false, missing: "empresa" });
  assertEquals(templateParams(["gatilho"], { gatilho: "linha 1\nlinha 2\t     fim" }), { ok: true, params: ["linha 1 linha 2   fim"] });
});

Deno.test("payload de modelo e de texto no formato da Cloud API", () => {
  const t = templatePayload("5548999990001", { name: "abertura", language: "pt_BR", params: ["Ana"] }) as {
    template: { name: string; language: { code: string }; components: { parameters: { text: string }[] }[] };
  };
  assertEquals(t.template.language.code, "pt_BR");
  assertEquals(t.template.components[0].parameters[0].text, "Ana");
  assertEquals("components" in (templatePayload("1", { name: "x", language: "pt_BR", params: [] }) as { template: object }).template, false);
  assertEquals(textPayload("1", "oi"), { messaging_product: "whatsapp", to: "1", type: "text", text: { body: "oi", preview_url: false } });
});

Deno.test("envio: id da mensagem no sucesso; erro da janela de 24 h em português", async () => {
  const okFetch = () => Promise.resolve(new Response(JSON.stringify({ messages: [{ id: "wamid.X" }] }), { status: 200 }));
  assertEquals(await sendMetaMessage({ phoneNumberId: cfg.phoneNumberId, token: cfg.token }, {}, okFetch), { ok: true, messageId: "wamid.X" });
  const late = () => Promise.resolve(new Response(JSON.stringify({ error: { code: 131047 } }), { status: 400 }));
  const r = await sendMetaMessage({ phoneNumberId: cfg.phoneNumberId, token: cfg.token }, {}, late);
  assertEquals(r.ok, false);
  if (!r.ok) { assertEquals(r.code, 131047); assertMatch(r.message, /24 h/); }
  assertMatch(metaSendErrorMessage(400, { error: { code: 132001 } }), /Sincronize/);
});

Deno.test("corpo do modelo com as variáveis preenchidas para a conversa", () => {
  assertEquals(renderTemplateBody("Oi {{1}}, vi a {{2}}.", ["Ana", "Acme"]), "Oi Ana, vi a Acme.");
  assertEquals(renderTemplateBody("Oi {{1}} e {{3}}", ["Ana"]), "Oi Ana e {{3}}");
  assertEquals(renderTemplateBody(null, ["x"]), "");
});
