// Execução de uma busca: uma porta só, usada pela tela (lead-search-execute) e pela busca recorrente
// (lead-search-recurring). Lê a busca, chama a fonte, filtra, salva pelo upsert e dispara o enriquecimento.
import { autoWarm } from "./nina_auto.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { activeProviders, type Person, type SearchConfig } from "./providers/core.ts";
import { DISCOVERY_SOURCES, discoverPeople } from "./providers/registry.ts";
import { applyAudienceFilters, applyIcpFilters } from "./providers/filters.ts";
import { finalizeDiscovery, snippetKindOf, type SnippetKind } from "./providers/discovery.ts";
import { attachCompanyStatus } from "./receita.ts";
import { splitBusinessProfiles } from "./b2c_profiles.ts";
import { clampPerPage, FIRECRAWL_MAX_RESULTS, peopleWithinBudget, remainingBudget, spentLast24h, TETO_DIARIO_MSG } from "./spend_cap.ts";

// Modo avaliação (app_settings.evaluation_mode): teto de contatos por busca. Mesmo valor da tela (useWorkspacePrefs).
export const EVALUATION_MAX_PER_SEARCH = 20;

// Relatório por fonte em lead_searches.source_reports. Gravado à parte: se a coluna ainda
// não existir, o status da busca não fica preso em "running".
export interface SourceReport {
  source: string;
  found: number;
  error: string | null;
  // Barrados pela lista de exclusão ("excluídos (cliente/concorrente)").
  excluded?: number;
  // Fora do ICP (porte, setor, situação cadastral) depois da busca.
  icp_removed?: number;
  // Só na recorrente: já vistos em outra execução (mesmo post/perfil).
  already_seen?: number;
  // Volume pedido e o que o teto de gasto deixou buscar, quando cortou.
  capped?: { asked: number; allowed: number };
  // Aviso de telefone da própria fonte (Apollo: celular pedido, chega pelo webhook).
  phone_note?: string;
  // Aviso de e-mail da própria fonte (Apollo: quantos vieram com e-mail, ou por que o pedido foi recusado).
  email_note?: string;
}
async function saveReports(db: SupabaseClient, searchId: string, reports: SourceReport[]): Promise<void> {
  const { error } = await db.from("lead_searches").update({ source_reports: reports }).eq("id", searchId);
  if (error) console.error("[lead-search] falha ao gravar source_reports:", error.message);
}

// Lead da busca em memória: a Person da fonte (ou o contato do Firecrawl, que pode vir sem nome) mais o que
// o pipeline acrescenta. Só os campos lidos aqui; custom_fields segue livre.
type SearchLead = Omit<Person, "name" | "_source"> & {
  name?: string;
  _source?: string;
  organization_name?: string;
  industry?: string;
  tags?: string[];
  phone_normalized?: string | null;
  company_phone?: string;
  company_email?: string;
  company_description?: string;
  _contact_id?: string;
  _is_new?: boolean;
};

// Config da busca com o que só esta execução lê (Firecrawl, enriquecimento, público).
type RunConfig = SearchConfig & {
  location?: { org_locations?: string[] };
  advanced?: { site_domain?: string };
  enrichment?: { auto?: boolean };
  audience?: string;
};

// discovery_context é gravado por discoveryPart/finalizeDiscovery; custom_fields é livre, por isso o estreitamento.
const discoveryCtxOf = (c: SearchLead) =>
  c.custom_fields?.discovery_context as { snippet_kind?: unknown; snippet?: unknown; source?: unknown; url?: unknown } | null | undefined;

export const EXCLUDED_LABEL = "excluídos (cliente/concorrente)";

// Fontes que não filtram ICP na origem (o Apollo já filtra).
const ICP_AFTER_SOURCES = (source: string) => source === "google_maps" || DISCOVERY_SOURCES[source]?.provider === "apify";

export interface NewLead { id: string; name: string; snippet_kind: SnippetKind; owner_id: string | null; instagram?: string }

export type ExecuteResult =
  | { ok: true; contacts_found: number; contacts_new: number; report: SourceReport; new_leads: NewLead[] }
  | { ok: false; status: number; error: string; report?: SourceReport };

export interface ExecuteOptions {
  supabaseUrl: string;
  serviceKey: string;
  aiKey?: string;
  firecrawlKey?: string;
  // Recorrente: pula o que já foi visto (URL do post em discovery_context.url) e devolve os leads novos.
  recurring?: boolean;
}

export const RETIRED_SOURCE_MSG = "A Vibe Prospecting saiu do Prospecta. Crie a busca de novo com outra fonte, como o Apollo.";

