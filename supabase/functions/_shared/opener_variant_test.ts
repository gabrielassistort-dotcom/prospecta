import { assertEquals } from "jsr:@std/assert@1";
import { normalizeOpenerVariant, openerLabel, templateVariant } from "./opener_variant.ts";

Deno.test("normalizeOpenerVariant aceita rótulo curto e recusa lixo", () => {
  assertEquals(normalizeOpenerVariant("a"), "A");
  assertEquals(normalizeOpenerVariant(" C "), "C");
  assertEquals(normalizeOpenerVariant("tpl:0.2"), "tpl:0.2");
  assertEquals(normalizeOpenerVariant("curiosidade"), "curiosidade");
  assertEquals(normalizeOpenerVariant(""), null);
  assertEquals(normalizeOpenerVariant("com espaço"), null);
  assertEquals(normalizeOpenerVariant("<script>"), null);
  assertEquals(normalizeOpenerVariant("x".repeat(41)), null);
  assertEquals(normalizeOpenerVariant(2), null);
  assertEquals(normalizeOpenerVariant(null), null);
});

Deno.test("openerLabel e templateVariant", () => {
  assertEquals([0, 1, 2, 3].map(openerLabel), ["A", "B", "C", null]);
  assertEquals(templateVariant([1, 0, 2]), "tpl:1.0.2");
  assertEquals(templateVariant([]), null);
  assertEquals(templateVariant(undefined), null);
});
