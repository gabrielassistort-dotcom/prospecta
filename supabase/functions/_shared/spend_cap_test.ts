import { assertEquals } from "jsr:@std/assert@1";
import {
  clampPerPage, DAILY_MAX_USD, FIRECRAWL_MAX_RESULTS, MAX_PEOPLE_PER_SEARCH, peopleWithinBudget, remainingBudget, RUN_MAX_USD,
  spentLast24h, spentUsd, TETO_DIARIO_MSG,
} from "./spend_cap.ts";
import { MAX_PEOPLE_PER_SEARCH as FROM_REGISTRY } from "./providers/registry.ts";
import { executeSearch } from "./lead_search_run.ts";
import { FakeDb } from "./testing/fake_supabase.ts";

const fake = () => new FakeDb({ clock: () => new Date() });
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

Deno.test("volume: o servidor corta o que vier da tela ou da IA", () => {
  assertEquals(clampPerPage(100_000), MAX_PEOPLE_PER_SEARCH);
  assertEquals(clampPerPage("80"), 80);
  assertEquals(clampPerPage(-5), 25);
  assertEquals(clampPerPage("muito"), 25);
  assertEquals(clampPerPage(undefined, 10), 10);
  assertEquals(clampPerPage(12.9), 12);
  // Uma constante só: o registro reexporta a mesma.
  assertEquals(FROM_REGISTRY, MAX_PEOPLE_PER_SEARCH);
  assertEquals(FIRECRAWL_MAX_RESULTS < MAX_PEOPLE_PER_SEARCH, true);
});

Deno.test("orçamento: pessoas que cabem por fonte e o que sobra da execução e do dia", () => {
  // PDL a US$ 0,28 por registro: 500 pessoas custariam US$ 140; com US$ 25, cabem 89.
  assertEquals(peopleWithinBudget("pdl_search", RUN_MAX_USD), 89);
  assertEquals(peopleWithinBudget("pdl_search", 0), 0);
  // Fonte barata continua no teto de volume; fonte sem preço por pessoa também.
  assertEquals(peopleWithinBudget("twitter", RUN_MAX_USD), MAX_PEOPLE_PER_SEARCH);
  assertEquals(peopleWithinBudget("tavily", 0.01), MAX_PEOPLE_PER_SEARCH);
  assertEquals(remainingBudget(0, 0), RUN_MAX_USD);
  assertEquals(remainingBudget(10, 0), RUN_MAX_USD - 10);
  assertEquals(remainingBudget(0, DAILY_MAX_USD - 5), 5);
  assertEquals(remainingBudget(30, 0), 0);
});

Deno.test("gasto: soma só provedores de leads, na janela, e passa das 1.000 linhas", async () => {
  const db = fake();
  const rows = Array.from({ length: 1500 }, (_, i) => ({ id: `u${i}`, provider: "pdl", search_id: "s1", est_usd: 0.01, created_at: ago(1) }));
  db.seed("provider_usage", [
    ...rows,
    { id: "velho", provider: "pdl", search_id: "s1", est_usd: 50, created_at: ago(30) },
    { id: "envio", provider: "meta_whatsapp", search_id: null, est_usd: 50, created_at: ago(1) },
    { id: "outra", provider: "apify", search_id: "s2", est_usd: 2, created_at: ago(1) },
  ]);
  assertEquals(Math.round(await spentLast24h(db.client) * 100) / 100, 17);
  assertEquals(Math.round(await spentUsd(db.client, ago(2), "s1") * 100) / 100, 15);
});

Deno.test("busca paga com o teto do dia batido: falha antes de chamar o provedor, com o motivo no relatório", async () => {
  const db = fake();
  db.seed("lead_searches", [{ id: "s1", source: "pdl_search", status: "pending", config: { volume: { per_page: 500 } } }]);
  db.seed("provider_usage", [{ id: "u1", provider: "crustdata", search_id: null, est_usd: DAILY_MAX_USD, created_at: ago(2) }]);
  const r = await executeSearch(db.client, "s1", { supabaseUrl: "http://x", serviceKey: "k" });
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertEquals(r.status, 429);
    assertEquals(r.error, TETO_DIARIO_MSG);
  }
  assertEquals(db.get("lead_searches", "s1")?.status, "failed");
  assertEquals(db.get("lead_searches", "s1")?.source_reports, [{ source: "pdl_search", found: 0, error: TETO_DIARIO_MSG }]);
});
