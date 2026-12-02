import { assertEquals } from "jsr:@std/assert@1";
import { mxStatus, phoneVariants } from "./index.ts";

Deno.test("variações do número: com e sem o 9º dígito", () => {
  assertEquals(phoneVariants("(48) 99999-0001"), ["5548999990001", "554899990001"]);
  assertEquals(phoneVariants("4899990001"), ["5548999990001", "554899990001"]);
  assertEquals(phoneVariants("123"), []);
});

Deno.test("MX: resposta com registro é domínio válido; NXDOMAIN é inválido; vazio é sem MX", async () => {
  const fake = (body: unknown) => (() => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))) as unknown as typeof fetch;
  assertEquals(await mxStatus("exemplo.com", fake({ Status: 0, Answer: [{ data: "10 mx.exemplo.com" }] })), "valido_dominio");
  assertEquals(await mxStatus("nao-existe.tld", fake({ Status: 3 })), "invalido");
  assertEquals(await mxStatus("sem-mx.com", fake({ Status: 0 })), "sem_mx");
});
