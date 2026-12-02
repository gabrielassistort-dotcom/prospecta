import { assertEquals } from "jsr:@std/assert@1";
import { formatEvolutionError, normalizeBrazilPhone, randomDelayMs, resolveBestPhone } from "./phone.ts";

Deno.test("normalizeBrazilPhone põe 55 e o 9 em celular antigo", () => {
  assertEquals(normalizeBrazilPhone("(48) 9912-3456"), "5548999123456");
  assertEquals(normalizeBrazilPhone("48 99912-3456"), "5548999123456");
});

Deno.test("normalizeBrazilPhone mantém fixo e corrige 55 repetido", () => {
  assertEquals(normalizeBrazilPhone("(11) 3456-7890"), "551134567890");
  assertEquals(normalizeBrazilPhone("555548999123456"), "5548999123456");
  assertEquals(normalizeBrazilPhone("123"), null);
});

Deno.test("resolveBestPhone prefere celular ao fixo do campo phone", () => {
  const r = resolveBestPhone({
    phone: "(11) 3456-7890",
    custom_fields: { all_phones: ["(11) 3456-7890", "11 98765-4321"] },
  });
  assertEquals(r.phone, "5511987654321");
  assertEquals(r.source, "custom_fields.all_phones");
  assertEquals(r.candidates, ["551134567890", "5511987654321"]);
});

Deno.test("resolveBestPhone usa o whatsapp do custom_fields primeiro", () => {
  const r = resolveBestPhone({ phone: "11987654321", custom_fields: { whatsapp: "+55 21 99876-5432" } });
  assertEquals(r.phone, "5521998765432");
  assertEquals(r.source, "custom_fields.whatsapp");
});

Deno.test("resolveBestPhone acha número na descrição e cai no fixo se não houver celular", () => {
  assertEquals(resolveBestPhone({ phone: "", custom_fields: { description: "Ligue (31) 99123-4567" } }).phone, "5531991234567");
  assertEquals(resolveBestPhone({ phone: "1134567890" }).phone, "551134567890");
  assertEquals(resolveBestPhone({ phone: "" }).phone, null);
});

Deno.test("formatEvolutionError explica número sem WhatsApp", () => {
  const data = { response: { message: [{ exists: false, number: "5511987654321" }] } };
  assertEquals(formatEvolutionError(data, "5511987654321"), "Este número não tem WhatsApp: 5511987654321");
  assertEquals(formatEvolutionError(null, "5511987654321", 500), "Não foi possível enviar para 5511987654321 (HTTP 500)");
});

Deno.test("randomDelayMs fica entre 3 e 8 segundos", () => {
  assertEquals(randomDelayMs(() => 0), 3000);
  assertEquals(randomDelayMs(() => 0.9999), 7999);
});
