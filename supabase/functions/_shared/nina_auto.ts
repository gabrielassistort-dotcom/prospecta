// Aquecimento automático pela Nina: lista (ou pasta inteira) marcada com "aquecer sozinha" tem seus contatos
// enviados para a Nina sem ninguém clicar no botão. Roda quando a busca termina, quando o celular do Apollo chega,
// na rotina das buscas recorrentes e pelo botão "Aquecer agora". Sempre dentro do teto das últimas 24 horas
// (app_settings.nina_daily_cap; o envio manual também conta), e nunca duas vezes para o mesmo contato.
// Quem a Nina respondeu sem enviar (erro, sem modelo) volta sozinho depois de RETRY_AFTER_MS, até MAX_AUTO_ATTEMPTS;
// passou disso, fica com o erro na tela da lista e só sai pelo botão "Tentar de novo".
// Três travas (18/11/2026): contato de busca que ainda está buscando ou enriquecendo espera o fim dela; só uma
// rodada automática por vez (trava em app_settings.nina_auto_lock), para duas rodadas não lerem a mesma sobra do
// teto; e a fila é lida em páginas até completar a sobra, para quem não pode receber não segurar quem pode.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isSuppressed, loadNinaConfig, ninaDelivered, ninaFailedAttempts, ninaMark, sendToNina, str, summarize, SKIP_STATUS, type ContactRow } from "./nina.ts";

export const DEFAULT_DAILY_CAP = 50;
export const MAX_DAILY_CAP = 1000;
export const MAX_AUTO_ATTEMPTS = 3;
export const RETRY_AFTER_MS = 30 * 60 * 1000;
/** Busca sem sinal de vida há mais que isso não segura mais os contatos dela (travou ou falhou). */
export const SEARCH_STALE_MS = 30 * 60 * 1000;
export const LOCK_KEY = "nina_auto_lock";
export const LOCK_FREE = "livre";
/** Trava mais velha que isso é de uma rodada que morreu no meio: a próxima pode pegar. */
export const LOCK_TTL_MS = 10 * 60 * 1000;
export const LOCK_WAIT_MS = 20_000;
export const LOCK_POLL_MS = 2_000;
export const PAGE = 500;
export const MAX_PAGES = 20;

export interface WarmList { id: string; name: string; folder_id: string | null; nina_auto: boolean | null; nina_template_id: string | null }
export interface WarmFolder { id: string; nina_auto: boolean | null; nina_template_id: string | null }
export interface WarmTemplate { id: string; origin_text: string | null }

/** Teto diário lido da configuração: inteiro de 1 a 1.000; valor ausente ou inválido vira 50. */
export function parseDailyCap(value: unknown): number {
  const n = Math.floor(Number(String(value ?? "").trim()));
  if (!Number.isFinite(n) || n < 1) return DEFAULT_DAILY_CAP;
  return Math.min(n, MAX_DAILY_CAP);
}

/**
 * O que vale para a lista: aquece se ela ou a pasta dela estiver marcada; o modelo é o da lista e, sem ele,
 * o da pasta. originText null = usar o texto de origem padrão da Nina.
 */
export function resolveWarmup(
  list: WarmList, folders: ReadonlyMap<string, WarmFolder>, templates: ReadonlyMap<string, WarmTemplate>,
): { auto: boolean; originText: string | null } {
  const folder = list.folder_id ? folders.get(list.folder_id) : undefined;
  const templateId = list.nina_template_id || folder?.nina_template_id || null;
  const text = templateId ? str(templates.get(templateId)?.origin_text) : "";
  return { auto: list.nina_auto === true || folder?.nina_auto === true, originText: text || null };
}

/**
 * Quem o aquecimento automático pode mandar: tem telefone, não saiu, não foi barrado e ainda não recebeu o primeiro
 * contato. Tentativa que falhou volta depois de RETRY_AFTER_MS, até MAX_AUTO_ATTEMPTS.
 */
