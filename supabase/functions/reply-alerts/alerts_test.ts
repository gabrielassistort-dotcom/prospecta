import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { alertMinutes, buildAlertEmail, inboxLink, needsReplyAlert, snippet, waitingText } from "./alerts.ts";

const NOW = new Date("2026-10-21T15:00:00Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

Deno.test("avisa quem respondeu, está sem retorno e passou do prazo", () => {
  assertEquals(needsReplyAlert({ id: "a", status: "respondeu", last_inbound_at: minAgo(20), last_outbound_at: minAgo(60) }, NOW, 15), true);
  assertEquals(needsReplyAlert({ id: "a", status: "respondeu", last_inbound_at: minAgo(20), last_outbound_at: null }, NOW, 15), true);
});

Deno.test("não avisa: dentro do prazo, já respondido, opt-out ou já avisado desta resposta", () => {
  assertEquals(needsReplyAlert({ id: "a", last_inbound_at: minAgo(10) }, NOW, 15), false);
  assertEquals(needsReplyAlert({ id: "a", last_inbound_at: minAgo(30), last_outbound_at: minAgo(5) }, NOW, 15), false);
  assertEquals(needsReplyAlert({ id: "a", status: "optout", last_inbound_at: minAgo(30) }, NOW, 15), false);
  assertEquals(needsReplyAlert({ id: "a", last_inbound_at: minAgo(30), reply_notified_at: minAgo(10) }, NOW, 15), false);
  // Avisado de uma resposta antiga e o lead escreveu de novo: avisa outra vez.
  assertEquals(needsReplyAlert({ id: "a", last_inbound_at: minAgo(30), reply_notified_at: minAgo(120) }, NOW, 15), true);
  assertEquals(needsReplyAlert({ id: "a", last_inbound_at: null }, NOW, 15), false);
});

Deno.test("prazo: padrão 15 min; valor inválido volta ao padrão", () => {
  assertEquals(alertMinutes("30"), 30);
  assertEquals(alertMinutes(""), 15);
  assertEquals(alertMinutes("abc"), 15);
  assertEquals(alertMinutes("0"), 15);
});

Deno.test("link da caixa de entrada só com app_url válido", () => {
  assertEquals(inboxLink("https://app.exemplo.com/", "c1"), "https://app.exemplo.com/mensagens/inbox?contato=c1");
  assertEquals(inboxLink("", "c1"), null);
});

Deno.test("e-mail do alerta traz nome, trecho curto e link", () => {
  const lead = { id: "c1", name: "Ana", company: "Acme", snippet: snippet("Oi, quero saber o preço  do plano"), waitingMinutes: 42 };
  const one = buildAlertEmail([lead], "https://app.exemplo.com");
  assertEquals(one.subject, "Ana (Acme) respondeu e está sem retorno");
  assertStringIncludes(one.text, "\"Oi, quero saber o preço do plano\"");
  assertStringIncludes(one.text, "https://app.exemplo.com/mensagens/inbox?contato=c1");
  assertStringIncludes(one.text, "há 42 min");
  const two = buildAlertEmail([lead, { ...lead, id: "c2", name: "Sem nome", company: "" }], "");
  assertEquals(two.subject, "2 leads responderam e estão sem retorno");
  assertStringIncludes(two.text, "Lead sem nome");
  assertStringIncludes(two.text, "Mensagens › Caixa de entrada");
});

Deno.test("trecho corta mensagem longa e descreve mídia sem texto", () => {
  assertEquals(snippet("a".repeat(200)).length, 140);
  assertStringIncludes(snippet(""), "sem texto");
  assertEquals(waitingText(130), "há 2 h");
  assertEquals(waitingText(3000), "há 2 dia(s)");
});