async function fail(db: SupabaseClient, searchId: string, report: SourceReport, message: string, status: number): Promise<ExecuteResult> {
  await saveReports(db, searchId, [report]);
  await db.from("lead_searches").update({
    status: "failed", error_message: message.slice(0, 500), completed_at: new Date().toISOString(),
  }).eq("id", searchId);
  return { ok: false, status, error: message, report };
}

// URLs (post ou perfil) que já viraram contato. Em blocos: PostgREST corta em 1.000 sem avisar.
async function seenUrls(db: SupabaseClient, urls: string[]): Promise<Set<string>> {
  const seen = new Set<string>();
  const list = [...new Set(urls.filter(Boolean))];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const { data, error } = await db.from("contacts")
      .select("url:custom_fields->discovery_context->>url")
      .in("custom_fields->discovery_context->>url", chunk)
      .limit(1000);
    if (error) { console.warn("[lead-search] seenUrls:", error.message); continue; }
    for (const r of (data || []) as Array<{ url: string | null }>) if (r.url) seen.add(r.url);
  }
  return seen;
}

// Setores do ICP com os sinônimos do mapa (o Google Maps escreve "Imobiliária", o ICP pode dizer "real estate").
function icpWithSynonyms(original: unknown): RunConfig {
  const icp = structuredClone((original || {}) as RunConfig);
  const company = icp.company;
  const industries: string[] = company?.industries || [];
  // company existe sempre que há setores; o teste só estreita o tipo.
  if (company && industries.length) company.industries = [...new Set([...industries, ...inferIndustriesFromQuery(industries.join(" "))])];
  return icp;
}

