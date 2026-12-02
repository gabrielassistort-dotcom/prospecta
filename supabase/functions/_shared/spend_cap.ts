// Teto de volume e de gasto com os provedores pagos de prospecção. O volume da busca (config.volume.per_page)
// vem da tela ou da IA do chat e é gravado pelo navegador em lead_searches: aqui ele é cortado de novo, no
// servidor, antes de chegar a qualquer provedor. O gasto vem do ledger que já existe (provider_usage.est_usd).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// Pessoas por busca, qualquer fonte. A tela e o chat oferecem de 10 a 500.
export const MAX_PEOPLE_PER_SEARCH = 500;
// Firecrawl: cada página lida gasta ~5 créditos (busca + extração por IA), então o teto de páginas é menor.
export const FIRECRAWL_MAX_RESULTS = 50;

// Uma execução (descoberta + enriquecimento pago da mesma busca) não passa disto, em US$ estimados.
export const RUN_MAX_USD = 25;
// Pior caso de um contato na cascata de telefone (Lusha com telefone = 5 créditos, mais PDL e Crustdata).
export const PHONE_LOOKUP_MAX_USD = 0.8;
// Gasto somado de todas as buscas e enriquecimentos nas últimas 24 h. Batido o teto, nada pago começa.
export const DAILY_MAX_USD = 100;

export const TETO_DIARIO_MSG =
  `O gasto com provedores de leads chegou a US$ ${DAILY_MAX_USD} nas últimas 24 horas. Novas buscas pagas voltam amanhã.`;

// Provedores de prospecção que entram na conta (envio de mensagem e IA têm teto próprio).
const LEAD_PROVIDERS = ["apify", "crustdata", "pdl", "lusha", "apollo", "tavily", "zerobounce", "firecrawl", "google_maps"];

// Custo estimado por pessoa entregue, por fonte: itens lidos por pessoa × preço do item (UNIT_PRICE_USD em
// providers/core.ts, as mesmas leituras de discoverPeople). Tavily cobra por consulta, não por pessoa: fica de fora.
export const USD_PER_PERSON: Record<string, number> = {
  linkedin: 0.1 / 25,
  instagram: 2 * 0.0023,
  instagram_comments: 2 * 0.0023,
  instagram_followers: 2 * 0.0023,
  facebook_groups: 4 * 0.004,
  google_maps: 0.005,
  crustdata: 0.03 * 0.05,
  apollo: 0.025,
  pdl_search: 0.28,
  twitter: 3 * 0.0004,
  tiktok: 0.005,
};

// Volume pedido → volume que o servidor aceita (1 a MAX_PEOPLE_PER_SEARCH). Lixo vira o padrão.
export function clampPerPage(raw: unknown, fallback = 25): number {
  const n = Math.floor(Number(raw));
  return Math.min(MAX_PEOPLE_PER_SEARCH, Math.max(1, Number.isFinite(n) && n > 0 ? n : fallback));
}

// Quantas pessoas da fonte cabem no orçamento. Fonte sem preço por pessoa: só o teto de volume.
export function peopleWithinBudget(source: string, budgetUsd: number): number {
  const per = USD_PER_PERSON[source];
  if (!per) return MAX_PEOPLE_PER_SEARCH;
  return Math.min(MAX_PEOPLE_PER_SEARCH, Math.max(0, Math.floor(budgetUsd / per)));
}

// Soma de provider_usage.est_usd desde `since` (só provedores de leads), opcionalmente de uma busca.
// Em páginas: o PostgREST corta em 1.000 linhas sem avisar. Erro de leitura sobe: quem chama não gasta às cegas.
export async function spentUsd(db: SupabaseClient, since: Date | string, searchId?: string): Promise<number> {
  const sinceIso = typeof since === "string" ? since : since.toISOString();
  const PAGE = 1000;
  let total = 0;
  for (let from = 0; ; from += PAGE) {
    let q = db.from("provider_usage").select("est_usd").gte("created_at", sinceIso).gt("est_usd", 0).in("provider", LEAD_PROVIDERS);
    if (searchId) q = q.eq("search_id", searchId);
    const { data, error } = await q.order("created_at", { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(`Não deu para conferir o gasto com provedores: ${error.message}`);
    const rows = (data || []) as { est_usd: number | string | null }[];
    for (const r of rows) total += Number(r.est_usd) || 0;
    if (rows.length < PAGE) return total;
  }
}

export const spentLast24h = (db: SupabaseClient, now = new Date()): Promise<number> =>
  spentUsd(db, new Date(now.getTime() - 24 * 3600_000));

// Quanto ainda pode sair agora: o menor entre o que sobra da execução e o que sobra do dia.
export function remainingBudget(spentRun: number, spentDay: number): number {
  return Math.max(0, Math.min(RUN_MAX_USD - spentRun, DAILY_MAX_USD - spentDay));
}
