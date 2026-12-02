import { assertEquals } from "jsr:@std/assert@1";
import { sameToken } from "./webhook_token.ts";

Deno.test("token do webhook compara inteiro e recusa vazio", () => {
  assertEquals(sameToken("abc123", "abc123"), true);
  assertEquals(sameToken("abc123", "abc124"), false);
  assertEquals(sameToken("abc123", "abc12"), false);
  assertEquals(sameToken("", ""), false);
});
