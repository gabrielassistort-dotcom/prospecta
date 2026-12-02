import { assertEquals } from "jsr:@std/assert@1";
import {
  DEFAULT_DAILY_CAP, parseDailyCap, pickQueue, resolveWarmup, searchInFlight, waitForLock, warmable,
  type SearchRow, type WarmFolder, type WarmList, type WarmTemplate,
} from "./nina_auto.ts";
import type { ContactRow } from "./nina.ts";

const list = (over: Partial<WarmList> = {}): WarmList => ({ id: "l1", name: "Hotéis SP", folder_id: null, nina_auto: false, nina_template_id: null, ...over });
const folders = new Map<string, WarmFolder>([
  ["f1", { id: "f1", nina_auto: true, nina_template_id: "t1" }],
  ["f2", { id: "f2", nina_auto: false, nina_template_id: null }],
]);
const templates = new Map<string, WarmTemplate>([
  ["t1", { id: "t1", origin_text: "seu hotel no Booking" }],
  ["t2", { id: "t2", origin_text: "  sua pousada  " }],
  ["t3", { id: "t3", origin_text: "" }],
]);

Deno.test("aquecimento: a lista herda da pasta e o modelo da lista vence o da pasta", () => {
  assertEquals(resolveWarmup(list(), folders, templates), { auto: false, originText: null });
  assertEquals(resolveWarmup(list({ folder_id: "f1" }), folders, templates), { auto: true, originText: "seu hotel no Booking" });
  assertEquals(resolveWarmup(list({ folder_id: "f1", nina_template_id: "t2" }), folders, templates), { auto: true, originText: "sua pousada" });
  assertEquals(resolveWarmup(list({ folder_id: "f2", nina_auto: true }), folders, templates), { auto: true, originText: null });
  // Modelo sem texto de origem ou apagado: vale o texto padrão da Nina.
  assertEquals(resolveWarmup(list({ nina_auto: true, nina_template_id: "t3" }), folders, templates).originText, null);
  assertEquals(resolveWarmup(list({ nina_auto: true, nina_template_id: "sumiu" }), folders, templates).originText, null);
});

Deno.test("teto diário: inteiro de 1 a 1.000, o resto vira o padrão", () => {
  assertEquals(parseDailyCap("80"), 80);
  assertEquals(parseDailyCap(" 12.9 "), 12);
  assertEquals(parseDailyCap(null), DEFAULT_DAILY_CAP);
  assertEquals(parseDailyCap("abc"), DEFAULT_DAILY_CAP);
  assertEquals(parseDailyCap("0"), DEFAULT_DAILY_CAP);
  assertEquals(parseDailyCap("99999"), 1000);
});

Deno.test("quem o aquecimento manda: com telefone, sem saída e ainda não enviado", () => {
  const c = (over: Partial<ContactRow> = {}): ContactRow => ({
    id: "c1", name: "Ana", phone: "5548999990001", company: "", city: "", status: "novo", audience: "b2b",
    is_blacklisted: false, whatsapp_valid: null, list_id: "l1", custom_fields: {}, ...over,
  });
  assertEquals(warmable(c()), true);
  assertEquals(warmable(c({ whatsapp_valid: true })), true);
  assertEquals(warmable(c({ whatsapp_valid: false })), false);
  assertEquals(warmable(c({ phone: "" })), false);
  assertEquals(warmable(c({ status: "optout" })), false);
  assertEquals(warmable(c({ is_blacklisted: true })), false);
  assertEquals(warmable(c({ custom_fields: { nina: { status: "enviado", delivered_at: "2026-11-18T10:00:00Z" } } })), false);
});

Deno.test("envio que falhou volta sozinho depois do intervalo, até o limite de tentativas", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const c = (nina: Record<string, unknown>): ContactRow => ({
    id: "c1", name: "Ana", phone: "5548999990001", company: "", city: "", status: "novo", audience: "b2b",
    is_blacklisted: false, whatsapp_valid: null, list_id: "l1", custom_fields: { nina },
  });
  // Erro de 10 minutos atrás ainda espera; de 31 minutos atrás já volta.
  assertEquals(warmable(c({ error: "500", failed_at: "2026-11-18T11:50:00Z", attempts: 1 }), now), false);
  assertEquals(warmable(c({ error: "500", failed_at: "2026-11-18T11:29:00Z", attempts: 1 }), now), true);
  // Entrou na Nina sem modelo: não foi entregue, então volta.
  assertEquals(warmable(c({ status: "sem_primeiro_contato", error: "Escolha o template", failed_at: "2026-11-18T10:00:00Z", attempts: 2 }), now), true);
  // Marca antiga (sem contador nem horário) também volta.
  assertEquals(warmable(c({ error: "500" }), now), true);
  // Passou do limite: só pelo botão da lista.
  assertEquals(warmable(c({ error: "500", failed_at: "2026-11-18T08:00:00Z", attempts: 3 }), now), false);
});

