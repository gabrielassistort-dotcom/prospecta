import { assertEquals } from "jsr:@std/assert@1";
import { inferIndustriesFromQuery } from "../_shared/lead_search_run.ts";

Deno.test("inferIndustriesFromQuery: sigla curta só como palavra inteira", () => {
  // "estética" contém "ti", mas não é tecnologia; "pet" em "competição" também não.
  const est = inferIndustriesFromQuery("clínica de estética");
  assertEquals(est.includes("information technology"), false);
  assertEquals(est.includes("beauty"), true);
  assertEquals(inferIndustriesFromQuery("empresa de ti em Floripa").includes("information technology"), true);
  assertEquals(inferIndustriesFromQuery("competição de surf").includes("veterinary"), false);
  assertEquals(inferIndustriesFromQuery("pet shop").includes("veterinary"), true);
});
