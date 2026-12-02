// Situação da Receita na busca: o filtro de ICP (applyIcpFilters) só corta empresa BAIXADA/INAPTA se souber a
// situação. Primeiro o cache (companies.receita, por CNPJ ou domínio); o que faltar de lead B2B com CNPJ vai
// à BrasilAPI (grátis, sem chave), com teto por busca e orçamento de tempo, e fica gravado via upsert_company.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { fetchCnpj, isValidCnpj, type ReceitaResult } from "./providers/brasilapi.ts";

/** No máximo 20 consultas por busca: a BrasilAPI limita por IP e a busca não pode ficar presa nela. */
export const RECEITA_LOOKUP_LIMIT = 20;
/** Orçamento de tempo das consultas (cada uma leva até 10 s; a function morre perto de 150 s). */
export const RECEITA_BUDGET_MS = 25_000;
const CONCURRENCY = 4;

// Só os campos lidos aqui; o resto do lead passa intacto.
interface Lead {
  company?: unknown; organization_name?: unknown; website?: unknown; cnpj?: unknown; situacao_cadastral?: unknown;
  custom_fields?: Record<string, unknown> | null;
  [k: string]: unknown;
}

export const domainOf = (w: unknown): string =>
  String(w || "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[/?#].*$/, "").trim();

// CNPJ do lead (custom_fields.cnpj, ou cnpj solto), só com dígito verificador válido.
export function cnpjOfLead(c: Lead): string | null {
  const d = String(c?.custom_fields?.cnpj ?? c?.cnpj ?? "").replace(/\D/g, "");
  return isValidCnpj(d) ? d : null;
}

const hasSituacao = (c: Lead) =>
  !!String(c?.situacao_cadastral || c?.custom_fields?.situacao_cadastral || (c?.custom_fields?.receita as { situacao?: unknown } | null | undefined)?.situacao || "").trim();

// Quais CNPJs consultar: só B2B, só os que nem o lead nem o cache conhecem, sem repetir, até o teto.
export function cnpjsToLookup(leads: readonly Lead[], known: ReadonlySet<string>, audience?: string | null, limit = RECEITA_LOOKUP_LIMIT): string[] {
  if (audience === "b2c" || limit <= 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of leads) {
    if (c?.custom_fields?.audience === "b2c" || hasSituacao(c)) continue;
    const cnpj = cnpjOfLead(c);
    if (!cnpj || known.has(cnpj) || seen.has(cnpj)) continue;
    seen.add(cnpj);
    out.push(cnpj);
    if (out.length >= limit) break;
  }
  return out;
}

// O lead volta com a situação da Receita quando ela é conhecida.
export type WithSituacao<T> = T & { situacao_cadastral?: unknown };

// Liga a situação ao lead: CNPJ primeiro (é a empresa), domínio do site depois.
export function attachSituacao<T extends Lead>(leads: readonly T[], byCnpj: ReadonlyMap<string, string>, byDomain: ReadonlyMap<string, string>): WithSituacao<T>[] {
  return leads.map((c) => {
    const cnpj = cnpjOfLead(c);
    const s = (cnpj && byCnpj.get(cnpj)) || byDomain.get(domainOf(c.website));
    return s ? { ...c, situacao_cadastral: s } : c;
  });
}

async function cachedStatus(db: SupabaseClient, column: "cnpj" | "domain", values: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < values.length; i += 100) {
    const { data, error } = await db.from("companies").select(`${column}, receita`).in(column, values.slice(i, i + 100));
    if (error) { console.warn(`[lead-search] companies por ${column}:`, error.message); continue; }
    for (const r of (data || []) as Array<Record<string, unknown>>) {
      const s = String((r.receita as Record<string, unknown> | null)?.situacao || "");
      if (s) out.set(String(r[column]).toLowerCase(), s);
    }
  }
  return out;
}

export interface ReceitaStats { cached: number; looked_up: number; found: number; rate_limited: boolean }

// Cache + BrasilAPI. Devolve os leads com situacao_cadastral quando conhecida (função não muda a entrada).
export async function attachCompanyStatus<T extends Lead>(
  db: SupabaseClient,
  leads: T[],
  audience?: string | null,
  fetcher: (cnpj: string) => Promise<ReceitaResult> = fetchCnpj,
  budgetMs = RECEITA_BUDGET_MS,
): Promise<{ leads: WithSituacao<T>[]; stats: ReceitaStats }> {
  const cnpjs = [...new Set(leads.map(cnpjOfLead).filter((v): v is string => !!v))];
  const domains = [...new Set(leads.map((c) => domainOf(c.website)).filter((d) => d.includes(".")))];
  const [byCnpj, byDomain] = await Promise.all([
    cnpjs.length ? cachedStatus(db, "cnpj", cnpjs) : Promise.resolve(new Map<string, string>()),
    domains.length ? cachedStatus(db, "domain", domains) : Promise.resolve(new Map<string, string>()),
  ]);
  const stats: ReceitaStats = { cached: byCnpj.size, looked_up: 0, found: 0, rate_limited: false };

  const todo = cnpjsToLookup(leads, new Set(byCnpj.keys()), audience);
  const started = Date.now();
  for (let i = 0; i < todo.length && !stats.rate_limited; i += CONCURRENCY) {
    if (Date.now() - started > budgetMs) break;
    const chunk = todo.slice(i, i + CONCURRENCY);
    const results = await Promise.all(chunk.map(async (cnpj) => ({ cnpj, r: await fetcher(cnpj) })));
    for (const { cnpj, r } of results) {
      stats.looked_up++;
      if (!r.ok) { if (r.reason === "rate_limited") stats.rate_limited = true; continue; }
      const rf = r.company;
      stats.found++;
      if (rf.status) byCnpj.set(cnpj, rf.status);
      const lead = leads.find((c) => cnpjOfLead(c) === cnpj);
      const { error } = await db.rpc("upsert_company", {
        p: {
          name: String(lead?.company || lead?.organization_name || "") || rf.name,
          cnpj, domain: domainOf(lead?.website) || "", website: lead?.website || "",
          city: rf.city, state: rf.state, industry: rf.industry, employees_range: rf.employees_range,
          phone: rf.phone, email: rf.email,
          receita: { razao_social: rf.legal_name, cnae: rf.cnae, cnae_descricao: rf.industry, porte: rf.employees_range, situacao: rf.status, uf: rf.state, municipio: rf.city, qsa: rf.qsa, consultado_em: new Date().toISOString() },
        },
      });
      if (error) console.warn("[lead-search] upsert_company:", error.message);
    }
  }
  return { leads: attachSituacao(leads, byCnpj, byDomain), stats };
}
