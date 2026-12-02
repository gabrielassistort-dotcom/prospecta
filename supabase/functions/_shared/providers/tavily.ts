// Tavily: busca na web por páginas com contato publicado. Docs: docs.tavily.com
// Busca básica = 1 crédito, avançada = 2. 1.000 créditos grátis por mês.
import { fetchJson, describeHttpError, emailFromText, normalizePhone, phoneFromText, ProviderError, type Person, type SearchConfig, type TestResult } from "./core.ts";
import { discoveryPart } from "./discovery.ts";

const BASE = "https://api.tavily.com";
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, "Content-Type": "application/json" });

export async function testTavily(key: string): Promise<TestResult> {
  const usage = await fetchJson("tavily", `${BASE}/usage`, { headers: headers(key) });
  if (usage.status === 200) {
    const k = usage.body?.key || {};
    const a = usage.body?.account || {};
    const used = k.usage ?? a.plan_usage;
    const limit = k.limit ?? a.plan_limit;
    return {
      ok: true,
      message: used != null && limit != null ? `Conectado · ${used} de ${limit} créditos usados.` : "Conectado.",
      account: { plan: a.current_plan ?? null, used: used ?? null, limit: limit ?? null },
    };
  }
  if (usage.status !== 404 && usage.status !== 405) return { ok: false, message: describeHttpError("Tavily", usage.status, usage.body) };
  // Rota de uso indisponível: uma busca mínima prova a chave (gasta 1 crédito).
  const { status, body } = await fetchJson("tavily", `${BASE}/search`, {
    method: "POST", headers: headers(key), body: JSON.stringify({ query: "teste", max_results: 1, search_depth: "basic" }),
  });
  if (status !== 200) return { ok: false, message: describeHttpError("Tavily", status, body) };
  return { ok: true, message: "Conectado. O teste usou 1 crédito da Tavily." };
}

// Resultado de /search: só os campos lidos.
export interface TavilyResult { url?: string; title?: string; content?: string; raw_content?: string; score?: number; [k: string]: unknown }

export async function tavilySearch(key: string, query: string, opts: { depth: "basic" | "advanced"; maxResults: number; raw: boolean }): Promise<TavilyResult[]> {
  const { status, body } = await fetchJson("tavily", `${BASE}/search`, {
    method: "POST", headers: headers(key),
    body: JSON.stringify({ query, search_depth: opts.depth, max_results: opts.maxResults, include_raw_content: opts.raw, include_answer: false }),
  });
  if (status !== 200) throw new ProviderError("tavily", status, describeHttpError("Tavily", status, body));
  return Array.isArray(body?.results) ? body.results : [];
}

const terms = (config: SearchConfig | null | undefined): string[] =>
  [...(config?.persona?.titles || []), ...(config?.persona?.professions || []), ...(config?.persona?.specialties || [])].filter(Boolean);

export function tavilyQueries(config: SearchConfig | null | undefined): string[] {
  const city = config?.location?.person_locations?.[0] || "";
  const who = terms(config).join(" ") || config?.query || "profissional";
  const broad = [who, ...(config?.persona?.keywords || []), city].filter(Boolean).join(" ");
  return [`${who} ${city} contato telefone whatsapp`.replace(/\s+/g, " ").trim(), `${broad} instagram linkedin site`.trim()];
}

// Página de lista ("10 melhores dentistas") não é uma pessoa.
const LIST_TITLE = /\b\d+\s*(melhores|maiores|principais|top|dentistas|nutricionistas|advogad|m[ée]dicos|psic[óo]logos)/i;
const IG_HANDLE = /instagram\.com\/([\w.]{3,30})/gi;
const IG_RESERVED = new Set(["p", "reel", "reels", "explore", "stories", "accounts", "tv"]);

export function mapTavily(results: TavilyResult[], config: SearchConfig | null | undefined): Person[] {
  const city = config?.location?.person_locations?.[0] || "";
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const r of results) {
    const url = r.url || "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    if (LIST_TITLE.test(r.title || "")) continue;
    const text = `${r.title || ""} ${r.content || ""} ${r.raw_content || ""}`;
    const name = (r.title || "").replace(/\s*[-|–—:].*/g, "").replace(/\s*\(.*\)/, "").trim();
    if (name.length < 3) continue;
    const igs = [...new Set([...text.matchAll(IG_HANDLE)].map((m) => m[1].toLowerCase()))].filter((h) => !IG_RESERVED.has(h));
    const wa = text.match(/wa\.me\/\+?(\d{10,15})/i)?.[1];
    out.push({
      name,
      city,
      phone: phoneFromText(text) || "",
      email: emailFromText(text) || "",
      instagram: igs[0] ? `https://www.instagram.com/${igs[0]}/` : "",
      website: url,
      bio: (r.content || "").slice(0, 500),
      _source: "tavily",
      _provider_ref: url,
      custom_fields: {
        source_url: url, website: url, whatsapp: wa ? normalizePhone(wa) || "" : "", tavily_score: r.score ?? null,
        discovery_context: discoveryPart({ snippet: r.content || r.title, url, group: tavilyQueries(config)[0] }),
      },
    });
  }
  return out;
}

// Duas buscas avançadas (2 créditos cada). Uma que falha não derruba a outra.
export async function searchTavily(key: string, config: SearchConfig, maxItems: number): Promise<{ people: Person[]; credits: number }> {
  const perQuery = Math.min(20, Math.max(1, Math.ceil(maxItems / 2)));
  const results: TavilyResult[] = [];
  let credits = 0;
  let lastError: ProviderError | null = null;
  for (const q of tavilyQueries(config)) {
    try {
      results.push(...await tavilySearch(key, q, { depth: "advanced", maxResults: perQuery, raw: true }));
      credits += 2;
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      lastError = e;
    }
  }
  if (!results.length && lastError) throw lastError;
  return { people: mapTavily(results, config).slice(0, maxItems), credits };
}
