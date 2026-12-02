import { assertEquals } from "jsr:@std/assert@1";
import { nonPersonJid } from "./evolution_http.ts";

Deno.test("grupo, status, lista de transmissão e canal não são lead; pessoa e @lid seguem", () => {
  assertEquals(nonPersonJid("120363000000000000@g.us"), "group");
  assertEquals(nonPersonJid("status@broadcast"), "status");
  assertEquals(nonPersonJid("1699999999@broadcast"), "broadcast");
  assertEquals(nonPersonJid("120363111111111111@newsletter"), "newsletter");
  assertEquals(nonPersonJid("5548999990001@s.whatsapp.net"), null);
  assertEquals(nonPersonJid("123456789012345@lid"), null);
  assertEquals(nonPersonJid(""), null);
});