const person = (id: string, over: Partial<ContactRow> = {}): ContactRow => ({
  id, name: id, phone: "5548999990001", company: "", city: "", status: "novo", audience: "b2b",
  is_blacklisted: false, whatsapp_valid: null, list_id: "l1", custom_fields: {}, ...over,
});
const pages = (rows: ContactRow[]) => (offset: number, size: number) => Promise.resolve(rows.slice(offset, offset + size));
const never = () => Promise.resolve(false);

Deno.test("ponto 1: busca que ainda busca ou enriquece segura os contatos dela; parada há tempo demais, solta", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const s = (over: Partial<SearchRow>): SearchRow => ({ id: "s1", status: "completed", enrich_heartbeat: null, started_at: "2026-11-18T11:55:00Z", created_at: "2026-11-18T11:55:00Z", ...over });
  assertEquals(searchInFlight(s({}), now), false);
  assertEquals(searchInFlight(s({ status: "running" }), now), true);
  assertEquals(searchInFlight(s({ status: "enriching", enrich_heartbeat: "2026-11-18T11:59:00Z" }), now), true);
  // Busca terminou e o enriquecimento foi pedido, mas ainda não começou: já segura.
  assertEquals(searchInFlight(s({ status: "completed", enrich_heartbeat: "2026-11-18T11:59:30Z" }), now), true);
  // Enriquecimento sem sinal de vida há 40 minutos (travou ou falhou): não segura mais.
  assertEquals(searchInFlight(s({ status: "enriching", enrich_heartbeat: "2026-11-18T11:20:00Z" }), now), false);
  assertEquals(searchInFlight(s({ status: "failed", enrich_heartbeat: "2026-11-18T11:20:00Z" }), now), false);
});

Deno.test("ponto 1: contato de busca em andamento fica de fora e é contado como esperando", async () => {
  const rows = [
    person("a", { custom_fields: { source_search_id: "s-rodando" } }),
    person("b", { custom_fields: { source_search_id: "s-pronta" } }),
    person("c"),
  ];
  const r = await pickQueue(pages(rows), { remaining: 10, now: new Date(), busySearches: new Set(["s-rodando"]), suppressed: never });
  assertEquals(r.queue.map((c) => c.id), ["b", "c"]);
  assertEquals(r.held, 1);
});

Deno.test("ponto 3: quem não pode receber no começo da fila não segura quem vem depois", async () => {
  // 30 contatos travados na frente (WhatsApp reprovado, 3 erros, suprimidos) e 5 bons no fim, em páginas de 10.
  const blocked = [
    ...Array.from({ length: 10 }, (_, i) => person(`w${i}`, { whatsapp_valid: false })),
    ...Array.from({ length: 10 }, (_, i) => person(`e${i}`, { custom_fields: { nina: { error: "500", failed_at: "2026-11-18T08:00:00Z", attempts: 3 } } })),
    ...Array.from({ length: 10 }, (_, i) => person(`s${i}`, { phone: "5548900000000" })),
  ];
  const good = Array.from({ length: 5 }, (_, i) => person(`ok${i}`));
  let reads = 0;
  const fetch = (o: number, n: number) => { reads++; return pages([...blocked, ...good])(o, n); };
  const r = await pickQueue(fetch, {
    remaining: 3, now: new Date("2026-11-18T12:00:00Z"), busySearches: new Set(), pageSize: 10,
    suppressed: (c) => Promise.resolve(c.phone === "5548900000000"),
  });
  // Suprimido não gasta vaga do teto: as 3 vagas vão para os 3 primeiros que podem receber.
  assertEquals(r.queue.map((c) => c.id), ["ok0", "ok1", "ok2"]);
  assertEquals(reads, 4);
});

Deno.test("ponto 3: a leitura para quando a sobra do teto enche ou a fila acaba", async () => {
  const rows = Array.from({ length: 25 }, (_, i) => person(`c${i}`));
  let reads = 0;
  const fetch = (o: number, n: number) => { reads++; return pages(rows)(o, n); };
  const full = await pickQueue(fetch, { remaining: 4, now: new Date(), busySearches: new Set(), suppressed: never, pageSize: 10 });
  assertEquals([full.queue.length, reads], [4, 1]);
  reads = 0;
  const all = await pickQueue(fetch, { remaining: 100, now: new Date(), busySearches: new Set(), suppressed: never, pageSize: 10 });
  assertEquals([all.queue.length, reads], [25, 3]);
});

Deno.test("ponto 2: só uma rodada por vez; a segunda espera a trava e desiste depois do prazo", async () => {
  const sleeps: number[] = [];
  const sleep = (ms: number) => { sleeps.push(ms); return Promise.resolve(); };
  // Livre na hora.
  assertEquals(await waitForLock(() => Promise.resolve("t1"), 20_000, 2_000, sleep), "t1");
  // Ocupada duas vezes, livre na terceira.
  let n = 0;
  assertEquals(await waitForLock(() => Promise.resolve(++n < 3 ? null : "t2"), 20_000, 2_000, sleep), "t2");
  assertEquals(sleeps, [2_000, 2_000]);
  // Ocupada o tempo todo: desiste sem enviar.
  sleeps.length = 0;
  assertEquals(await waitForLock(() => Promise.resolve(null), 6_000, 2_000, sleep), null);
  assertEquals(sleeps, [2_000, 2_000, 2_000]);
});