export async function executeSearch(db: SupabaseClient, searchId: string, opts: ExecuteOptions): Promise<ExecuteResult> {
  const { data: search, error: searchErr } = await db.from("lead_searches").select("*").eq("id", searchId).single();
  if (searchErr || !search) return { ok: false, status: 404, error: "Search not found" };

  const startTime = Date.now();
  await db.from("lead_searches").update({ status: "running", started_at: new Date().toISOString() }).eq("id", searchId);

  const source = search.source as string;
  // Fonte que saiu do app (a Vibe Prospecting foi descontinuada): busca antiga avisa em vez de falhar sem motivo.
  if (source === "vibe") {
    return await fail(db, searchId, { source, found: 0, error: RETIRED_SOURCE_MSG }, RETIRED_SOURCE_MSG, 400);
  }
  // ICP como o usuário pediu, antes da inferência pelo termo (que serve à busca, não ao corte).
  const icp = icpWithSynonyms(search.config);
  const config = structuredClone(search.config || {}) as RunConfig;

  // Modo avaliação (Configurações › Geral): no máximo 20 contatos por busca, para testar com chaves grátis.
  const { data: evalRow } = await db.from("app_settings").select("value").eq("key", "evaluation_mode").maybeSingle();
  if (evalRow?.value === "true") {
    const volume = (config as { volume?: Record<string, unknown> }).volume || {};
    const asked = Number(volume.per_page) || EVALUATION_MAX_PER_SEARCH;
    (config as { volume?: Record<string, unknown> }).volume = { ...volume, per_page: Math.min(EVALUATION_MAX_PER_SEARCH, asked) };
    console.log(`[lead-search] modo avaliação: per_page=${Math.min(EVALUATION_MAX_PER_SEARCH, asked)}`);
  }

  // Teto no servidor: o volume vem gravado pelo navegador (tela ou chat), então é cortado aqui, para toda fonte.
  // Fonte paga: nada começa com o teto do dia batido, e o volume cabe no que sobra da execução e do dia.
  const discovery = DISCOVERY_SOURCES[source];
  const asked = clampPerPage(config.volume?.per_page);
  let perPage = source === "firecrawl" || source === "firecrawl_site" ? Math.min(asked, FIRECRAWL_MAX_RESULTS) : asked;
  if (discovery || source === "firecrawl" || source === "firecrawl_site") {
    let spentDay: number;
    try {
      spentDay = await spentLast24h(db);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return await fail(db, searchId, { source, found: 0, error: msg.slice(0, 500) }, "Não deu para conferir o gasto com provedores. Tente de novo.", 503);
    }
    const allowed = peopleWithinBudget(source, remainingBudget(0, spentDay));
    if (allowed < 1) return await fail(db, searchId, { source, found: 0, error: TETO_DIARIO_MSG }, TETO_DIARIO_MSG, 429);
    perPage = Math.min(perPage, allowed);
  }
  config.volume = { ...(config.volume || {}), per_page: perPage };
  const cappedBy = perPage < asked ? { asked, allowed: perPage } : undefined;
  if (cappedBy) console.log(`[lead-search] volume cortado pelo teto: ${asked} -> ${perPage}`);

  // ─── Normalize config: infer industries from query if missing ───
  if ((!config.company?.industries || config.company.industries.length === 0) && config.query) {
    const inferred = inferIndustriesFromQuery(config.query);
    if (inferred.length > 0) {
      config.company = { ...(config.company || {}), industries: inferred };
      console.log(`[lead-search] Inferred industries from query "${config.query}":`, inferred);
    }
  }

  // Termo livre vira palavra-chave de persona quando não há outra (usado pelas fontes de pessoas)
  if (config.query && (!config.persona?.keywords || config.persona.keywords.length === 0)) {
    const queryWords = config.query.split(/\s+/).filter((w: string) => w.length > 3 && !["para", "como", "mais", "onde", "quero", "buscar", "encontrar"].includes(w.toLowerCase()));
    if (queryWords.length > 0) config.persona = { ...(config.persona || {}), keywords: queryWords };
  }

  let allContacts: SearchLead[] = [];
  let report: SourceReport = { source, found: 0, error: null, ...(cappedBy ? { capped: cappedBy } : {}) };

  // Fontes das integrações (Apify, Crustdata, Apollo): a chave vem de provider_secrets.
  if (discovery) {
    // Só provedor ligado e conectado: desligar em Integrações também vale para "executar de novo".
    const key = (await activeProviders(db)).find((p) => p.provider === discovery.provider)?.key;
    if (!key) {
      return await fail(db, searchId, { source, found: 0, error: `${discovery.label} não está conectado e ligado em Integrações.` },
        `Conecte e ligue ${discovery.label} em Configurações › Integrações para usar esta fonte.`, 400);
    }
    try {
      let phoneNote: string | undefined;
      let emailNote: string | undefined;
      const people = await discoverPeople(db, source, key, config, searchId, {
        aiKey: opts.aiKey, onPhoneNote: (n) => { phoneNote = n; }, onEmailNote: (n) => { emailNote = n; },
      });
      allContacts.push(...people);
      report = { ...report, found: people.length, ...(phoneNote ? { phone_note: phoneNote } : {}), ...(emailNote ? { email_note: emailNote } : {}) };
      console.log(`[lead-search] ${source} returned ${people.length} people`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[lead-search] ${source} error:`, msg);
      return await fail(db, searchId, { source, found: 0, error: msg.slice(0, 500) }, msg, 502);
    }
  }

  // Firecrawl search
  if (source === "firecrawl" || source === "firecrawl_site") {
    if (opts.firecrawlKey) {
      try {
        const fcContacts = await searchFirecrawl(opts.firecrawlKey, config, source === "firecrawl_site");
        allContacts.push(...fcContacts.map((c) => ({ ...c, _source: "firecrawl" })));
        report = { ...report, found: fcContacts.length };
      } catch (e) {
        console.error("[lead-search] Firecrawl error:", e);
        report = { source, found: 0, error: (e instanceof Error ? e.message : String(e)).slice(0, 500) };
      }
    } else {
      report = { source, found: 0, error: "Firecrawl não está configurado no servidor." };
    }
  }

  // Toda pessoa leva de onde veio e o trecho que a revelou: a abertura por IA cita esse gatilho.
  const foundAt = new Date().toISOString();
  allContacts = allContacts.map((c) => finalizeDiscovery(c, source, foundAt));
  allContacts = mergeBatchDuplicates(allContacts);
  allContacts = deduplicateWithinCompany(allContacts);
  allContacts = filterOffTopicResults(allContacts, config);

  const audience = config.audience || search.audience;

  // ICP depois da busca (porte, setor, situação cadastral). Lead sem o dado fica, marcado icp_unknown.
  // Situação: cache de companies e, para lead B2B com CNPJ fora dele, a BrasilAPI (até 20 por busca).
  if (ICP_AFTER_SOURCES(source) && allContacts.length) {
    const receita = await attachCompanyStatus(db, allContacts, audience);
    if (receita.stats.looked_up) console.log(`[lead-search] BrasilAPI: ${receita.stats.looked_up} consultas, ${receita.stats.found} achadas${receita.stats.rate_limited ? " (limitada)" : ""}`);
    const icpRes = applyIcpFilters(receita.leads, icp);
    if (icpRes.removed) report = { ...report, icp_removed: icpRes.removed };
    allContacts = icpRes.kept;
  }

  // Busca B2C: perfil comercial (is_business) já marcado na descoberta é empresa, não pessoa: não vira contato.
  // Os que só se revelam comerciais no perfil saem no enriquecimento (lead-enrich-ai).
  const business = splitBusinessProfiles(allContacts, audience === "b2c" ? "b2c" : null);
  if (business.dropped.length) {
    allContacts = business.kept;
    report = { ...report, icp_removed: (report.icp_removed || 0) + business.dropped.length };
  }

  // Filtros de público (palavras excluídas, exigir telefone/e-mail/rede, seguidores, gênero)
  // Com enriquecimento ligado, telefone e e-mail exigidos são conferidos no fim dele (lead-enrich-ai).
  const willEnrich = config?.enrichment?.auto !== false;
  allContacts = applyAudienceFilters(allContacts, config, willEnrich);

  // Recorrente: o mesmo post (ou perfil) de outra execução não conta de novo. Comentário fica de fora: a URL é a
  // do post, e quem comenta depois num post já lido é gente nova (o upsert casa pelo @ quem já veio).
  if (opts.recurring && allContacts.length) {
    const urlOf = (c: SearchLead) =>
      discoveryCtxOf(c)?.snippet_kind === "comentario" ? "" : String(discoveryCtxOf(c)?.url || "");
    const seen = await seenUrls(db, allContacts.map(urlOf));
    const before = allContacts.length;
    allContacts = allContacts.filter((c) => !urlOf(c) || !seen.has(urlOf(c)));
    if (before > allContacts.length) report = { ...report, already_seen: before - allContacts.length };
  }

  let newCount = 0;
  let excludedCount = 0;
  const newLeads: NewLead[] = [];
  const excludedRefs = new Set<SearchLead>();
  const targetListId = search.target_list_id;

  // Em lotes de 10 em paralelo: 500 upserts em série estouravam o tempo da função.
  const saveContact = async (c: SearchLead) => {
    const phone = c.phone ? normalizeBRPhone(c.phone) : (c.phone_normalized || null);
    if (phone) c.phone = phone;

    const { data: result, error: upsertErr } = await db.rpc("upsert_lead_contact", {
      p_name: c.name || "",
      p_phone: phone || "",
      p_company: c.company || c.organization_name || "",
      // Só cidade declarada; a dica (custom_fields.city_inferred) não vira city.
      p_city: c.city || "",
      p_tags: c.tags || ["lead-search"],
      p_list_id: targetListId || null,
      p_custom_fields: {
        email: c.email || "",
        linkedin: c.linkedin_url || "",
        instagram: c.instagram || "",
        facebook: c.facebook || "",
        title: c.title || "",
        ...(c.bio ? { bio: String(c.bio).slice(0, 500) } : {}),
        ...(c.website ? { website: c.website } : {}),
        // Telefone/e-mail geral da empresa: a fonte (Apollo) ou o mesmo número repetido em decisores da empresa.
        ...(c.company_phone ? { company_phone: c.company_phone } : {}),
        ...(c.company_email ? { company_email: c.company_email } : {}),
        source: c._source || source,
        source_search_id: searchId,
        // Público da busca: a abertura por IA escolhe o tom (B2B com empresa, B2C de pessoa).
        ...(audience ? { audience } : {}),
        ...(c.custom_fields || {}),
      },
      p_score: 0,
    });

    if (upsertErr) {
      console.error("[lead-search] upsert_lead_contact error:", upsertErr);
      return;
    }
    // Cliente, parceiro ou concorrente na lista de exclusão: não entra nem no enriquecimento.
    if (result?.excluded) { excludedCount++; excludedRefs.add(c); return; }
    if (result?.id) c._contact_id = result.id;
    // O enriquecimento só apaga contato que esta busca criou (perfil comercial em busca B2C).
    if (result?.is_new) c._is_new = true;
    if (result?.is_new && result?.id) {
      newCount++;
      newLeads.push({ id: result.id, name: c.name || "", snippet_kind: snippetKindOf(discoveryCtxOf(c)), owner_id: null, instagram: String(c.custom_fields?.instagram || "") });
    }
  };
  for (let k = 0; k < allContacts.length; k += 10) {
    await Promise.all(allContacts.slice(k, k + 10).map(saveContact));
  }
  if (excludedCount) {
    allContacts = allContacts.filter((c) => !excludedRefs.has(c));
    report = { ...report, excluded: excludedCount };
  }

  await db.from("lead_searches").update({
    status: "completed",
    contacts_found: allContacts.length,
    contacts_new: newCount,
    result_data: allContacts,
    completed_at: new Date().toISOString(),
    duration_ms: Date.now() - startTime,
    // Enriquecimento pedido: marca desde já, para o aquecimento da Nina não mandar estes contatos no intervalo
    // entre o fim da busca e o começo do enriquecimento (o lead-enrich-ai limpa o campo quando termina).
    ...(allContacts.length > 0 && willEnrich ? { enrich_heartbeat: new Date().toISOString() } : {}),
  }).eq("id", searchId);
  await saveReports(db, searchId, [report]);
  console.log(`[lead-search] ${searchId} completed: ${allContacts.length} found, ${newCount} new, ${excludedCount} excluded`);

  // Enriquecimento em segundo plano. "Enriquecer automaticamente" desligado: a busca termina aqui.
  if (allContacts.length > 0 && willEnrich) {
    fetch(`${opts.supabaseUrl}/functions/v1/lead-enrich-ai`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${opts.serviceKey}` },
      body: JSON.stringify({ searchId }),
    }).catch((e) => console.error("[lead-search] Enrichment trigger error:", e));
  }

  // Lista marcada para aquecer com a Nina. Com enriquecimento, quem manda é ele, no fim: é lá que saem da lista
  // os contatos fora do filtro, e ninguém recebe primeiro contato antes disso. Sem enriquecimento, vai agora.
  if (targetListId && newCount > 0 && !(allContacts.length > 0 && willEnrich)) await autoWarm(db, { listIds: [targetListId] });

  return { ok: true, contacts_found: allContacts.length, contacts_new: newCount, report, new_leads: newLeads };
}

function normalizeBRPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) return null;
  if (digits.length === 10) {
    const ddd = digits.slice(0, 2);
    const num = digits.slice(2);
    if (parseInt(num[0], 10) >= 6) digits = ddd + "9" + num;
  }
  return "55" + digits;
}

// ─── Industry inference from free-text query ───
const INDUSTRY_MAP: Record<string, string[]> = {
  advocacia: ["legal", "law practice", "advocacia", "advogado", "jurídico", "escritório de advocacia", "law firm"],
  restaurante: ["restaurants", "food & beverages", "restaurante", "gastronomia", "alimentação"],
  saúde: ["hospital & health care", "medical practice", "health", "saúde", "clínica", "médico"],
  dentista: ["health", "dental", "odontologia", "dentista", "odontológico"],
  hotel: ["hospitality", "hotels", "hotel", "hotelaria", "pousada", "resort"],
  imobiliária: ["real estate", "imobiliária", "imóveis", "corretor"],
  contabilidade: ["accounting", "contabilidade", "contador", "escritório contábil"],
  educação: ["education", "ensino", "escola", "faculdade", "universidade"],
  academia: ["health, wellness and fitness", "academia", "fitness", "gym"],
  "e-commerce": ["e-commerce", "retail", "loja virtual", "marketplace"],
  tecnologia: ["information technology", "software", "tech", "tecnologia", "ti"],
  engenharia: ["civil engineering", "construction", "engenharia", "construtora"],
  beleza: ["cosmetics", "beauty", "estética", "salão", "beleza"],
  pet: ["veterinary", "pet", "veterinária", "petshop"],
  logística: ["logistics", "transportation", "logística", "transporte", "frete"],
  marketing: ["marketing and advertising", "marketing", "agência", "publicidade"],
  financeiro: ["financial services", "banking", "fintech", "financeiro", "investimento"],
  seguros: ["insurance", "seguros", "seguradora", "corretora de seguros"],
  farmácia: ["pharmaceuticals", "farmácia", "drogaria"],
  agro: ["farming", "agriculture", "agronegócio", "agro", "agrícola"],
};