export function warmable(c: ContactRow, now: Date = new Date()): boolean {
  if (c.is_blacklisted || SKIP_STATUS.has(String(c.status || ""))) return false;
  if (str(c.phone).replace(/\D/g, "").length < 10) return false;
  // WhatsApp conferido e reprovado não vai; sem conferência, vai (a Nina usa a API oficial e devolve o erro).
  if (c.whatsapp_valid === false) return false;
  const mark = ninaMark(c);
  if (!mark) return true;
  if (ninaDelivered(mark)) return false;
  if (ninaFailedAttempts(mark) >= MAX_AUTO_ATTEMPTS) return false;
  const failedAt = mark.failed_at ? Date.parse(mark.failed_at) : NaN;
  return !Number.isFinite(failedAt) || now.getTime() - failedAt >= RETRY_AFTER_MS;
}

export interface SearchRow {
  id: string; status: string | null; enrich_heartbeat: string | null; started_at: string | null; created_at: string | null;
}

/**
 * A busca ainda vai mexer nos contatos dela? Buscando, enriquecendo, ou terminou de buscar e o enriquecimento foi
 * pedido (enrich_heartbeat preenchido). Sem sinal de vida há SEARCH_STALE_MS, deixa de segurar.
 */
export function searchInFlight(s: SearchRow, now: Date = new Date()): boolean {
  const busy = ["pending", "running", "enriching"].includes(String(s.status || "")) || !!s.enrich_heartbeat;
  if (!busy) return false;
  const last = Date.parse(s.enrich_heartbeat || s.started_at || s.created_at || "");
  return !Number.isFinite(last) || now.getTime() - last < SEARCH_STALE_MS;
}

const sourceSearchId = (c: ContactRow) => str(c.custom_fields?.source_search_id);

/** Ids das buscas que ainda não terminaram de mexer nos próprios contatos. */
export async function searchesInFlight(db: SupabaseClient, now: Date): Promise<Set<string>> {
  const { data, error } = await db.from("lead_searches")
    .select("id, status, enrich_heartbeat, started_at, created_at")
    .or("status.in.(pending,running,enriching),enrich_heartbeat.not.is.null");
  if (error) throw new Error(error.message);
  return new Set(((data || []) as SearchRow[]).filter((s) => searchInFlight(s, now)).map((s) => s.id));
}

export interface PickOptions {
  remaining: number; now: Date; busySearches: ReadonlySet<string>;
  suppressed: (c: ContactRow) => Promise<boolean>;
  pageSize?: number; maxPages?: number;
}

/**
 * Monta a fila até completar a sobra do teto, lendo página por página (mais antigos primeiro). Quem não pode
 * receber (barrado, erro em espera, suprimido) é pulado sem gastar vaga, então não segura quem vem depois.
 * held = contatos prontos que esperam a busca deles terminar.
 */
export async function pickQueue(
  fetchPage: (offset: number, size: number) => Promise<ContactRow[]>, o: PickOptions,
): Promise<{ queue: ContactRow[]; held: number }> {
  const size = o.pageSize ?? PAGE;
  const queue: ContactRow[] = [];
  let held = 0;
  for (let page = 0; page < (o.maxPages ?? MAX_PAGES) && queue.length < o.remaining; page++) {
    const rows = await fetchPage(page * size, size);
    for (let i = 0; i < rows.length && queue.length < o.remaining; i += 10) {
      const chunk = rows.slice(i, i + 10).filter((c) => warmable(c, o.now));
      const flags = await Promise.all(chunk.map(async (c) => {
        if (o.busySearches.has(sourceSearchId(c))) return "held" as const;
        return (await o.suppressed(c)) ? "out" as const : "ok" as const;
      }));
      chunk.forEach((c, k) => {
        if (flags[k] === "held") held++;
        else if (flags[k] === "ok" && queue.length < o.remaining) queue.push(c);
      });
    }
    if (rows.length < size) break;
  }
  return { queue, held };
}

/**
 * Pega a trava das rodadas automáticas. Devolve o carimbo (para soltar depois) ou null se outra rodada está com ela.
 * A troca é um UPDATE condicional numa linha só: o banco garante que só uma rodada vence.
 */
