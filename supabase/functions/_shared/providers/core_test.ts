import { assertEquals } from "jsr:@std/assert@1";
import { describeHttpError, normalizePhone, phoneFromText, splitName } from "./core.ts";

Deno.test("normalizePhone adiciona DDI 55 em celular com DDD", () => {
  assertEquals(normalizePhone("(48) 99123-4567"), "5548991234567");
});

Deno.test("normalizePhone mantém número que já vem com +55", () => {
  assertEquals(normalizePhone("+55 11 3456-7890"), "551134567890");
});

Deno.test("normalizePhone recusa número curto ou com dígitos repetidos", () => {
  assertEquals(normalizePhone("1234"), null);
  assertEquals(normalizePhone("(11) 99999-9999"), null);
});

Deno.test("phoneFromText acha o link wa.me da bio", () => {
  assertEquals(phoneFromText("Aulas de beach tennis 🎾 agende: wa.me/5548991234567"), "5548991234567");
});

Deno.test("phoneFromText acha número escrito na bio", () => {
  assertEquals(phoneFromText(undefined, "Contato: (21) 98765-4321 · Rio"), "5521987654321");
});

Deno.test("phoneFromText não confunde CNPJ ou id numérico com telefone", () => {
  assertEquals(phoneFromText("CNPJ 12345678000190"), null);
  assertEquals(phoneFromText("https://site.com/p/1234567890123"), null);
});

Deno.test("phoneFromText devolve null quando não há telefone", () => {
  assertEquals(phoneFromText("Fotógrafa em Floripa", null), null);
});

Deno.test("splitName separa primeiro nome e sobrenome", () => {
  assertEquals(splitName("Ana Maria Souza"), { first: "Ana", last: "Maria Souza" });
});

Deno.test("describeHttpError mostra o motivo do provedor em texto, nunca [object Object]", () => {
  const erro422 = { detail: [{ loc: ["body", "filters", "linkedin_category"], msg: "value is not a valid category" }] };
  assertEquals(describeHttpError("Crustdata", 422, erro422), "Crustdata respondeu HTTP 422: value is not a valid category (filters.linkedin_category)");
  assertEquals(describeHttpError("X", 422, { message: { code: 1, text: "ruim" } }), 'X respondeu HTTP 422: {"code":1,"text":"ruim"}');
  assertEquals(describeHttpError("X", 500, { error: { message: "caiu" } }), "X respondeu HTTP 500: caiu");
  assertEquals(describeHttpError("X", 500, null), "X respondeu HTTP 500");
});
