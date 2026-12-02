import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { classifyOptOut, INSTAGRAM_COMMENTS, INTENT_MODEL, intentMessages, parseIntents, parseOptOutVerdict } from "./intent.ts";
import { dropSellers, keepByIntent } from "./registry.ts";

const tool = (args: unknown) => ({ choices: [{ message: { tool_calls: [{ function: { arguments: JSON.stringify(args) } }] } }] });

Deno.test("parseIntents lê a ferramenta pelo índice e completa o que faltou com outro", () => {
  const out = parseIntents(tool({ items: [{ i: 2, intent: "oferece" }, { i: 0, intent: "procura" }] }), 3);
  assertEquals(out, ["procura", "outro", "oferece"]);
});

Deno.test("parseIntents aceita JSON em texto, lista de strings, e ignora valor inválido e índice fora", () => {
  assertEquals(parseIntents({ choices: [{ message: { content: '```json\n{"items":[{"i":0,"intent":"procura"},{"i":9,"intent":"procura"},{"i":1,"intent":"vende"}]}\n```' } }] }, 2), ["procura", "outro"]);
  assertEquals(parseIntents({ choices: [{ message: { content: '["oferece","procura"]' } }] }, 2), ["oferece", "procura"]);
});

Deno.test("parseIntents devolve null quando nada é legível", () => {
  assertEquals(parseIntents({ choices: [{ message: { content: "não sei" } }] }, 2), null);
  assertEquals(parseIntents({ choices: [{ message: { content: '{"items":[]}' } }] }, 2), null);
  assertEquals(parseIntents(null, 1), null);
});

Deno.test("intentMessages numera os posts e corta texto longo", () => {
  const [sys, user] = intentMessages(["Alguém indica\nencanador?", "x".repeat(900)], "encanador");
  assertEquals(sys.content.includes('"encanador"'), true);
  assertEquals(user.content.startsWith("[0] Alguém indica encanador?\n[1] "), true);
  assertEquals(user.content.length < 500, true);
});

function stubAi(body: unknown, status = 200) {
  const original = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as typeof fetch;
  return () => { globalThis.fetch = original; };
}

const posts = [
  { name: "Ana", _source: "facebook_groups", custom_fields: { discovery_context: { snippet: "Procuro pintor" } } },
  { name: "Pinturas Zé", _source: "facebook_groups", custom_fields: { discovery_context: { snippet: "Faço pintura, chama no zap" } } },
];

Deno.test("keepByIntent mantém só quem procura e grava a intenção no contexto", async () => {
  const restore = stubAi(tool({ items: [{ i: 0, intent: "procura" }, { i: 1, intent: "oferece" }] }));
  try {
    const out = await keepByIntent(posts, {}, "fake");
    assertEquals(out.map((p) => p.name), ["Ana"]);
    assertEquals((out[0].custom_fields?.discovery_context as { intent?: string }).intent, "procura");
    const all = await keepByIntent(posts, { facebook: { intent: "todos" } }, "fake");
    assertEquals(all.map((p) => (p.custom_fields?.discovery_context as { intent?: string }).intent), ["procura", "oferece"]);
  } finally { restore(); }
});

Deno.test("intentMessages com assunto manda post fora do assunto para outro", () => {
  const [sys] = intentMessages(["x"], "alugar");
  assertStringIncludes(sys.content, 'NÃO é sobre "alugar"');
  const [noTopic] = intentMessages(["x"], "");
  assertEquals(noTopic.content.includes("NÃO é sobre"), false);
});

Deno.test("keepByIntent modo todos com assunto tira só o que é outro", async () => {
  const three = [...posts, { name: "Off", _source: "facebook_groups", custom_fields: { discovery_context: { snippet: "Bom dia grupo" } } }];
  const restore = stubAi(tool({ items: [{ i: 0, intent: "procura" }, { i: 1, intent: "oferece" }, { i: 2, intent: "outro" }] }));
  try {
    assertEquals((await keepByIntent(three, { query: "pintor", facebook: { intent: "todos" } }, "fake")).map((p) => p.name), ["Ana", "Pinturas Zé"]);
    assertEquals((await keepByIntent(three, { facebook: { intent: "todos" } }, "fake")).length, 3);
  } finally { restore(); }
});

