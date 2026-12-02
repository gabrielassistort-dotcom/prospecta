import { assertEquals } from "jsr:@std/assert@1";
import { replaceVariables, resolveSpintax } from "./executor.ts";

Deno.test("spintax não come a variável: {Oi|Olá} {{nome}} vira 'Oi Ana' ou 'Olá Ana'", () => {
  for (let i = 0; i < 20; i++) {
    const out = replaceVariables(resolveSpintax("{Oi|Olá} {{nome}}, tudo bem?"), { nome: "Ana" });
    assertEquals(["Oi Ana, tudo bem?", "Olá Ana, tudo bem?"].includes(out), true, out);
  }
});

Deno.test("chave sem barra não é spintax", () => {
  assertEquals(resolveSpintax("preço {fixo} e {{nome}}"), "preço {fixo} e {{nome}}");
});
