// Partes puras do cliente da Zernio: mensagens de erro, status a partir da saúde, URL do cadastro, volta do
// cadastro, endereço de volta permitido e a linha de whatsapp_instances. As chamadas HTTP vão com fetch simulado.
import { assert, assertEquals, assertMatch, assertStringIncludes } from "jsr:@std/assert@1";
import {
  connectQuery, connectUrl, findConversation, instanceRowFromAccount, instanceStatusFromHealth, numberInfoSaysDead,
  parseConnectReturn, redirectAllowed, sendTemplate, verifyKey, zernioErrorMessage, zernioFetch,
} from "./zernio.ts";

const KEY = "sk_" + "a".repeat(64);

const fakeFetch = (status: number, body: unknown, seen: Array<{ url: string; init?: RequestInit }> = []) =>
  (url: string, init?: RequestInit) => { seen.push({ url, init }); return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })); };

Deno.test("zernioFetch manda Bearer e devolve o JSON mesmo em erro", async () => {
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  const r = await zernioFetch(KEY, "/auth/verify", {}, fakeFetch(401, { error: "x", code: "invalid_credentials" }, seen));
  assertEquals(r.ok, false);
  assertEquals(r.status, 401);
  assertEquals((r.body as { code: string }).code, "invalid_credentials");
  assertEquals(seen[0].url, "https://zernio.com/api/v1/auth/verify");
  assertEquals((seen[0].init?.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
});

Deno.test("zernioFetch sem rede vira status 0", async () => {
  const r = await zernioFetch(KEY, "/x", {}, () => Promise.reject(new TypeError("fetch failed")));
  assertEquals(r, { ok: false, status: 0, body: null });
});

Deno.test("mensagens de erro em português pelos códigos da Zernio", () => {
  assertStringIncludes(zernioErrorMessage(401, { code: "invalid_credentials" }), "não aceitou a chave");
  assertStringIncludes(zernioErrorMessage(402, { code: "payment_required" }), "sem cartão ou saldo");
  assertStringIncludes(zernioErrorMessage(409, { code: "ONE_WHATSAPP_PER_PROFILE" }), "um número");
  assertStringIncludes(zernioErrorMessage(400, { code: "TEMPLATE_REQUIRED" }), "24 h");
  assertStringIncludes(zernioErrorMessage(429, {}), "Limite de chamadas");
  assertStringIncludes(zernioErrorMessage(0, null), "Não deu para falar com a Zernio");
  assertStringIncludes(zernioErrorMessage(502, { type: "platform_error", platformError: { message: "(#131047) Re-engagement message" } }), "Re-engagement");
  assertEquals(zernioErrorMessage(418, { error: "chá" }), "A Zernio recusou (HTTP 418: chá).");
});

Deno.test("verifyKey recusa chave fora do formato antes de chamar a Zernio", async () => {
  let called = false;
  const r = await verifyKey("abc", () => { called = true; return Promise.resolve(new Response("{}")); });
  assertEquals(r.ok, false);
  assertEquals(called, false);
});

Deno.test("verifyKey aceita valid:true e recusa valid:false", async () => {
  const ok = await verifyKey(KEY, fakeFetch(200, { valid: true, userId: "u1", name: "Viver de IA" }));
  assert(ok.ok && ok.info.name === "Viver de IA");
  const bad = await verifyKey(KEY, fakeFetch(200, { valid: false }));
  assertEquals(bad.ok, false);
});

Deno.test("status da instância pela saúde da conta", () => {
  assertEquals(instanceStatusFromHealth({ status: "healthy", platformConnection: { status: "connected" } }), "connected");
  assertEquals(instanceStatusFromHealth({ status: "healthy", platformConnection: { status: "disconnected" } }), "disconnected");
  assertEquals(instanceStatusFromHealth({ status: "error" }), "disconnected");
  assertEquals(instanceStatusFromHealth({ status: "warning", needsReconnection: true }), "disconnected");
  assertEquals(instanceStatusFromHealth({ status: "warning", platformConnection: { status: "unknown" } }), "connected");
  assertEquals(instanceStatusFromHealth(null), "disconnected");
});

Deno.test("number-info com erro 100/33 da Meta = canal morto", () => {
  assert(numberInfoSaysDead(400, { platformError: { code: 100, error_subcode: 33 } }));
  assert(!numberInfoSaysDead(400, { platformError: { code: 100, error_subcode: 10 } }));
  assert(!numberInfoSaysDead(500, { platformError: { code: 100, error_subcode: 33 } }));
});

Deno.test("URL do cadastro: hosted, Cloud API, pt-BR, marca e reconexão", async () => {
  const q = new URLSearchParams(connectQuery({ profileId: "p1", redirectUrl: "https://app.exemplo.com.br/instances", reconnectAccountId: "acc1" }));
  assertEquals(q.get("profileId"), "p1");
  assertEquals(q.get("redirect_url"), "https://app.exemplo.com.br/instances");
  assertEquals(q.get("onboarding"), "api");
  assertEquals(q.get("signup"), "hosted");
  assertEquals(q.get("language"), "pt-BR");
  assertEquals(q.get("brandName"), "Prospecta AI");
  assertEquals(q.get("reconnectAccountId"), "acc1");

  const seen: Array<{ url: string }> = [];
  const r = await connectUrl(KEY, { profileId: "p1", redirectUrl: "https://app.exemplo.com.br/instances" }, fakeFetch(200, { authUrl: "https://zernio.com/connect/whatsapp/embedded-signup?connect_token=t", state: "s" }, seen));
  assert(r.ok && r.authUrl.startsWith("https://zernio.com/"));
  assertMatch(seen[0].url, /^https:\/\/zernio\.com\/api\/v1\/connect\/whatsapp\?profileId=p1&/);
  const bad = await connectUrl(KEY, { profileId: "p1", redirectUrl: "https://x" }, fakeFetch(200, { authUrl: "javascript:alert(1)" }));
  assertEquals(bad.ok, false);
});

Deno.test("volta do cadastro: sucesso, erro conhecido, erro desconhecido e nada", () => {
  const ok = parseConnectReturn(new URLSearchParams("connected=whatsapp&profileId=65f1c0a2b3d4e5f60718293a&accountId=65f1c0a2b3d4e5f60718293b&username=%2B5548999990001"));
  assertEquals(ok, { ok: true, accountId: "65f1c0a2b3d4e5f60718293b", profileId: "65f1c0a2b3d4e5f60718293a", username: "+5548999990001" });
  const cancel = parseConnectReturn(new URLSearchParams("error=connection_cancelled&platform=whatsapp"));
  assert(cancel && !cancel.ok && cancel.code === "connection_cancelled" && cancel.message.includes("cancelado"));
  const unknown = parseConnectReturn(new URLSearchParams("error=weird_thing&platform=whatsapp&error_message=Boom"));
  assert(unknown && !unknown.ok && unknown.message.includes("weird_thing") && unknown.message.includes("Boom"));
  const noId = parseConnectReturn(new URLSearchParams("connected=whatsapp&accountId=nope"));
  assert(noId && !noId.ok && noId.code === "missing_account");
  assertEquals(parseConnectReturn(new URLSearchParams("tab=x")), null);
  // Erro de outra plataforma não é nosso.
  assertEquals(parseConnectReturn(new URLSearchParams("error=x&platform=instagram")), null);
});

Deno.test("endereço de volta só do próprio app", () => {
  const allowed = ["https://prospecta.exemplo.com.br", "http://localhost:8080/"];
  assert(redirectAllowed("https://prospecta.exemplo.com.br/instances", allowed));
  assert(redirectAllowed("http://localhost:8080/instances", allowed));
  assert(!redirectAllowed("https://outro.com/instances", allowed));
  assert(!redirectAllowed("http://prospecta.exemplo.com.br/instances", allowed)); // http fora do localhost
  assert(!redirectAllowed("javascript:alert(1)", allowed));
  assert(!redirectAllowed("/instances", allowed));
  assert(!redirectAllowed("https://prospecta.exemplo.com.br/instances", ["", "nada"]));
});

Deno.test("envio de modelo abre a conversa com os campos da Zernio", async () => {
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  const r = await sendTemplate(KEY, "acc1", "5548999990001", { name: "boas_vindas", language: "pt_BR", params: ["Ana", "Loja"] }, "idem-1", fakeFetch(201, { success: true, data: { messageId: "wamid.1", conversationId: "c1" } }, seen));
  assert(r.ok && r.data.messageId === "wamid.1" && r.data.conversationId === "c1");
  assertEquals(seen[0].url, "https://zernio.com/api/v1/inbox/conversations");
  assertEquals(JSON.parse(String(seen[0].init?.body)), { accountId: "acc1", participantId: "5548999990001", templateName: "boas_vindas", templateLanguage: "pt_BR", templateParams: ["Ana", "Loja"] });
  assertEquals((seen[0].init?.headers as Record<string, string>)["Idempotency-Key"], "idem-1");

  const bad = await sendTemplate(KEY, "acc1", "55", { name: "x", language: "pt_BR", params: [] }, undefined, fakeFetch(400, { code: "TEMPLATE_REQUIRED", error: "..." }));
  assert(!bad.ok && bad.code === "TEMPLATE_REQUIRED" && bad.status === 400);
});

Deno.test("findConversation casa o telefone (com e sem o 9º dígito) e ignora outra conta", async () => {
  const data = [
    { conversation: { id: "c-outra", accountId: "acc2", participantId: "5548999990001" } },
    { conversation: { id: "c-certa", accountId: "acc1", participantId: "554899990001" } },
  ];
  const r = await findConversation(KEY, "acc1", "5548999990001", fakeFetch(200, { data }));
  assert(r.ok && r.conversation?.id === "c-certa");
  const none = await findConversation(KEY, "acc1", "5548999990002", fakeFetch(200, { data }));
  assert(none.ok && none.conversation === null);
});

Deno.test("linha da instância a partir da conta e do number-info", () => {
  const row = instanceRowFromAccount({
    account: { _id: "65f1c0a2b3d4e5f60718293b", platform: "whatsapp", username: "+55 48 99999-0001", displayName: "Loja", profileId: "65f1c0a2b3d4e5f60718293a", metadata: { phoneNumberId: "123", wabaId: "456" } },
    info: { phone: { display_phone_number: "+55 48 99999-0001", verified_name: "Viver de IA", quality_rating: "GREEN", messaging_limit_tier: "TIER_1K" }, waba: { name: "VIA" } },
    profileId: null,
    status: "connected",
    now: "2026-12-01T12:00:00Z",
  });
  assertEquals(row.name, "Viver de IA (oficial)");
  assertEquals(row.instance_name, "zernio-65f1c0a2b3d4e5f60718293b");
  assertEquals(row.instance_id_external, "65f1c0a2b3d4e5f60718293b");
  assertEquals(row.phone_number, "+5548999990001");
  assertEquals(row.provider_type, "zernio");
  assertEquals(row.metadata.zernio_profile_id, "65f1c0a2b3d4e5f60718293a");
  assertEquals(row.metadata.quality_rating, "GREEN");
  assertEquals(row.metadata.waba_name, "VIA");
  assertEquals(row.metadata.phone_number_id, "123");
});