Deno.test("keepByIntent não corta ninguém se a IA falhar ou não houver chave", async () => {
  const restore = stubAi({ error: "x" }, 500);
  try {
    assertEquals((await keepByIntent(posts, {}, "fake")).length, 2);
    assertEquals((await keepByIntent(posts, {}, undefined)).length, 2);
  } finally { restore(); }
});

const comments = [
  { name: "Bia", _source: "instagram_followers", custom_fields: { discovery_context: { snippet: "Quanto custa? Quero agendar", snippet_kind: "comentario" } } },
  { name: "Studio Unhas", _source: "instagram_followers", custom_fields: { discovery_context: { snippet: "Faço por metade do preço, chama no direct", snippet_kind: "comentario" } } },
  { name: "Caio", _source: "instagram_followers", custom_fields: { discovery_context: { snippet: "Que lindo!", snippet_kind: "comentario" } } },
];

Deno.test("dropSellers tira só quem oferece nos comentários do Instagram e grava a intenção", async () => {
  const restore = stubAi(tool({ items: [{ i: 0, intent: "procura" }, { i: 1, intent: "oferece" }, { i: 2, intent: "outro" }] }));
  try {
    const out = await dropSellers(comments, "fake");
    assertEquals(out.map((p) => p.name), ["Bia", "Caio"]);
    assertEquals((out[1].custom_fields?.discovery_context as { intent?: string }).intent, "outro");
  } finally { restore(); }
});

Deno.test("dropSellers não corta sem chave de IA nem quando a IA falha", async () => {
  assertEquals((await dropSellers(comments, undefined)).length, 3);
  const restore = stubAi({ error: "x" }, 500);
  try { assertEquals((await dropSellers(comments, "fake")).length, 3); } finally { restore(); }
});

Deno.test("intentMessages de comentários do Instagram muda o enunciado", () => {
  const [sys] = intentMessages(["x"], "", INSTAGRAM_COMMENTS);
  assertStringIncludes(sys.content, "comentários de posts do Instagram");
});

// ── Segunda opinião do opt-out ──

Deno.test("parseOptOutVerdict lê a ferramenta e o texto; ilegível vira null", () => {
  const tool = (args: string) => ({ choices: [{ message: { tool_calls: [{ function: { arguments: args } }] } }] });
  assertEquals(parseOptOutVerdict(tool('{"optout":true}')), true);
  assertEquals(parseOptOutVerdict(tool('{"optout":false}')), false);
  assertEquals(parseOptOutVerdict({ choices: [{ message: { content: "sim" } }] }), true);
  assertEquals(parseOptOutVerdict({ choices: [{ message: { content: "talvez" } }] }), null);
  assertEquals(parseOptOutVerdict(null), null);
});

Deno.test("classifyOptOut manda a resposta e a última mensagem; erro da IA vira null", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const ok = (async (_u: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { arguments: '{"optout":true}' } }] } }] }), { status: 200 });
  }) as typeof fetch;
  assertEquals(await classifyOptOut("k", "não", "Posso te mandar a proposta?", ok), true);
  const msgs = bodies[0].messages as Array<{ content: string }>;
  assertEquals(msgs[1].content.includes("Posso te mandar a proposta?"), true);
  assertEquals(bodies[0].model, INTENT_MODEL);

  const fail = (async () => new Response("x", { status: 500 })) as typeof fetch;
  assertEquals(await classifyOptOut("k", "não", null, fail), null);
  const boom = (async () => { throw new Error("rede"); }) as typeof fetch;
  assertEquals(await classifyOptOut("k", "não", null, boom), null);
});

Deno.test("classifyOptOut desiste no tempo limite e não suprime", async () => {
  const slow = ((_u: string | URL | Request, init?: RequestInit) => new Promise<Response>((_res, rej) => {
    init?.signal?.addEventListener("abort", () => rej(new DOMException("abort", "AbortError")));
  })) as typeof fetch;
  assertEquals(await classifyOptOut("k", "não", null, slow, 20), null);
});
