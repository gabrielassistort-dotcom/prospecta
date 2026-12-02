import { assertEquals } from "jsr:@std/assert@1";
import {
  buildResendPayload,
  buildUnsubscribeHeaders,
  cachedVerdict,
  EMAIL_SKIP_LABEL,
  inferAudience,
  isReplySubject,
  mustVerify,
  newMessageId,
  parseAddress,
  personalEmailBlocked,
  previouslyValid,
  requireVerificationFrom,
  threadHeaders,
  unsubscribeUrl,
} from "./email.ts";

const URL_FAKE = "https://abc.supabase.co/functions/v1/unsubscribe?t=11111111-2222-3333-4444-555555555555";

Deno.test("unsubscribeUrl monta a rota pública com o token", () => {
  assertEquals(unsubscribeUrl("https://abc.supabase.co/", "11111111-2222-3333-4444-555555555555"), URL_FAKE);
});

Deno.test("List-Unsubscribe tem mailto e URL, e o One-Click do RFC 8058", () => {
  const h = buildUnsubscribeHeaders(URL_FAKE, "vendas@empresa.com.br");
  assertEquals(h["List-Unsubscribe"], `<mailto:vendas@empresa.com.br?subject=unsubscribe>, <${URL_FAKE}>`);
  assertEquals(h["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

Deno.test("List-Unsubscribe sem mailto válido fica só com a URL", () => {
  assertEquals(buildUnsubscribeHeaders(URL_FAKE, "não-é-email")["List-Unsubscribe"], `<${URL_FAKE}>`);
});

Deno.test("payload com link de saída leva cabeçalhos e rodapé no texto e no HTML", () => {
  const p = buildResendPayload({ fromEmail: "vendas@empresa.com.br", to: "joao@cliente.com", text: "Oi João", unsubscribeUrl: URL_FAKE });
  assertEquals(p.headers?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assertEquals(p.headers?.["List-Unsubscribe"].includes("mailto:vendas@empresa.com.br"), true);
  assertEquals(p.text.startsWith("Oi João\n\n--\n"), true);
  assertEquals(p.text.endsWith(URL_FAKE), true);
  assertEquals(p.html.includes(`href="${URL_FAKE}"`), true);
});

Deno.test("payload sem token não inventa link nem cabeçalho", () => {
  const p = buildResendPayload({ fromEmail: "a@b.com", to: "c@d.com", text: "x" });
  assertEquals("headers" in p, false);
  assertEquals(p.text, "x");
});

Deno.test("e-mail pessoal só é barrado no B2B", () => {
  assertEquals(personalEmailBlocked({ email_type: "personal" }, "b2b"), true);
  assertEquals(personalEmailBlocked({ email_type: "personal" }, "b2c"), false);
  assertEquals(personalEmailBlocked({}, "b2b"), false);
  assertEquals(personalEmailBlocked({ email_type: "work" }, "b2b"), false);
});

Deno.test("público inferido: contato com empresa é B2B", () => {
  const base = { id: "c", status: "novo", is_blacklisted: false, custom_fields: {} };
  assertEquals(inferAudience({ ...base, company_id: "x" }), "b2b");
  assertEquals(inferAudience(base), null);
  assertEquals(inferAudience(base, "b2c"), "b2c");
});

Deno.test("cache da verificação vale só para o mesmo endereço e dentro do prazo", () => {
  const now = new Date("2026-10-21T12:00:00Z");
  const cf = { email_check: { verdict: "valid", at: "2026-10-01T12:00:00Z", email: "a@b.com" } };
  assertEquals(cachedVerdict(cf, "A@B.com", now), "valid");
  assertEquals(cachedVerdict(cf, "outro@b.com", now), null);
  assertEquals(cachedVerdict(cf, "a@b.com", new Date("2027-03-01T00:00:00Z")), null);
  assertEquals(cachedVerdict({}, "a@b.com", now), null);
});

Deno.test("parseAddress lê 'Nome <email>' e e-mail cru", () => {
  assertEquals(parseAddress("Ana Souza <Ana@Cliente.com>"), "ana@cliente.com");
  assertEquals(parseAddress("ana@cliente.com"), "ana@cliente.com");
  assertEquals(parseAddress("sem email"), null);
});

Deno.test("exigência de verificação: padrão ligado; só 'off' desliga; contato que já respondeu não é frio", () => {
  assertEquals(requireVerificationFrom(undefined), true);
  assertEquals(requireVerificationFrom(""), true);
  assertEquals(requireVerificationFrom("on"), true);
  assertEquals(requireVerificationFrom("OFF"), false);
  assertEquals(mustVerify({ requireVerification: true }, { first_reply_at: null }), true);
  assertEquals(mustVerify({}, {}), true);
  assertEquals(mustVerify({ requireVerification: true }, { first_reply_at: "2026-10-20T10:00:00Z" }), false);
  assertEquals(mustVerify({ requireVerification: false }, { first_reply_at: null }), false);
  assertEquals(EMAIL_SKIP_LABEL.sem_verificacao.includes("ZeroBounce"), true);
});

Deno.test("veredito válido gravado antes passa; de outro endereço ou inválido não", () => {
  const cf = { email_check: { verdict: "valid", at: "2025-01-01T00:00:00Z", email: "Ana@Acme.com" } };
  assertEquals(previouslyValid(cf, "ana@acme.com"), true);
  assertEquals(previouslyValid(cf, "outra@acme.com"), false);
  assertEquals(previouslyValid({ email_check: { verdict: "invalid", at: "2026-10-01T00:00:00Z" } }, "ana@acme.com"), false);
  assertEquals(previouslyValid({}, "ana@acme.com"), false);
});

Deno.test("follow-up 'Re:' cita o Message-ID do e-mail anterior", () => {
  const id = newMessageId("vendas@Empresa.com.br", "11111111-2222-3333-4444-555555555555");
  assertEquals(id, "<11111111-2222-3333-4444-555555555555@empresa.com.br>");
  assertEquals(isReplySubject("Re: proposta"), true);
  assertEquals(isReplySubject("RES: proposta"), true);
  assertEquals(isReplySubject("Proposta"), false);
  assertEquals(threadHeaders("Re: proposta", id), { "In-Reply-To": id, References: id });
  assertEquals(threadHeaders("Proposta", id), {});
  assertEquals(threadHeaders("Re: proposta", null), {});
  assertEquals(threadHeaders("Re: proposta", "re_abc123"), {}); // id do Resend não é Message-ID
});

Deno.test("cabeçalhos extras vão no payload junto com o List-Unsubscribe", () => {
  const p = buildResendPayload({ fromEmail: "a@b.com", to: "c@d.com", text: "x", unsubscribeUrl: URL_FAKE, extraHeaders: { "Message-ID": "<1@b.com>", "In-Reply-To": "<0@b.com>" } });
  assertEquals(p.headers?.["Message-ID"], "<1@b.com>");
  assertEquals(p.headers?.["In-Reply-To"], "<0@b.com>");
  assertEquals(p.headers?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});