export async function acquireLock(db: SupabaseClient, now: Date = new Date()): Promise<string | null> {
  await db.from("app_settings").upsert({ key: LOCK_KEY, value: LOCK_FREE }, { onConflict: "key", ignoreDuplicates: true });
  const stamp = `${now.toISOString()}#${crypto.randomUUID()}`;
  const stale = new Date(now.getTime() - LOCK_TTL_MS).toISOString();
  // Livre, ou presa por uma rodada que morreu (carimbo mais velho que LOCK_TTL_MS; "livre" nunca é menor que uma data).
  for (const free of [true, false]) {
    const q = db.from("app_settings").update({ value: stamp }).eq("key", LOCK_KEY);
    const { data, error } = await (free ? q.eq("value", LOCK_FREE) : q.lt("value", stale)).select("key");
    if (error) throw new Error(error.message);
    if ((data || []).length) return stamp;
  }
  return null;
}

export async function releaseLock(db: SupabaseClient, stamp: string): Promise<void> {
  await db.from("app_settings").update({ value: LOCK_FREE }).eq("key", LOCK_KEY).eq("value", stamp);
}

/** Tenta a trava por até waitMs (a outra rodada costuma acabar em segundos). */
export async function waitForLock(
  tryAcquire: () => Promise<string | null>, waitMs = LOCK_WAIT_MS, pollMs = LOCK_POLL_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<string | null> {
  for (let waited = 0; ; waited += pollMs) {
    const stamp = await tryAcquire();
    if (stamp || waited >= waitMs) return stamp;
    await sleep(pollMs);
  }
}

async function loadMaps(db: SupabaseClient, listIds?: string[]) {
  let q = db.from("contact_lists").select("id, name, folder_id, nina_auto, nina_template_id");
  if (listIds?.length) q = q.in("id", listIds);
  const [{ data: lists, error }, { data: folders }, { data: templates }] = await Promise.all([
    q,
    db.from("contact_list_folders").select("id, nina_auto, nina_template_id"),
    db.from("nina_warmup_templates").select("id, origin_text"),
  ]);
  if (error) throw new Error(error.message);
  return {
    lists: (lists || []) as WarmList[],
    folders: new Map(((folders || []) as WarmFolder[]).map((f) => [f.id, f])),
    templates: new Map(((templates || []) as WarmTemplate[]).map((t) => [t.id, t])),
  };
}

/** Texto de origem de cada lista (modelo da lista ou da pasta). Lista sem modelo fica fora do mapa. */
export async function listOrigins(db: SupabaseClient, listIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!listIds.length) return out;
  try {
    const { lists, folders, templates } = await loadMaps(db, listIds);
    for (const l of lists) {
      const { originText } = resolveWarmup(l, folders, templates);
      if (originText) out.set(l.id, originText);
    }
  } catch (e) {
    // Banco ainda sem a migration do aquecimento: segue com o texto padrão.
    console.warn("[nina] modelos de aquecimento indisponíveis:", e instanceof Error ? e.message : String(e));
  }
  return out;
}

export interface AutoWarmResult {
  ran: boolean;
  /** Por que não rodou, ou o que limitou o envio. */
  reason?: string;
  sent: number; waiting: number; duplicated: number; errors: number; skipped: number;
  cap: number; remaining: number; lists: number;
  /** Contatos prontos que esperam a busca deles terminar (busca ou enriquecimento em andamento). */
  held?: number;
}

const idle = (reason: string, extra: Partial<AutoWarmResult> = {}): AutoWarmResult =>
  ({ ran: false, reason, sent: 0, waiting: 0, duplicated: 0, errors: 0, skipped: 0, cap: 0, remaining: 0, lists: 0, ...extra });

/** Primeiros contatos que a Nina já enviou nas últimas 24 horas (manual e automático). */
export async function sentLast24h(db: SupabaseClient, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error } = await db.from("contacts").select("id", { count: "exact", head: true })
    .eq("custom_fields->nina->>status", "enviado")
    .gte("custom_fields->nina->>delivered_at", since);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Aquece as listas marcadas. listIds restringe às listas dadas (as que a busca ou o webhook acabaram de mexer);
 * sem ele, todas as listas marcadas. Nunca lança: quem chama é uma busca ou um webhook que não pode cair por isso.
 */
