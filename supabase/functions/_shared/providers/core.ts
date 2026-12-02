// Núcleo comum dos adaptadores de prospecção: tipos, HTTP com timeout, chaves e ledger de custo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type ProviderId = "apify" | "crustdata" | "pdl" | "lusha" | "apollo" | "tavily" | "resend" | "zerobounce" | "firecrawl" | "google_maps";
export const PROVIDER_IDS: ProviderId[] = ["apify", "crustdata", "pdl", "lusha", "apollo", "tavily", "resend", "zerobounce", "firecrawl", "google_maps"];

// Pessoa no formato que o resto do pipeline já usa (result_data de lead_searches).
export interface Person {
  name: string;
  title?: string;
  company?: string;
  city?: string;
  email?: string;
  phone?: string;
  /** Telefone geral da empresa (recepção, central). Não vai para contacts.phone: o índice único juntaria dois decisores. */
  company_phone?: string;
  linkedin_url?: string;
  instagram?: string;
  facebook?: string;
  website?: string;
  bio?: string;
  _source: string;
  _provider_ref?: string;
  custom_fields?: Record<string, unknown>;
}

// Contato que a cascata de telefone consulta (lead, contato do CRM ou o lookup do contact-enrich).
// Só os campos lidos pelos provedores; o resto do contato passa junto sem ser lido.
export interface PhoneLookup {
  name?: string | null;
  company?: string | null;
  organization_name?: string | null;
  email?: string | null;
  linkedin_url?: string | null;
  city?: string | null;
  // unknown: o contact-enrich monta o lookup a partir de Record<string, unknown>.
  bio?: unknown;
  whatsapp_site?: string | null;
  _source?: string | null;
  _provider_ref?: string | null;
  [k: string]: unknown;
}

export interface TestResult {
  ok: boolean;
  message: string;
  account?: Record<string, unknown>;
}

export interface PhoneResult {
  phone?: string;
  email?: string;
  charged: boolean;
}

export class ProviderError extends Error {
  constructor(public provider: string, public status: number, message: string) {
    super(message);
  }
}

// Config de lead_searches.config: só os campos que os adaptadores leem. Vem do banco (jsonb) e da tela,
// por isso o resto fica livre (index signature). Folha lida só por Number()/truthiness fica unknown.
export interface SearchConfig {
  query?: string;
  persona?: {
    titles?: string[]; professions?: string[]; specialties?: string[]; interests?: string[]; keywords?: string[];
    exclude_keywords?: string[]; seniority?: string[]; seniorities?: string[]; industries?: string[];
    [k: string]: unknown;
  };
  company?: { names?: string[]; industries?: string[]; employee_ranges?: unknown[]; require_active?: unknown; [k: string]: unknown };
  location?: { country?: string; person_locations?: string[]; [k: string]: unknown };
  instagram?: { profiles?: string[]; hashtags?: string[]; post_urls?: string[]; competitors?: string[]; competitor_posts?: unknown; [k: string]: unknown };
  facebook?: { group_urls?: string[]; newer_than_days?: unknown; intent?: string; [k: string]: unknown };
  maps?: { search_terms?: string[]; [k: string]: unknown };
  social?: { min_followers?: unknown; require_instagram?: unknown; require_linkedin?: unknown; [k: string]: unknown };
  demographics?: { gender?: string; [k: string]: unknown };
  contact_requirements?: { require_phone?: unknown; require_email?: unknown; [k: string]: unknown };
  volume?: { per_page?: unknown; [k: string]: unknown };
  [k: string]: unknown;
}

export const FETCH_TIMEOUT_MS = 25_000;

