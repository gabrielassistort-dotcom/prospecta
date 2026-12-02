import { assertEquals } from "jsr:@std/assert@1";
import { buildResendPayload, contactEmail, formatFrom, isValidEmail } from "./payload.ts";

Deno.test("buildResendPayload escapa HTML e troca quebra de linha por <br>", () => {
  const p = buildResendPayload({
    fromEmail: "vendas@empresa.com.br",
    fromName: "Ana",
    to: "joao@cliente.com",
    subject: "Uma ideia\npara vocês",
    text: "Oi João,\n<b>tudo bem?</b>",
  });
  assertEquals(p.from, "Ana <vendas@empresa.com.br>");
  assertEquals(p.to, ["joao@cliente.com"]);
  assertEquals(p.subject, "Uma ideia para vocês");
  assertEquals(p.text, "Oi João,\n<b>tudo bem?</b>");
  assertEquals(p.html.includes("Oi João,<br>&lt;b&gt;tudo bem?&lt;/b&gt;"), true);
  assertEquals("reply_to" in p, false);
});

Deno.test("buildResendPayload usa assunto padrão e reply_to válido", () => {
  const p = buildResendPayload({ fromEmail: "a@b.com", to: "c@d.com", text: "x", subject: "  ", replyTo: "r@b.com" });
  assertEquals(p.subject, "Olá");
  assertEquals(p.from, "a@b.com");
  assertEquals(p.reply_to, "r@b.com");
});

Deno.test("formatFrom tira aspas e quebra de linha do nome", () => {
  assertEquals(formatFrom("a@b.com", 'Equipe "X"\r\nBcc: y'), "Equipe XBcc: y <a@b.com>");
});

Deno.test("contactEmail lê custom_fields.email e cai em emails[]", () => {
  assertEquals(contactEmail({ email: " Joao@Cliente.com " }), "joao@cliente.com");
  assertEquals(contactEmail({ email: "", emails: ["sem-arroba", "b@c.com"] }), "b@c.com");
  assertEquals(contactEmail(null), null);
  assertEquals(isValidEmail("a@b"), false);
});