export function inferIndustriesFromQuery(query: string): string[] {
  if (!query) return [];
  const lower = query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const results: string[] = [];
  
  for (const [key, industries] of Object.entries(INDUSTRY_MAP)) {
    const normalizedKey = key.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    // Check if any industry keyword appears in the query
    const keyHit = normalizedKey.length <= 3 ? new RegExp(`(^|[^a-z])${normalizedKey}([^a-z]|$)`).test(lower) : lower.includes(normalizedKey);
    if (keyHit) {
      results.push(...industries);
      continue;
    }
    // Check if any of the industry strings appear in the query
    for (const ind of industries) {
      const normalizedInd = ind.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      // Sigla curta ("ti") só como palavra inteira: "estética" não é tecnologia.
      const hit = normalizedInd.length <= 3 ? new RegExp(`(^|[^a-z])${normalizedInd}([^a-z]|$)`).test(lower) : lower.includes(normalizedInd);
      if (hit) {
        results.push(...industries);
        break;
      }
    }
  }
  
  return [...new Set(results)];
}

// ─── Post-collection sector relevance filter ───
function filterOffTopicResults(contacts: SearchLead[], config: RunConfig): SearchLead[] {
  const industries = config.company?.industries || [];
  const query = (config.query || "").toLowerCase();
  
  // Only filter if there's a clear sector intent
  if (industries.length === 0 && !query) return contacts;
  
  // Build keyword set from industries + query
  const sectorKeywords: string[] = [];
  for (const ind of industries) {
    sectorKeywords.push(ind.toLowerCase());
  }
  if (query) {
    // Extract meaningful words from query
    const words = query.split(/\s+/).filter((w: string) => w.length > 3);
    sectorKeywords.push(...words);
  }
  
  if (sectorKeywords.length === 0) return contacts;
  
  // For each contact, check if company/industry/website has some relevance
  // Be lenient: only filter out contacts that are clearly off-topic
  const DIRECTORY_DOMAINS = [
    "empresaqui.com.br", "listasdeempresas.com", "speedio.com.br", "guiafacil.com", 
    "cnpj.info", "econodata.com.br", "infoplex.com.br", "saleshunter.com.br",
    "zoho.com", "salesforce.com", "hubspot.com", "pipedrive.com",
  ];
  
  return contacts.filter((c) => {
    // Always keep contacts without enough info to judge
    const company = (c.company || c.organization_name || "").toLowerCase();
    const website = (c.website || "").toLowerCase();
    const industry = (c.industry || "").toLowerCase();
    
    if (!company && !website) return true; // Can't judge, keep
    
    // Filter out directory/tool companies
    for (const dir of DIRECTORY_DOMAINS) {
      if (website.includes(dir) || company.includes(dir.split(".")[0])) {
        console.log(`[lead-search] Filtered directory/tool company: ${company} (${website})`);
        return false;
      }
    }
    
    // If we have sector keywords, check for minimum relevance
    // Only reject if the company seems clearly from a different industry
    // AND the industry field is populated with something unrelated
    if (industry && sectorKeywords.length > 0) {
      const hasRelevance = sectorKeywords.some((kw: string) => 
        company.includes(kw) || industry.includes(kw) || website.includes(kw)
      );
      // Also check broad industry match
      const broadIndustryMatch = industries.some((ind: string) => 
        industry.includes(ind.toLowerCase()) || ind.toLowerCase().includes(industry)
      );
      
      // Only filter if both industry is populated AND clearly mismatched
      if (!hasRelevance && !broadIndustryMatch && industry.length > 3) {
        // Check if it's a known off-topic tech company
        const techCompanies = ["saleshunter", "zoho", "salesforce", "hubspot", "pipedrive", "microsoft", "google", "amazon"];
        if (techCompanies.some(tc => company.includes(tc))) {
          console.log(`[lead-search] Filtered off-topic tech company: ${company} (industry: ${industry})`);
          return false;
        }
      }
    }
    
    return true;
  });
}