export async function fetchJson(
  provider: string,
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- contrato público: apollo.ts, zerobounce.ts e _shared/email.ts leem body?.a.b direto; unknown quebraria esses chamadores.
): Promise<{ status: number; body: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await resp.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 500) }; }
    return { status: resp.status, body };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    throw new ProviderError(provider, 0, aborted ? `${provider}: tempo esgotado` : `${provider}: ${String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

// Mensagem curta e sem dado sensível para mostrar na tela.
interface ErrorBody { message?: unknown; error?: { message?: unknown } | string | null; detail?: unknown }

export function describeHttpError(provider: string, status: number, body: unknown): string {
  if (status === 401 || status === 403) return "Chave recusada pelo provedor. Confira se copiou inteira e se ainda está ativa.";
  if (status === 402) return "Sem créditos no provedor. Recarregue o plano e teste de novo.";
  if (status === 429) return "O provedor limitou as chamadas. Espere alguns minutos e teste de novo.";
  const b = body as ErrorBody | null | undefined;
  const detail = errorText(b?.message) || errorText(b?.error) || errorText(b?.detail);
  return `${provider} respondeu HTTP ${status}${detail ? `: ${detail.slice(0, 160)}` : ""}`;
}

// O motivo do provedor em texto, venha como texto, objeto ({ message }, { msg, loc }) ou lista deles.
// Nunca "[object Object]".
function errorText(v: unknown): string {
  if (v == null || v === "") return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(errorText).filter(Boolean).join("; ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const msg = errorText(o.message) || errorText(o.msg) || errorText(o.detail) || errorText(o.error);
    if (msg) {
      const where = Array.isArray(o.loc) ? o.loc.filter((p) => p !== "body").join(".") : "";
      return where ? `${msg} (${where})` : msg;
    }
    try { return JSON.stringify(v); } catch { return ""; }
  }
  return "";
}

export async function getProviderKey(db: SupabaseClient, provider: ProviderId): Promise<string | null> {
  const { data } = await db.from("provider_secrets").select("api_key").eq("provider", provider).maybeSingle();
  return data?.api_key || null;
}

// Chave de um provedor que está conectado E ligado em Integrações. Desligar na tela vale para todo uso.
export async function enabledProviderKey(db: SupabaseClient, provider: ProviderId): Promise<string | null> {
  const { data } = await db.from("provider_connections").select("enabled, status").eq("provider", provider).maybeSingle();
  if (!data?.enabled || data.status !== "connected") return null;
  return await getProviderKey(db, provider);
}

export interface ActiveProvider {
  provider: ProviderId;
  key: string;
  phone_priority: number | null;
}

interface ConnectionRow { provider: ProviderId; phone_priority: number | null }
interface SecretRow { provider: ProviderId; api_key: string }

// Provedores ligados e conectados, com a chave. Só para uso no servidor.
export async function activeProviders(db: SupabaseClient): Promise<ActiveProvider[]> {
  const { data: connRows } = await db
    .from("provider_connections")
    .select("provider, phone_priority")
    .eq("enabled", true)
    .eq("status", "connected");
  const conns = connRows as ConnectionRow[] | null;
  if (!conns?.length) return [];
  const { data: secrets } = await db
    .from("provider_secrets")
    .select("provider, api_key")
    .in("provider", conns.map((c) => c.provider));
  const keys = new Map(((secrets || []) as SecretRow[]).map((s) => [s.provider, s.api_key]));
  return conns
    .filter((c) => keys.has(c.provider))
    .map((c) => ({ provider: c.provider, key: keys.get(c.provider)!, phone_priority: c.phone_priority }));
}

// Preço estimado por unidade, em US$, para o ledger. Mesmos números da calculadora de custo.
export const UNIT_PRICE_USD: Record<string, number> = {
  "apify:linkedin_profile": 0.004,
  "apify:linkedin_page": 0.1,
  "apify:instagram_result": 0.0023,
  "apify:ig_comment": 0.0023,
  "apify:facebook_post": 0.004,
  "apify:maps_place": 0.005,
  "apify:tweet": 0.0004,
  "apify:tiktok_result": 0.005,
  "apify:ig_profile": 0.0026,
  "apify:contact_page": 0.002,
  "vibe:credit": 0.03,
  "crustdata:credit": 0.05,
  "pdl:record": 0.28,
  "pdl:search_record": 0.28,
  "lusha:credit": 0.09,
  "zerobounce:check": 0.008,
  "apollo:credit": 0.025,
  "tavily:credit": 0.008,
};

export async function recordUsage(
  db: SupabaseClient,
  row: { provider: string; operation: string; search_id?: string | null; contact_id?: string | null; units: number; hits?: number; price_key: string },
): Promise<void> {
  const est = row.units * (UNIT_PRICE_USD[row.price_key] ?? 0);
  const base = {
    provider: row.provider,
    operation: row.operation,
    search_id: row.search_id || null,
    units: row.units,
    hits: row.hits ?? 0,
    est_usd: Math.round(est * 10000) / 10000,
  };
  // contact_id só com contato; banco ainda sem a coluna grava sem ela (mesma regra de usage.ts).
  const withContact: Record<string, unknown> = row.contact_id ? { ...base, contact_id: row.contact_id } : base;
  let { error } = await db.from("provider_usage").insert(withContact);
  if (error && row.contact_id && /contact_id/.test(error.message || "")) ({ error } = await db.from("provider_usage").insert(base));
  if (error) console.error(`[usage] falha ao gravar ${row.provider}/${row.operation}:`, error.message);
}

// ── Telefone ──

// Normaliza para dígitos com DDI 55 quando parece brasileiro. Devolve null se não for telefone plausível.
export function normalizePhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let d = String(raw).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (d.length < 12 || d.length > 13) return null;
  if (/^(\d)\1+$/.test(d.slice(-8))) return null;
  return d;
}

const WA_LINK = /(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=|whatsapp\.com\/send\?phone=)\+?(\d{10,13})/i;
// (?<!\d) e (?!\d): não pega pedaço de CNPJ ou de id numérico longo.
const BR_PHONE = /(?<!\d)(?:\+?55[\s.-]?)?\(?([1-9]{2})\)?[\s.-]?(9?\d{4})[\s.-]?(\d{4})(?!\d)/;

// Acha o telefone que a própria pessoa publicou (link wa.me, número na bio). Grátis.
export function phoneFromText(...texts: Array<string | undefined | null>): string | null {
  for (const t of texts) {
    if (!t) continue;
    const wa = t.match(WA_LINK);
    if (wa) {
      const n = normalizePhone(wa[1]);
      if (n) return n;
    }
    const m = t.match(BR_PHONE);
    if (m) {
      const n = normalizePhone(`${m[1]}${m[2]}${m[3]}`);
      if (n) return n;
    }
  }
  return null;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;
// Domínios que aparecem em página mas não são contato de ninguém.
const EMAIL_NOISE = /(sentry|wixpress|example\.|exemplo\.|facebook|\.png$|\.jpg$|\.webp$)/i;

// Primeiro e-mail plausível escrito no texto (bio, página). Grátis.
export function emailFromText(...texts: Array<string | undefined | null>): string | null {
  for (const t of texts) {
    if (!t) continue;
    const hit = (t.match(EMAIL) || []).find((e) => !EMAIL_NOISE.test(e));
    if (hit) return hit.toLowerCase();
  }
  return null;
}

export function splitName(full: string): { first: string; last: string } {
  const parts = (full || "").trim().split(/\s+/);
  return { first: parts[0] || "", last: parts.slice(1).join(" ") };
}