export async function autoWarm(db: SupabaseClient, opts: { listIds?: string[]; now?: Date } = {}): Promise<AutoWarmResult> {
  const now = opts.now ?? new Date();
  let lock: string | null = null;
  try {
    if (opts.listIds && opts.listIds.length === 0) return idle("Nenhuma lista para aquecer.");
    const { data: mod } = await db.from("app_modules").select("enabled").eq("key", "entrega_nina").maybeSingle();
    if ((mod as { enabled?: boolean } | null)?.enabled !== true) return idle("O envio para a Nina está desligado em Configurações › Recursos.");

    const { lists, folders, templates } = await loadMaps(db, opts.listIds);
    const origins = new Map<string, string>();
    const auto = lists.filter((l) => {
      const r = resolveWarmup(l, folders, templates);
      if (r.auto && r.originText) origins.set(l.id, r.originText);
      return r.auto;
    });
    if (!auto.length) return idle("Nenhuma lista está marcada para aquecer com a Nina.");

    const cfg = await loadNinaConfig(db);
    if (!cfg) return idle("Configure a URL e a chave da Nina em Configurações › Integrações.", { lists: auto.length });

    // Uma rodada por vez: sem isso, duas rodadas simultâneas leem a mesma sobra do teto e mandam o dobro.
    lock = await waitForLock(() => acquireLock(db, new Date()));
    if (!lock) return idle("Outro envio automático para a Nina está em andamento. Estes contatos vão na próxima rodada.", { lists: auto.length });

    const { data: capRow } = await db.from("app_settings").select("value").eq("key", "nina_daily_cap").maybeSingle();
    const cap = parseDailyCap((capRow as { value?: unknown } | null)?.value);
    const remaining = Math.max(0, cap - await sentLast24h(db, now));
    if (remaining < 1) return idle(`O teto de ${cap} primeiros contatos em 24 horas foi atingido. O restante vai no próximo ciclo.`, { cap, lists: auto.length });

    // Mais antigos primeiro, entre quem ainda não recebeu o primeiro contato (nunca enviado ou envio que falhou).
    const busySearches = await searchesInFlight(db, now);
    const autoIds = auto.map((l) => l.id);
    const fetchPage = async (offset: number, size: number) => {
      const { data, error } = await db.from("contacts")
        .select("id, name, phone, company, city, status, audience, is_blacklisted, whatsapp_valid, list_id, custom_fields")
        .in("list_id", autoIds)
        .is("custom_fields->nina->>delivered_at", null)
        .neq("phone", "")
        .order("created_at", { ascending: true }).order("id", { ascending: true })
        .range(offset, offset + size - 1);
      if (error) throw new Error(error.message);
      return (data || []) as ContactRow[];
    };
    const { queue, held } = await pickQueue(fetchPage, { remaining, now, busySearches, suppressed: (c) => isSuppressed(db, c) });
    const heldNote = held ? `${held === 1 ? "1 contato espera" : `${held} contatos esperam`} a busca terminar de enriquecer.` : "";
    if (!queue.length) {
      return { ...idle(heldNote || "Nenhum contato novo com telefone nas listas marcadas.", { cap, remaining, lists: auto.length, held }), ran: true };
    }

    const listNames = new Map(auto.map((l) => [l.id, l.name]));
    const outcomes = await sendToNina(db, cfg, queue, {
      listNames, originFor: (c) => origins.get(c.list_id || ""), auto: true, now, suppressionChecked: true,
    });
    const sum = summarize(outcomes);
    console.log(`[nina-auto] ${sum.sent} enviados, ${sum.waiting} sem primeiro contato, ${sum.duplicated} duplicados, ${sum.errors} erros, ${sum.skipped} pulados, ${held} esperando a busca`);
    // O motivo do primeiro contato que não saiu sobe para a tela ("Aquecer agora") em vez de ficar só no log.
    const problem = outcomes.find((o) => o.result === "erro" || o.result === "sem_primeiro_contato")?.detail || heldNote;
    return { ran: true, ...(problem ? { reason: problem } : {}), ...sum, cap, remaining: Math.max(0, remaining - sum.sent), lists: auto.length, held };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[nina-auto]", msg);
    return idle(`O aquecimento não rodou: ${msg.slice(0, 200)}`);
  } finally {
    if (lock) await releaseLock(db, lock).catch(() => { /* trava vence sozinha em LOCK_TTL_MS */ });
  }
}