// ─── Deduplicate phone/email within the same company ───
function deduplicateWithinCompany(contacts: SearchLead[]): SearchLead[] {
  const companyGroups = new Map<string, SearchLead[]>();
  for (const c of contacts) {
    const key = (c.company || c.organization_name || "").toLowerCase().trim();
    if (!key) continue;
    if (!companyGroups.has(key)) companyGroups.set(key, []);
    companyGroups.get(key)!.push(c);
  }

  for (const [_, group] of companyGroups) {
    if (group.length < 2) continue;

    const phoneCounts = new Map<string, number>();
    for (const c of group) {
      const phone = (c.phone || "").replace(/\D/g, "");
      if (phone.length >= 8) {
        phoneCounts.set(phone, (phoneCounts.get(phone) || 0) + 1);
      }
    }
    for (const [phone, count] of phoneCounts) {
      if (count >= 2) {
        console.log(`[lead-search] Clearing shared company phone ${phone} from ${count} contacts`);
        for (const c of group) {
          if ((c.phone || "").replace(/\D/g, "") === phone) {
            c.company_phone = c.phone;
            c.phone = "";
          }
        }
      }
    }

    const emailCounts = new Map<string, number>();
    for (const c of group) {
      const email = (c.email || "").toLowerCase().trim();
      if (email) emailCounts.set(email, (emailCounts.get(email) || 0) + 1);
    }
    for (const [email, count] of emailCounts) {
      if (count >= 2) {
        console.log(`[lead-search] Clearing shared company email ${email} from ${count} contacts`);
        for (const c of group) {
          if ((c.email || "").toLowerCase().trim() === email) {
            c.company_email = c.email;
            c.email = "";
          }
        }
      }
    }
  }

  return contacts;
}

