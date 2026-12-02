import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { APOLLO_PLAN_WARNING, apolloEmail, apolloEmailNote, isLockedApolloEmail, testApollo } from "./apollo.ts";

// fetch falso: auth/health sempre ok; a busca de 1 resultado responde o que o teste pedir.
function withFetch(searchStatus: number, searchBody: unknown, fn: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/auth/health")) return Promise.resolve(new Response(JSON.stringify({ is_logged_in: true }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify(searchBody), { status: searchStatus }));
  }) as typeof fetch;
  return fn().finally(() => { globalThis.fetch = original; });
}

Deno.test("Apollo em plano grátis: chave válida, busca bloqueada → aviso e plan_ok=false", () =>
  withFetch(403, { error_code: "API_INACCESSIBLE" }, async () => {
    const r = await testApollo("chave");
    assertEquals(r.ok, true);
    assertEquals(r.message, APOLLO_PLAN_WARNING);
    assertEquals(r.account?.plan_ok, false);
  }));

Deno.test("Apollo em plano pago: a sonda de 1 resultado passa → plan_ok=true", () =>
  withFetch(200, { people: [] }, async () => {
    const r = await testApollo("chave");
    assertEquals(r.ok, true);
    assertEquals(r.account?.plan_ok, true);
  }));

import { apolloOrgPhone, apolloPhoneNote, apolloRevealCount, bestApolloPhone, parseApolloPhoneWebhook } from "./apollo.ts";

Deno.test("bestApolloPhone prefere celular válido, depois qualquer válido, e descarta o que não é telefone", () => {
  assertEquals(bestApolloPhone([
    { sanitized_number: "+557133334444", type_cd: "work_hq", status_cd: "valid_number" },
    { sanitized_number: "+5571988887777", type_cd: "mobile", status_cd: "valid_number" },
  ]), "5571988887777");
  assertEquals(bestApolloPhone([
    { sanitized_number: "+5571988887777", type_cd: "mobile", status_cd: "invalid_number" },
    { raw_number: "(71) 3333-4444", type_cd: "other", status_cd: "valid_number" },
  ]), "557133334444");
  assertEquals(bestApolloPhone([{ sanitized_number: "123" }]), null);
  assertEquals(bestApolloPhone(null), null);
});

Deno.test("parseApolloPhoneWebhook lê people[].id e phone_numbers e o crédito consumido", () => {
  const r = parseApolloPhoneWebhook({
    status: "success", credits_consumed: 8,
    people: [
      { id: "a1", status: "success", phone_numbers: [{ sanitized_number: "+5571988887777", type_cd: "mobile", status_cd: "valid_number" }] },
      { id: "a2", status: "no_phone_found", phone_numbers: [] },
      { status: "success" },
    ],
  });
  assertEquals(r.credits, 8);
  assertEquals(r.people, [
    { id: "a1", status: "success", phone: "5571988887777", numbers: ["5571988887777"] },
    { id: "a2", status: "no_phone_found", phone: null, numbers: [] },
  ]);
  assertEquals(parseApolloPhoneWebhook("lixo"), { people: [], credits: null });
});

Deno.test("apolloRevealCount segue 'buscar telefone' e 'Enriquecer X%'", () => {
  assertEquals(apolloRevealCount({}, 25), 25);
  assertEquals(apolloRevealCount({ enrichment: { phone_share: 0.3 } }, 25), 8);
  assertEquals(apolloRevealCount({ enrichment: { phone_waterfall: false } }, 25), 0);
  assertEquals(apolloRevealCount(null, 0), 0);
});

Deno.test("apolloOrgPhone e apolloPhoneNote", () => {
  assertEquals(apolloOrgPhone({ primary_phone: { number: "(73) 3221-1000" } }), "557332211000");
  assertEquals(apolloOrgPhone({ phone: "" }), "");
  assertEquals(apolloPhoneNote({ phoneRequested: 0 }), null);
  assertEquals(apolloPhoneNote({ phoneRequested: 3, phoneError: "Apollo: 422" }), "O Apollo recusou o pedido de celular: Apollo: 422");
});

Deno.test("apolloEmail: endereço bloqueado (email_not_unlocked) não vira e-mail do contato", () => {
  assertEquals(isLockedApolloEmail("email_not_unlocked@domain.com"), true);
  assertEquals(apolloEmail({ email: "email_not_unlocked@domain.com" }), { email: "", email_type: null });
  assertEquals(apolloEmail({ email: "ana@hotel.com.br" }), { email: "ana@hotel.com.br", email_type: "work" });
});

Deno.test("apolloEmailNote: conta os e-mails, avisa o bloqueio por crédito e a recusa do pedido", () => {
  const people = [{ name: "A" }, { name: "B" }, { name: "C" }] as never[];
  assertEquals(apolloEmailNote({ people: [], emailsFound: 0, emailsLocked: 0 }), null);
  assertEquals(apolloEmailNote({ people, emailsFound: 2, emailsLocked: 0 }), "E-mail: 2 de 3 pessoas vieram com e-mail do Apollo (1 crédito por e-mail).");
  assertStringIncludes(apolloEmailNote({ people, emailsFound: 0, emailsLocked: 3 })!, "3 vieram bloqueados: o plano do Apollo está sem crédito de e-mail.");
  assertStringIncludes(apolloEmailNote({ people, emailsFound: 0, emailsLocked: 0, emailError: "Sem créditos no provedor. Recarregue o plano e teste de novo." })!, "O Apollo recusou o pedido de e-mail: Sem créditos");
});