// ─── Firecrawl Search ───
async function searchFirecrawl(apiKey: string, config: RunConfig, isSiteMode: boolean): Promise<SearchLead[]> {
  const parts: string[] = [];
  
  if (config.company?.industries?.length) parts.push(config.company.industries.join(" "));
  if (config.company?.names?.length) parts.push(config.company.names.join(" "));
  
  if (config.persona?.titles?.length) parts.push(config.persona.titles.join(" "));
  if (config.persona?.seniorities?.length) {
    const seniorityLabels: Record<string, string> = {
      owner: "dono proprietário", founder: "fundador", c_suite: "CEO diretor",
      vp: "vice-presidente", director: "diretor", manager: "gerente",
    };
    const labels = config.persona.seniorities
      .map((s: string) => seniorityLabels[s] || s)
      .join(" ");
    parts.push(labels);
  }
  
  if (config.location?.person_locations?.length) parts.push(config.location.person_locations.join(" "));
  if (config.location?.org_locations?.length && !config.location?.person_locations?.length) {
    parts.push(config.location.org_locations.join(" "));
  }
  
  if (config.persona?.keywords?.length) parts.push(config.persona.keywords.join(" "));
  if (config.query) parts.push(config.query);

  let query = parts.join(" ") || "contatos comerciais empresas";
  query += " contato telefone email empresa";

  if (isSiteMode && config.advanced?.site_domain) {
    query = `site:${config.advanced.site_domain} ${query}`;
  }

  // Mesmo teto de executeSearch (quem chama já cortou; aqui é a última porta antes do provedor).
  const limit = Math.min(FIRECRAWL_MAX_RESULTS, clampPerPage(config.volume?.per_page, 10));

  const industry = config.company?.industries?.join(", ") || "empresas";
  const location = config.location?.person_locations?.join(", ") || config.location?.org_locations?.join(", ") || "";
  const extractPrompt = `Extraia APENAS contatos REAIS de pessoas que trabalham em ${industry}${location ? ` na região de ${location}` : ""}.

REGRAS OBRIGATÓRIAS:
- Extraia SOMENTE dados que estão EXPLICITAMENTE escritos na página
- NÃO INVENTE nomes, telefones, emails ou empresas
- Se o dado não existe na página, deixe o campo VAZIO (string vazia "")
- NÃO use nomes genéricos como "João da Silva", "Maria Oliveira", "Fulano de Tal"
- NÃO use telefones sequenciais como 1234-5678, 8765-4321, 9876-5432
- NÃO use telefones com dígitos repetidos como 8888-8888, 9999-9999
- Se a página mostra apenas o telefone da empresa (fixo), coloque no campo phone
- Se encontrar um WhatsApp ou celular específico, coloque no campo phone
- Prefira números de celular (com 9° dígito) quando disponíveis
- Ignore políticos, órgãos públicos e resultados que não sejam empresas do setor ${industry}

Para cada contato extraia: nome completo REAL, telefone REAL (com DDD), email REAL, nome da empresa, cidade, cargo/título, site, instagram, linkedin.`;

  console.log("[lead-search] Firecrawl query:", query);

  const resp = await fetch("https://api.firecrawl.dev/v1/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query,
      limit,
      lang: "pt-br",
      country: config.location?.country || "BR",
      scrapeOptions: {
        formats: ["extract"],
        extract: {
          schema: {
            type: "object",
            properties: {
              contacts: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "Nome completo da pessoa" },
                    phone: { type: "string", description: "Telefone com DDD" },
                    email: { type: "string", description: "Email de contato" },
                    company: { type: "string", description: "Nome da empresa" },
                    city: { type: "string", description: "Cidade" },
                    title: { type: "string", description: "Cargo ou função" },
                    website: { type: "string", description: "Site da empresa" },
                    instagram: { type: "string", description: "Instagram da empresa ou pessoa" },
                    linkedin_url: { type: "string", description: "URL do LinkedIn" },
                    company_description: { type: "string", description: "Breve descrição da empresa" },
                  },
                },
              },
            },
          },
          prompt: extractPrompt,
        },
      },
    }),
  });

  const data = await resp.json();
  if (!resp.ok) {
    console.error("[lead-search] Firecrawl response:", JSON.stringify(data));
    throw new Error(`Firecrawl error ${resp.status}: ${JSON.stringify(data)}`);
  }

  const results = data.data || [];
  const contacts: SearchLead[] = [];
  for (const r of results) {
    const extract = r.extract || r.json || r.data?.json || {};
    const extracted = extract.contacts || [];
    contacts.push(...extracted);
  }
  
  const validContacts = contacts.filter((c) => {
    const name = (c.name || "").trim().toLowerCase();
    if (!name || name.length < 3) return false;
    if (/cadastr|grátis|gratuito|login|sign.?up|registr|inscreva/i.test(name)) return false;
    
    if (isGenericFakeName(c.name || "")) {
      console.log(`[lead-search] Filtered hallucinated name: ${c.name}`);
      return false;
    }
    
    const company = (c.company || "").trim().toLowerCase();
    if (!company || company.length < 2) return false;
    if (/cadastr|grátis|gratuito|exemplo|example/i.test(company)) return false;
    if (/^metalúrgica (xyz|abc|exemplo|silva|test)/i.test(company)) {
      console.log(`[lead-search] Filtered hallucinated company: ${c.company}`);
      return false;
    }
    
    const phone = (c.phone || "").trim();
    if (phone) {
      const digits = phone.replace(/\D/g, "");
      const isFake = 
        /[x*]{3,}/i.test(phone) ||
        /cadastr|grátis/i.test(phone) ||
        digits.length < 8 ||
        isPlaceholderNumber(digits);
      if (isFake) {
        console.log(`[lead-search] Filtered fake phone: ${phone}`);
        c.phone = "";
      }
    }
    
    const email = (c.email || "").trim();
    if (email && (/\*{2,}/.test(email) || /cadastr|grátis|exemplo|example/i.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      c.email = "";
    }
    
    return true;
  });
  
  console.log(`[lead-search] Firecrawl extracted ${contacts.length} contacts, ${validContacts.length} valid after filtering, from ${results.length} pages`);
  return validContacts;
}

// ─── Detect placeholder/fake phone numbers ───
function isPlaceholderNumber(digits: string): boolean {
  let local = digits;
  if (local.startsWith("55") && local.length > 11) local = local.slice(2);
  
  const sub = local.length === 11 ? local.slice(3) : local.slice(2);
  
  if (/^1234|^2345|^3456|^4567|^5678|^6789|^7890/.test(sub)) return true;
  if (/^9876|^8765|^7654|^6543|^5432|^4321/.test(sub)) return true;
  if (/^(\d)\1{5,}$/.test(sub)) return true;
  
  const digitCounts = new Map<string, number>();
  for (const d of sub) digitCounts.set(d, (digitCounts.get(d) || 0) + 1);
  const maxRepeat = Math.max(...digitCounts.values());
  if (maxRepeat >= 6 && sub.length <= 8) return true;
  
  if (/^(0000|9999|1111|0101|1010)/.test(sub)) return true;
  
  if (["12345678", "87654321", "98765432", "11111111", "22222222", "33333333", 
       "44444444", "55555555", "66666666", "77777777", "88888888", "99999999",
       "00000000", "11112222", "33334444"].includes(sub)) return true;
  
  return false;
}

// ─── Detect generic/fake names commonly hallucinated by LLMs ───
function isGenericFakeName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  const fakeNames = [
    "joão da silva", "joao da silva", "maria oliveira", "josé santos", "jose santos",
    "ana souza", "carlos pereira", "pedro almeida", "fulano de tal", "ciclano",
    "beltrano", "john doe", "jane doe", "nome completo", "nome do contato",
    "não informado", "nao informado", "desconhecido", "n/a", "teste",
  ];
  return fakeNames.some(f => lower === f || lower.startsWith(f));
}

// ─── Merge batch duplicates ───
const MERGE_FIELDS = ["name", "email", "phone", "title", "company", "city", "linkedin_url"] as const;

function mergeBatchDuplicates(contacts: SearchLead[]): SearchLead[] {
  const map = new Map<string, SearchLead>();
  for (const c of contacts) {
    const phone = c.phone ? c.phone.replace(/\D/g, "") : "";
    const profile = (c.linkedin_url || c.instagram || c.facebook || "").toLowerCase().replace(/\/+$/, "");
    const key = phone || profile || `${(c.name || "").toLowerCase()}|${(c.company || "").toLowerCase()}`;
    if (!key || key === "|") { map.set(Math.random().toString(), c); continue; }
    if (map.has(key)) {
      const existing = map.get(key)!;
      for (const field of MERGE_FIELDS) {
        if (!existing[field] && c[field]) existing[field] = c[field];
      }
    } else {
      map.set(key, { ...c });
    }
  }
  return Array.from(map.values());
}
