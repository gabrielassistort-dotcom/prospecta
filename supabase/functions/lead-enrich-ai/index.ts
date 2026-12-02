import { autoWarm } from "../_shared/nina_auto.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { activeProviders } from "../_shared/providers/core.ts";
import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { enabledProviderKey } from "../_shared/providers/core.ts";
import { PLACES_SEARCH_URL, placesHeaders } from "../_shared/providers/google_maps.ts";
import { apolloPhonePending } from "../_shared/providers/apollo.ts";
import { findPhoneWaterfall, newWaterfallState, PHONE_PROVIDERS } from "../_shared/providers/registry.ts";
import { meetsContactRequirements, meetsFollowers } from "../_shared/providers/filters.ts";
import { bumpIcpRemoved, bumpPhoneReport, searchAudience, splitBusinessProfiles, type PhoneReport } from "../_shared/b2c_profiles.ts";
import { instagramHandle, mapInstagramProfile, runActor } from "../_shared/providers/apify.ts";
import { recordUsage } from "../_shared/providers/core.ts";
import { PHONE_LOOKUP_MAX_USD, remainingBudget, spentLast24h, spentUsd } from "../_shared/spend_cap.ts";
import { cnpjFromText, fetchCnpj, type Decisor } from "../_shared/providers/brasilapi.ts";

// ── Tipos locais: só os campos que esta função lê ou grava ──

// lead_searches.config (JSON livre gravado pelo front).
interface SearchConfig {
  enrichment?: { instagram_profiles?: boolean; phone_waterfall?: boolean; phone_share?: unknown };
  contact_requirements?: { require_phone?: boolean; require_email?: boolean };
  social?: { min_followers?: unknown };
  location?: { person_locations?: string[]; org_locations?: string[]; country?: string };
  company?: { industries?: string[] };
  query?: string;
  [k: string]: unknown;
}

interface LeadSearchRow {
  id: string;
  config: SearchConfig | null;
  result_data: unknown;
  enrich_run_id: string | null;
  contacts_enriched: number | null;
  target_list_id: string | null;
  source: string | null;
  audience?: string | null;
  // Início da execução (executeSearch grava) e criação: base do teto de gasto da execução.
  started_at?: string | null;
  created_at?: string | null;
}

// Item de lead_searches.result_data. Campos com "_" são marcas internas do enriquecimento.
interface Contact {
  name?: string;
  title?: string;
  seniority?: string;
  company?: string;
  organization_name?: string;
  industry?: string;
  city?: string;
  phone?: string;
  phone_source?: string;
  email?: string;
  website?: string;
  bio?: string;
  instagram?: string;
  facebook?: string;
  linkedin_url?: string;
  whatsapp_site?: string;
  cnpj?: string;
  revenue?: string | number;
  employees_count?: string | number;
  founding_year?: string | number;
  company_phone?: string;
  company_email?: string;
  company_description?: string;
  company_services?: string;
  company_address?: string;
  company_linkedin?: string;
  custom_fields?: Record<string, unknown>;
  ai_summary?: string;
  ai_tags?: string[];
  ai_score?: number;
  ai_insights?: string;
  _source?: string;
  _contact_id?: string;
  _lead_company_id?: string;
  _company_id?: string;
  _apollo_org_id?: string;
  _decisores?: Decisor[];
  _is_new?: boolean;
  _is_company_contact?: boolean;
  _wd_done?: boolean;
  _ig_done?: boolean;
  _site_scraped?: boolean;
  _phone_tried?: boolean;
  _phone_paid?: boolean;
  [k: string]: unknown;
}

interface EnrichRequest { searchId?: string; fixStatus?: boolean; step?: string; cursor?: number; runId?: string }

interface ExistingContactRow { id: string; custom_fields: Record<string, unknown> | null; phone: string | null }

interface ContactUpdate {
  custom_fields: Record<string, unknown>;
  updated_at: string;
  phone?: string;
  lead_company_id?: string;
  company_id?: string;
}

// Item do apify~instagram-profile-scraper (o resto vai inteiro para mapInstagramProfile).
interface IgProfileItem { username?: unknown; [k: string]: unknown }

// Firecrawl /v1/scrape com formats: ["extract"].
interface SiteExtract {
  description?: string;
  services?: string;
  phone?: string;
  email?: string;
  address?: string;
  instagram?: string;
  facebook?: string;
  whatsapp?: string;
  employees_approx?: string;
  founding_year?: string;
  cnpj?: string;
}
interface FirecrawlScrapeResponse { data?: { extract?: SiteExtract | null }; extract?: SiteExtract | null }

// Firecrawl /v1/search com scrapeOptions.extract.
interface FirecrawlCandidate {
  company?: string;
  website?: string;
  email?: string;
  phone?: string;
  city?: string;
  company_description?: string;
  instagram?: string;
  linkedin_url?: string;
  cnpj?: string;
}
interface FirecrawlExtract { contacts?: unknown }
interface FirecrawlSearchPage { url?: string; extract?: FirecrawlExtract; json?: FirecrawlExtract; data?: { json?: FirecrawlExtract } }
interface FirecrawlSearchResponse { data?: FirecrawlSearchPage[] }
interface FirecrawlFallback {
  website: string;
  email: string;
  phone: string;
  city: string;
  company_description: string;
  instagram: string;
  linkedin_url: string;
  cnpj?: string;
}

// Google Places (New) places:searchText.
interface Place {
  displayName?: { text?: string };
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  formattedAddress?: string;
}
interface PlacesSearchResponse { places?: Place[] }

// Resposta da IA (gateway compatível com OpenAI).
interface AISummary { summary?: string; tags?: string[]; relevance_score?: number; insights?: string }
interface ChatCompletionResponse {
  choices?: { message?: { content?: string; tool_calls?: { function?: { arguments?: string } }[] } }[];
}


// Each invocation handles ONE step, then chains to the next.
// Steps: website_discovery → instagram_profiles → firecrawl → phone_waterfall → persist_companies → create_company_contacts → ai_summaries → update_contacts → done
const STEP_ORDER = ["website_discovery", "instagram_profiles", "firecrawl", "phone_waterfall", "persist_companies", "create_company_contacts", "ai_summaries", "update_contacts"];
// Perfil do Instagram (bio, link, telefone e e-mail grátis): até 20 perfis por execução do ator,
// até 200 por busca (~US$ 0,52) e no máximo US$ 0,50 por execução.
const IG_PROFILE_ACTOR = "apify~instagram-profile-scraper";
const IG_PROFILE_BATCH = 20;
const IG_PROFILE_MAX_PER_SEARCH = 200;
const IG_PROFILE_MAX_USD = 0.5;
const IG_PROFILE_BUDGET_MS = 45_000;
const DEADLINE_MS = 110_000; // 110s safe margin (runtime kills at ~150s)
const FETCH_TIMEOUT_MS = 25_000; // 25s per external call

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const lovableKey = Deno.env.get("LOVABLE_API_KEY");
  const supabase = createClient(supabaseUrl, supabaseKey);

  const caller = await requireUserOrService(req, supabase);
  if (!caller.ok) return jsonResp({ success: false, error: caller.message }, caller.status);

  // Chaves do cofre (Configurações › Integrações), só dos provedores conectados e ligados.
  const vault = serviceClient();
  const firecrawlKey = (await enabledProviderKey(vault, "firecrawl")) || undefined;
  const googleMapsKey = (await enabledProviderKey(vault, "google_maps")) || undefined;


  const startedAt = Date.now();
  const timeRemaining = () => DEADLINE_MS - (Date.now() - startedAt);
  const isTimedOut = () => timeRemaining() < 5_000; // 5s guard
  const hasTimeForExternalCall = () => timeRemaining() > FETCH_TIMEOUT_MS + 5_000;

  try {
    const body = (await req.json()) as EnrichRequest;
    const { searchId, fixStatus, step: requestedStep, cursor: requestedCursor, runId: requestedRunId } = body;

    // Quick fix endpoint
    if (fixStatus && searchId) {
      await supabase.from("lead_searches").update({ 
        status: "completed", enrich_step: null, enrich_cursor: 0, enrich_run_id: null 
      }).eq("id", searchId);
      return jsonResp({ success: true, fixed: true });
    }

    if (!searchId) return jsonResp({ success: false, error: "searchId is required" }, 400);

    const { data: searchRow, error: searchErr } = await supabase
      .from("lead_searches").select("*").eq("id", searchId).single();
    const search: LeadSearchRow | null = searchRow;
    if (searchErr || !search) return jsonResp({ success: false, error: "Search not found" }, 404);

    // Determine step and run_id
    const runId = requestedRunId || crypto.randomUUID();
    const currentStep = requestedStep || "website_discovery";
    const cursor = requestedCursor || 0;

    // Check for stale run — if another run is active, abort
    if (search.enrich_run_id && search.enrich_run_id !== runId && requestedRunId) {
      console.log(`[lead-enrich] Aborting stale run ${runId}, active: ${search.enrich_run_id}`);
      return jsonResp({ success: false, error: "Another run is active" });
    }

    const contacts: Contact[] = Array.isArray(search.result_data) ? [...search.result_data] : [];
    if (contacts.length === 0) return jsonResp({ success: true, enriched: 0 });

    // Update status + heartbeat
    await supabase.from("lead_searches").update({
      status: "enriching",
      enrich_step: currentStep,
      enrich_cursor: cursor,
      enrich_run_id: runId,
      enrich_heartbeat: new Date().toISOString(),
    }).eq("id", searchId);

    console.log(`[lead-enrich] Step: ${currentStep}, cursor: ${cursor}, contacts: ${contacts.length}, runId: ${runId.slice(0, 8)}`);

    let enrichedCount = search.contacts_enriched || 0;
    let nextStep: string | null = null;
    let nextCursor = 0;

    // Helper to chain immediately (saves checkpoint + fires next invocation)
    const chainNow = async (step: string, cur: number, reason: string) => {
      const cleanContacts = cleanInternalFlags(contacts);
      await supabase.from("lead_searches").update({
        result_data: cleanContacts,
        contacts_found: cleanContacts.length,
        contacts_enriched: enrichedCount,
        enrich_step: step,
        enrich_cursor: cur,
        enrich_heartbeat: new Date().toISOString(),
      }).eq("id", searchId);

      // Cooldown before re-chain when rate-limited, to avoid hot-loop invocations
      if (reason.includes("429") || reason.includes("rate-limit")) {
        const targetCooldown = reason.includes("apollo-429-persistent") ? 45_000 : 15_000;
        const cooldownMs = Math.min(targetCooldown, Math.max(0, timeRemaining() - 8_000));
        if (cooldownMs > 0) {
          console.log(`[lead-enrich] Rate-limit cooldown ${Math.round(cooldownMs / 1000)}s before chain`);
          await new Promise((resolve) => setTimeout(resolve, cooldownMs));
        }
      }

      console.log(`[lead-enrich] Chaining → ${step} cursor=${cur} (${reason}, elapsed ${Math.round((Date.now() - startedAt) / 1000)}s)`);
      fetch(`${supabaseUrl}/functions/v1/lead-enrich-ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
        body: JSON.stringify({ searchId, step, cursor: cur, runId }),
      }).catch((e) => console.error("[lead-enrich] Chain error:", e));
      return jsonResp({ success: true, step: currentStep, nextStep: step, nextCursor: cur, enriched: enrichedCount });
    };

    // ═══════════════════════════════════════════════════════════
    // STEP: website_discovery — Firecrawl search by company (fallback path)
    // ═══════════════════════════════════════════════════════════
    if (currentStep === "website_discovery") {
      if (firecrawlKey || googleMapsKey) {
        const isSocialMedia = (url: string) => {
          if (!url) return false;
          const lower = url.toLowerCase();
          return /instagram\.com|facebook\.com|linkedin\.com|twitter\.com|x\.com/i.test(lower);
        };
        // _wd_done marca quem já passou por aqui: a lista encolhe entre invocações,
        // então o cursor é sempre 0 sobre quem falta (corrige o pulo de contatos da issue #6).
        const pending = contacts.filter((c) =>
          !c._wd_done && (!c.website || isSocialMedia(c.website) || !c.company_phone) && (c.company || c.organization_name)
        );
        const BATCH = 3;
        const start = 0;
        const end = Math.min(start + BATCH, pending.length);
        console.log(`[lead-enrich] Step website_discovery: ${start}-${end} of ${pending.length}`);

        for (let idx = start; idx < end; idx++) {
          if (isTimedOut() || !hasTimeForExternalCall()) {
            return await chainNow("website_discovery", idx, "deadline");
          }

          const c = pending[idx];
          try {
            // ── Fonte 1 (primária): Google Maps / Places — ótima para negócios locais
            // (restaurantes, lojas etc.) que vivem no Google Meu Negócio sem site forte.
            if (googleMapsKey) {
              try {
                const gm = await fetchWithTimeout(
                  () => discoverCompanyDataViaGoogleMaps(googleMapsKey, c, search.config),
                  FETCH_TIMEOUT_MS,
                );
                if (gm) {
                  if (gm.phone && !c.company_phone) c.company_phone = gm.phone;
                  // Telefone do Google é candidato a WhatsApp (validado no Evolution na conversão)
                  if (gm.phone && !c.whatsapp_site) c.whatsapp_site = gm.phone;
                  if (gm.website && (!c.website || isSocialMedia(c.website))) c.website = cleanWebsiteUrl(gm.website);
                  if (gm.instagram && !c.instagram) c.instagram = gm.instagram;
                  if (gm.facebook && !c.facebook) c.facebook = gm.facebook;
                  if (gm.address && !c.company_address) c.company_address = gm.address;
                  if (gm.phone || gm.website || gm.instagram) enrichedCount++;
                }
              } catch (e) {
                console.warn(`[lead-enrich] google maps error:`, e instanceof Error ? e.message : e);
              }
            }

            // ── Fonte 2 (fallback): Firecrawl search — descobre site oficial quando existir
            if (firecrawlKey && (!c.website || isSocialMedia(c.website))) {
              const fallback = await discoverCompanyDataViaFirecrawl(firecrawlKey, c, search.config);
              if (fallback) {
                if (!c.website && fallback.website) c.website = cleanWebsiteUrl(fallback.website);
                if (fallback.email && !c.company_email) c.company_email = fallback.email;
                // NEVER copy company phone to personal phone field
                if (fallback.phone && !c.company_phone) c.company_phone = fallback.phone;
                if (!c.city && fallback.city) c.city = fallback.city;
                if (!c.company_description && fallback.company_description) c.company_description = fallback.company_description;
                if (!c.instagram && fallback.instagram) c.instagram = fallback.instagram;
                if (!c.linkedin_url && fallback.linkedin_url && !isCompanyLinkedIn(fallback.linkedin_url)) c.linkedin_url = fallback.linkedin_url;
                if (fallback.linkedin_url && isCompanyLinkedIn(fallback.linkedin_url) && !c.company_linkedin) c.company_linkedin = fallback.linkedin_url;
                if (fallback.cnpj && !c.cnpj) c.cnpj = fallback.cnpj;
                if (fallback.website) enrichedCount++;
              }
            }
          } catch (e) {
            console.warn(`[lead-enrich] website_discovery error:`, e);
          } finally {
            c._wd_done = true;
          }
        }

        if (!nextStep && end < pending.length) { nextStep = "website_discovery"; nextCursor = 0; }
      }

      if (!nextStep) { nextStep = "instagram_profiles"; nextCursor = 0; }
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: instagram_profiles — quem veio de post, comentário ou público de concorrente chega
    // sem bio. O perfil traz bio, link externo e, às vezes, telefone e e-mail comerciais (grátis).
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "instagram_profiles") {
      const wants = search.config?.enrichment?.instagram_profiles !== false;
      const done = contacts.filter((c) => c._ig_done).length;
      const room = Math.max(0, IG_PROFILE_MAX_PER_SEARCH - done);
      const pending = wants
        ? contacts.filter((c) =>
            !c._ig_done && !c.bio && instagramHandle(c.instagram) &&
            (String(c._source || "").startsWith("instagram") || !c.phone)
          ).slice(0, Math.min(room, IG_PROFILE_BATCH))
        : [];
      const apifyKey = pending.length ? (await activeProviders(supabase)).find((p) => p.provider === "apify")?.key : undefined;
      console.log(`[lead-enrich] Step instagram_profiles: ${pending.length} perfis (apify ${apifyKey ? "ligado" : "desligado"})`);

      if (pending.length && apifyKey) {
        if (timeRemaining() < IG_PROFILE_BUDGET_MS + 10_000) return await chainNow("instagram_profiles", 0, "deadline");
        const handles = [...new Set(pending.map((c) => instagramHandle(c.instagram)!))];
        try {
          const items: IgProfileItem[] = await runActor(apifyKey, IG_PROFILE_ACTOR, { usernames: handles }, handles.length, IG_PROFILE_MAX_USD, IG_PROFILE_BUDGET_MS);
          await recordUsage(supabase, { provider: "apify", operation: "enrich_instagram_profiles", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:ig_profile" });
          const byHandle = new Map(items.filter((i) => i?.username).map((i): [string, IgProfileItem] => [String(i.username).toLowerCase(), i]));
          for (const c of pending) {
            const ig = mapInstagramProfile(byHandle.get(instagramHandle(c.instagram)!));
            if (!ig) continue;
            if (ig.bio) c.bio = ig.bio;
            if (ig.website && !c.website) c.website = ig.website;
            if (ig.email && !c.email) c.email = ig.email;
            // Telefone que a pessoa publicou no próprio perfil: é dela, não da empresa.
            if (ig.phone && !c.phone) { c.phone = ig.phone; c.phone_source = "instagram_bio"; }
            c.custom_fields = { ...(c.custom_fields || {}), ...(ig.followers != null ? { followers: ig.followers } : {}), ...(ig.is_business ? { is_business: true } : {}) };
            if (ig.bio || ig.phone || ig.email || ig.website) enrichedCount++;
          }
        } catch (e) {
          console.warn("[lead-enrich] instagram_profiles:", e instanceof Error ? e.message : e);
        }
      }
      for (const c of pending) c._ig_done = true;
      // Busca B2C: perfil comercial (is_business) é empresa, não pessoa. Não vira contato: o criado por esta busca
      // é apagado (sem mensagem enviada); o que já existia sai só da lista de destino. Conta em icp_removed.
      const businessDropped = await dropBusinessProfiles(supabase, search, contacts);
      if (businessDropped) console.log(`[lead-enrich] B2C: ${businessDropped} perfis comerciais descartados`);
      const more = wants && apifyKey && contacts.filter((c) => c._ig_done).length < IG_PROFILE_MAX_PER_SEARCH &&
        contacts.some((c) => !c._ig_done && !c.bio && instagramHandle(c.instagram) && (String(c._source || "").startsWith("instagram") || !c.phone));
      nextStep = more ? "instagram_profiles" : "firecrawl";
      nextCursor = 0;
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: firecrawl — Site discovery + scraping
    // With incremental checkpoint per site
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "firecrawl") {
      if (firecrawlKey) {
        const isSocialMedia = (url: string) => {
          const lower = url.toLowerCase();
          return /instagram\.com|facebook\.com|linkedin\.com|twitter\.com|x\.com/i.test(lower);
        };
        const withWebsite = contacts.filter((c) => c.website && !c._site_scraped && !isSocialMedia(c.website));
        const uniqueSites = [...new Set(withWebsite.map((c) => c.website as string))];
        const BATCH = 3;
        const start = cursor;
        const end = Math.min(start + BATCH, uniqueSites.length);
        console.log(`[lead-enrich] Step firecrawl: ${start}-${end} of ${uniqueSites.length} sites`);

        for (let idx = start; idx < end; idx++) {
          // Check deadline BEFORE each site scrape (incremental checkpoint)
          if (isTimedOut() || !hasTimeForExternalCall()) {
            return await chainNow("firecrawl", idx, "deadline-before-site");
          }
          const website = uniqueSites[idx];
          try {
            const extraData = await fetchWithTimeout(
              () => scrapeCompanyWebsite(firecrawlKey, website),
              FETCH_TIMEOUT_MS
            );
            if (extraData) {
              for (const c of contacts) {
                if (c.website === website) {
                  c.company_description = extraData.description || c.company_description || "";
                  c.company_services = extraData.services || c.company_services || "";
                  c.company_address = extraData.address || c.company_address || "";
                  if (extraData.phone) c.company_phone = extraData.phone;
                  if (extraData.email) c.company_email = extraData.email;
                  if (!c.instagram && extraData.instagram) c.instagram = extraData.instagram;
                  if (!c.facebook && extraData.facebook) c.facebook = extraData.facebook;
                  if (extraData.whatsapp) c.whatsapp_site = extraData.whatsapp;
                  if (extraData.founding_year) c.founding_year = c.founding_year || extraData.founding_year;
                  if (extraData.employees_approx) c.employees_count = c.employees_count || extraData.employees_approx;
                  if (extraData.cnpj && !c.cnpj) c.cnpj = extraData.cnpj;
                  c._site_scraped = true;
                }
              }
            }
          } catch (e) {
            console.warn(`[lead-enrich] Scrape error for ${website}, skipping:`, e instanceof Error ? e.message : e);
            // Mark as scraped to avoid retrying forever
            for (const c of contacts) {
              if (c.website === website) c._site_scraped = true;
            }
          }
        }
        if (!nextStep && end < uniqueSites.length) { nextStep = "firecrawl"; nextCursor = end; }
      }
      if (!nextStep) { nextStep = "phone_waterfall"; nextCursor = 0; }
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: phone_waterfall — bio primeiro (grátis), depois os provedores
    // ligados em Integrações, na ordem de phone_priority. Para no primeiro que acha.
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "phone_waterfall") {
      const enrichCfg: NonNullable<SearchConfig["enrichment"]> = search.config?.enrichment || {};
      const wantsPhone = enrichCfg.phone_waterfall !== false;
      const share = typeof enrichCfg.phone_share === "number" ? Math.min(1, Math.max(0, enrichCfg.phone_share)) : 1;
      // phone_share limita só os provedores pagos; a bio é lida de todo mundo.
      const paidCap = Math.ceil(contacts.length * share);
      let paidUsed = contacts.filter((c) => c._phone_paid).length;
      // Quem já tem celular pedido ao Apollo (chega pela apollo-phone-webhook) não passa pela cascata paga de novo.
      const pending = wantsPhone ? contacts.filter((c) => !c._phone_tried && !c.phone && !c.whatsapp_site && !apolloPhonePending(c)) : [];
      const providers = pending.length ? await activeProviders(supabase) : [];
      const state = newWaterfallState();
      // Teto de gasto: o que sobra da execução (desde o início da busca) e do dia. Cada contato pago reserva
      // o pior caso da cascata; sem folga para ele, só a bio (grátis). Sem conseguir ler o gasto, também só a bio.
      let budget = 0;
      if (pending.length && providers.length) {
        try {
          const since = search.started_at || search.created_at || new Date(Date.now() - 24 * 3600_000).toISOString();
          const [run, day] = await Promise.all([spentUsd(supabase, since, searchId), spentLast24h(supabase)]);
          budget = remainingBudget(run, day);
        } catch (e) {
          console.warn("[lead-enrich] gasto:", e instanceof Error ? e.message : e);
        }
        if (budget < PHONE_LOOKUP_MAX_USD) console.warn(`[lead-enrich] teto de gasto: cascata paga parada (sobra US$ ${budget.toFixed(2)})`);
      }
      const BATCH = 5;
      const end = Math.min(BATCH, pending.length);
      console.log(`[lead-enrich] Step phone_waterfall: ${end} of ${pending.length} (providers: ${providers.map((p) => p.provider).join(",") || "nenhum"}, pagos ${paidUsed}/${paidCap})`);
      // Por que a cascata paga não rodou: sem isso a busca termina sem telefone e sem dizer o motivo.
      const phoneNote = !pending.length ? null
        : !providers.some((p) => PHONE_PROVIDERS.includes(p.provider)) ? "Nenhuma fonte de telefone ligada em Configurações › Integrações (Crustdata, Lusha ou People Data Labs). Só o número publicado na bio foi lido."
        : budget < PHONE_LOOKUP_MAX_USD ? "Teto de gasto atingido: a busca de telefone paga parou. Só o número publicado na bio foi lido."
        : null;
      const phone: PhoneReport = { found: 0, note: phoneNote };
      const savePhone = async () => {
        phone.lookups = state.lookups;
        if (state.errors.size) phone.note = [...state.errors].map(([p, msg]) => `${p}: ${msg}`).join(" · ");
        if (!phone.lookups && !phone.found && !phone.note) return;
        const { data: cur } = await supabase.from("lead_searches").select("source_reports").eq("id", searchId).maybeSingle();
        const { error } = await supabase.from("lead_searches")
          .update({ source_reports: bumpPhoneReport(cur?.source_reports, phone, String(search.source || "")) }).eq("id", searchId);
        if (error) console.warn("[lead-enrich] falha ao gravar o relatório de telefone:", error.message);
      };

      for (let idx = 0; idx < end; idx++) {
        if (isTimedOut() || !hasTimeForExternalCall()) {
          await savePhone();
          return await chainNow("phone_waterfall", 0, "deadline");
        }
        const c = pending[idx];
        try {
          const found = await findPhoneWaterfall(supabase, providers, c, searchId, state, paidUsed < paidCap && budget >= PHONE_LOOKUP_MAX_USD);
          if (found.paidTried) { c._phone_paid = true; paidUsed++; budget -= PHONE_LOOKUP_MAX_USD; }
          if (found.phone) {
            c.phone = found.phone;
            c.phone_source = found.provider;
            enrichedCount++;
            phone.found!++;
          }
          if (found.email && !c.email) c.email = found.email;
        } catch (e) {
          console.warn(`[lead-enrich] phone_waterfall error:`, e instanceof Error ? e.message : e);
        } finally {
          c._phone_tried = true;
        }
      }
      await savePhone();
      if (!nextStep && end < pending.length) { nextStep = "phone_waterfall"; nextCursor = 0; }
      if (!nextStep) { nextStep = "persist_companies"; nextCursor = 0; }
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: persist_companies
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "persist_companies") {
      const companyMap = new Map<string, Contact[]>();
      for (const c of contacts) {
        const key = (c.company || c.organization_name || "").toLowerCase().trim();
        if (!key || key.length < 2) continue;
        if (!companyMap.has(key)) companyMap.set(key, []);
        companyMap.get(key)!.push(c);
      }
      const companyKeys = [...companyMap.keys()];
      const BATCH = 10;
      const start = cursor;
      const end = Math.min(start + BATCH, companyKeys.length);
      console.log(`[lead-enrich] Step persist_companies: ${start}-${end} of ${companyKeys.length}`);
      // BrasilAPI limitou (429): para de consultar nesta execução, a empresa entra sem dados da Receita.
      let receitaBlocked = false;

      for (let idx = start; idx < end; idx++) {
        // Consulta à Receita leva até 10 s: só começa empresa nova com folga.
        if (isTimedOut() || timeRemaining() < 20_000) {
          return await chainNow("persist_companies", idx, "deadline");
        }
        const key = companyKeys[idx];
        const companyContacts = companyMap.get(key)!;
        const ref = companyContacts[0];
        const domain = extractDomainFromWebsite(ref.website) || extractDomainFromEmail(ref.email) || null;

        let existingCompany: { id: string } | null = null;
        if (domain) {
          const { data } = await supabase.from("lead_companies").select("id").eq("search_id", searchId).eq("domain", domain).limit(1).maybeSingle();
          existingCompany = data;
        }
        if (!existingCompany) {
          const { data } = await supabase.from("lead_companies").select("id").eq("search_id", searchId).ilike("name", ref.company || ref.organization_name || "").limit(1).maybeSingle();
          existingCompany = data;
        }

        const companyData = {
          search_id: searchId, name: ref.company || ref.organization_name || "",
          domain: domain || "", website: ref.website || "", city: ref.city || "",
          industry: ref.industry || "", description: ref.company_description || "",
          services: ref.company_services || "", linkedin_url: ref.company_linkedin || "",
          instagram: ref.instagram || "", facebook: ref.facebook || "",
          phone: ref.company_phone || "", email: ref.company_email || "",
          whatsapp: ref.whatsapp_site || "", address: ref.company_address || "",
          revenue: ref.revenue || "", employees_count: ref.employees_count || "",
          founding_year: ref.founding_year || "", apollo_org_id: ref._apollo_org_id || "",
          updated_at: new Date().toISOString(),
        };

        // Empresa global (uma por CNPJ, senão por domínio, senão por nome + cidade).
        const cnpj = cnpjFromText(ref.cnpj, ref.company_description, ref.company_services, ref.company_address);
        let receita: Awaited<ReturnType<typeof fetchCnpj>> | null = null;
        if (cnpj && !receitaBlocked) {
          receita = await fetchCnpj(cnpj);
          if (!receita.ok && receita.reason === "rate_limited") receitaBlocked = true;
        }
        const rf = receita?.ok ? receita.company : null;
        const { data: globalId, error: upErr } = await supabase.rpc("upsert_company", {
          p: {
            name: companyData.name || rf?.name || "",
            cnpj: cnpj || "",
            domain: domain || "",
            website: companyData.website,
            city: companyData.city || rf?.city || "",
            state: rf?.state || "",
            industry: companyData.industry || rf?.industry || "",
            employees_range: String(companyData.employees_count || rf?.employees_range || ""),
            revenue: companyData.revenue,
            phone: companyData.phone || rf?.phone || "",
            email: companyData.email || rf?.email || "",
            linkedin_url: companyData.linkedin_url,
            instagram: companyData.instagram,
            ai_summary: String(ref.company_description || "").slice(0, 500),
            ...(rf ? { receita: { razao_social: rf.legal_name, cnae: rf.cnae, cnae_descricao: rf.industry, porte: rf.employees_range, situacao: rf.status, uf: rf.state, municipio: rf.city, qsa: rf.qsa, consultado_em: new Date().toISOString() } } : {}),
          },
        });
        if (upErr) console.warn("[lead-enrich] upsert_company:", upErr.message);
        const companyGlobalId = typeof globalId === "string" ? globalId : null;
        if (companyGlobalId) (companyData as Record<string, unknown>).company_id = companyGlobalId;

        let companyId: string;
        if (existingCompany) {
          await supabase.from("lead_companies").update(companyData).eq("id", existingCompany.id);
          companyId = existingCompany.id;
        } else {
          const { data: inserted } = await supabase.from("lead_companies").insert(companyData).select("id").single();
          companyId = inserted?.id || "";
        }
        if (companyId) {
          for (const c of companyContacts) c._lead_company_id = companyId;
        }
        // Sócios da Receita: o contato-geral-de-empresa leva os nomes para o SDR achar quem decide.
        if (rf?.qsa?.length) {
          for (const c of companyContacts) c._decisores = rf.qsa;
        }
        if (companyGlobalId) {
          for (const c of companyContacts) c._company_id = companyGlobalId;
          const ids = companyContacts.map((c) => c._contact_id).filter(Boolean);
          if (ids.length) await supabase.from("contacts").update({ company_id: companyGlobalId }).in("id", ids);
        }
      }
      if (!nextStep && end < companyKeys.length) { nextStep = "persist_companies"; nextCursor = end; }
      if (!nextStep) { nextStep = "create_company_contacts"; nextCursor = 0; }
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: create_company_contacts — Create "phantom" contacts for companies
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "create_company_contacts") {
      const companyMap = new Map<string, Contact[]>();
      for (const c of contacts) {
        const key = (c.company || c.organization_name || "").toLowerCase().trim();
        if (!key || key.length < 2) continue;
        if (!companyMap.has(key)) companyMap.set(key, []);
        companyMap.get(key)!.push(c);
      }

      const companyKeys = [...companyMap.keys()];
      console.log(`[lead-enrich] Step create_company_contacts: processing ${companyKeys.length} companies`);

      const existingCompanyContactNames = new Set(
        contacts.filter((c) => c._is_company_contact).map((c) => (c.company || "").toLowerCase().trim())
      );

      for (const key of companyKeys) {
        if (isTimedOut()) {
          return await chainNow("create_company_contacts", 0, "deadline");
        }

        // Skip if company contact already exists
        if (existingCompanyContactNames.has(key)) continue;

        const companyContacts = companyMap.get(key)!;
        const ref = companyContacts[0];

        // Only create company contact if we have company_phone or company_email
        const hasCompanyPhone = ref.company_phone && ref.company_phone.trim().length > 0;
        const hasCompanyEmail = ref.company_email && ref.company_email.trim().length > 0;

        if (!hasCompanyPhone && !hasCompanyEmail) continue;

        // Create phantom contact representing the company
        const companyContact = {
          name: ref.company || ref.organization_name || "",
          company: ref.company || ref.organization_name || "",
          phone: hasCompanyPhone ? ref.company_phone : "",
          email: hasCompanyEmail ? ref.company_email : "",
          title: "Empresa", // Marker to identify it's a company contact
          city: ref.city || "",
          website: ref.website || "",
          revenue: ref.revenue || "",
          employees_count: ref.employees_count || "",
          industry: ref.industry || "",
          company_description: ref.company_description || "",
          company_services: ref.company_services || "",
          company_linkedin: ref.company_linkedin || "",
          instagram: ref.instagram || "",
          facebook: ref.facebook || "",
          linkedin_url: "",
          whatsapp_site: ref.whatsapp_site || "",
          company_address: ref.company_address || "",
          founding_year: ref.founding_year || "",
          company_phone: ref.company_phone || "",
          company_email: ref.company_email || "",
          _lead_company_id: ref._lead_company_id || "",
          _apollo_org_id: ref._apollo_org_id || "",
          _is_company_contact: true, // Flag to identify this is a company contact
          _company_id: ref._company_id || "",
          ...(ref._decisores?.length ? { _decisores: ref._decisores } : {}),
          _source: "company_contact",
        };

        contacts.push(companyContact);
        console.log(`[lead-enrich] Created company contact for: ${companyContact.name}`);
      }

      if (!nextStep) { nextStep = "ai_summaries"; nextCursor = 0; }
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: ai_summaries
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "ai_summaries") {
      if (lovableKey) {
        const AI_BATCH = 10;
        const start = cursor;
        const end = Math.min(start + AI_BATCH, contacts.length);
        console.log(`[lead-enrich] Step ai_summaries: ${start}-${end} of ${contacts.length}`);

        if (!hasTimeForExternalCall()) {
          return await chainNow("ai_summaries", start, "deadline");
        }

        const batch = contacts.slice(start, end);
        try {
          const summaries = await fetchWithTimeout(
            () => generateAISummaries(lovableKey, batch, search.config),
            FETCH_TIMEOUT_MS * 2 // AI can take longer
          );
          for (let j = 0; j < batch.length; j++) {
            const s = summaries[j];
            if (s) {
              batch[j].ai_summary = s.summary || "";
              batch[j].ai_tags = s.tags || [];
              batch[j].ai_score = s.relevance_score || 0;
              batch[j].ai_insights = s.insights || "";
              enrichedCount++;
            }
          }
        } catch (e) { console.error(`[lead-enrich] AI batch error:`, e); }

        if (!nextStep && end < contacts.length) { nextStep = "ai_summaries"; nextCursor = end; }
      }
      if (!nextStep) { nextStep = "update_contacts"; nextCursor = 0; }
    }

    // ═══════════════════════════════════════════════════════════
    // STEP: update_contacts — write back to contacts table
    // ═══════════════════════════════════════════════════════════
    else if (currentStep === "update_contacts") {
      const BATCH = 15;
      const start = cursor;
      const end = Math.min(start + BATCH, contacts.length);
      console.log(`[lead-enrich] Step update_contacts: ${start}-${end} of ${contacts.length}`);

      for (let idx = start; idx < end; idx++) {
        if (isTimedOut()) {
          return await chainNow("update_contacts", idx, "deadline");
        }

        const c = contacts[idx];
        const rawPhone = c.phone ? String(c.phone).replace(/\D/g, "") : "";
        const phoneCandidates = [...new Set([
          rawPhone,
          rawPhone.startsWith("55") ? rawPhone.slice(2) : rawPhone,
          rawPhone && !rawPhone.startsWith("55") ? `55${rawPhone}` : rawPhone,
        ].filter((p) => !!p && p.length >= 10))];

        let existing: ExistingContactRow | null = null;

        if (c._contact_id) {
          const { data } = await supabase
            .from("contacts")
            .select("id, custom_fields, phone")
            .eq("id", c._contact_id)
            .maybeSingle();
          existing = data;
        }

        if (!existing && phoneCandidates.length > 0) {
          const orFilter = phoneCandidates.map((p) => `phone.eq.${p}`).join(",");
          const { data } = await supabase
            .from("contacts")
            .select("id, custom_fields, phone")
            .or(orFilter)
            .limit(1)
            .maybeSingle();
          existing = data;
        }

        if (!existing && c.name && c.company) {
          const { data } = await supabase
            .from("contacts")
            .select("id, custom_fields, phone")
            .ilike("name", c.name)
            .ilike("company", c.company)
            .limit(1)
            .maybeSingle();
          existing = data;
        }

        if (!existing) {
          const seedPhone = phoneCandidates[0] || "";
          const { data: upserted, error: upsertErr } = await supabase.rpc("upsert_lead_contact", {
            p_name: c.name || "",
            p_phone: seedPhone,
            p_company: c.company || c.organization_name || "",
            p_city: c.city || "",
            p_tags: ["lead-search", c._source === "expansion" ? "expansion" : "enriched"],
            p_list_id: search.target_list_id || null,
            p_custom_fields: {
              email: c.email || "",
              linkedin: c.linkedin_url || "",
              title: c.title || "",
              source_search_id: searchId,
              // Telefone/e-mail GERAL da empresa: o envio barra (não é o decisor).
              ...(c._is_company_contact ? { company_contact: true } : {}),
            },
            p_score: 0,
          });

          if (upsertErr || !upserted?.id) {
            console.warn("[lead-enrich] update_contacts upsert failed:", upsertErr);
            continue;
          }

          existing = { id: upserted.id, custom_fields: {}, phone: seedPhone };
          c._contact_id = upserted.id;
        }

        const updatedFields = {
          ...(existing.custom_fields || {}),
          ai_summary: c.ai_summary || "", ai_tags: c.ai_tags || [],
          ai_score: c.ai_score || 0, ai_insights: c.ai_insights || "",
          company_description: c.company_description || "", company_services: c.company_services || "",
          website: c.website || "", instagram: c.instagram || "", facebook: c.facebook || "",
          linkedin_url: c.linkedin_url || "", founding_year: c.founding_year || "",
          whatsapp_site: c.whatsapp_site || "", seniority: c.seniority || "",
          industry: c.industry || "", company_linkedin: c.company_linkedin || "",
          company_email: c.company_email || "", company_phone: c.company_phone || "",
          ...(c.bio ? { bio: String(c.bio).slice(0, 500) } : {}),
          ...(c.custom_fields?.followers != null ? { followers: c.custom_fields.followers } : {}),
          ...(c.email && !existing.custom_fields?.email ? { email: c.email } : {}),
          ...(c._is_company_contact ? { company_contact: true } : {}),
          // Só no contato-geral-de-empresa; nunca vira contato novo.
          ...(c._is_company_contact && Array.isArray(c._decisores) && c._decisores.length ? { decisores: c._decisores } : {}),
        };

        const updateData: ContactUpdate = {
          custom_fields: updatedFields,
          updated_at: new Date().toISOString(),
        };

        if ((!existing.phone || String(existing.phone).trim().length === 0) && phoneCandidates[0]) {
          updateData.phone = phoneCandidates[0];
        }
        if (c._lead_company_id) updateData.lead_company_id = c._lead_company_id;
        if (c._company_id) updateData.company_id = c._company_id;

        await supabase.from("contacts").update(updateData).eq("id", existing.id);
      }

      if (!nextStep && end < contacts.length) { nextStep = "update_contacts"; nextCursor = end; }
      if (!nextStep) nextStep = "done";
    }

    // ═══════════════════════════════════════════════════════════
    // SAVE CHECKPOINT + CHAIN OR COMPLETE
    // ═══════════════════════════════════════════════════════════

    const cleanContacts = cleanInternalFlags(contacts);

    if (nextStep === "done" || !nextStep) {
      let finalContacts = cleanContacts.map(({ _wd_done, _phone_tried, _phone_paid, _ig_done, _decisores, _is_new, ...rest }) => rest);

      // Telefone/e-mail exigidos na busca: quem continuou sem sai da lista de destino (o contato fica salvo).
      const cfg = search.config;
      if (cfg?.contact_requirements?.require_phone || cfg?.contact_requirements?.require_email) {
        const failing = finalContacts.filter((c) => !meetsContactRequirements(c, cfg));
        const ids = failing.map((c) => c._contact_id).filter(Boolean);
        if (ids.length && search.target_list_id) {
          await supabase.from("contacts").update({ list_id: null }).in("id", ids).eq("list_id", search.target_list_id);
        }
        finalContacts = finalContacts.filter((c) => meetsContactRequirements(c, cfg));
        console.log(`[lead-enrich] Requisitos de contato: ${failing.length} fora da lista`);
        if (failing.length) {
          const { data: cur } = await supabase.from("lead_searches").select("source_reports").eq("id", searchId).maybeSingle();
          await supabase.from("lead_searches")
            .update({ source_reports: bumpPhoneReport(cur?.source_reports, { missing: failing.length }, String(search.source || "")) }).eq("id", searchId);
        }
      }
      // Mínimo de seguidores: quem chegou sem número (post, comentário) foi lido no perfil; agora corta.
      if (Number(cfg?.social?.min_followers) > 0) {
        const below = finalContacts.filter((c) => !meetsFollowers(c, cfg));
        const ids = below.map((c) => c._contact_id).filter(Boolean);
        if (ids.length && search.target_list_id) {
          await supabase.from("contacts").update({ list_id: null }).in("id", ids).eq("list_id", search.target_list_id);
        }
        finalContacts = finalContacts.filter((c) => meetsFollowers(c, cfg));
      }

      await supabase.from("lead_searches").update({
        result_data: finalContacts,
        contacts_found: finalContacts.length,
        contacts_enriched: enrichedCount,
        status: "completed",
        enrich_step: null, enrich_cursor: 0, enrich_run_id: null, enrich_heartbeat: null,
      }).eq("id", searchId);

      // Telefones achados na cascata: a lista marcada para aquecer com a Nina manda quem ficou pronto.
      if (search.target_list_id) await autoWarm(supabase, { listIds: [search.target_list_id] });

      console.log(`[lead-enrich] ✅ COMPLETE: ${enrichedCount}/${finalContacts.length} enriched`);
      return jsonResp({ success: true, enriched: enrichedCount, total: finalContacts.length, status: "done" });
    }

    // Save progress and chain to next step
    return await chainNow(nextStep, nextCursor, "step-complete");

  } catch (error) {
    console.error("[lead-enrich] Error:", error);
    try {
      const body2 = (await req.clone().json().catch(() => ({}))) as EnrichRequest | null;
      if (body2?.searchId) {
        // Set status to "failed" (not "completed") and preserve checkpoint for resume
        await supabase.from("lead_searches").update({ 
          status: "failed",
          error_message: `Enrichment error: ${error instanceof Error ? error.message : "Unknown"}`,
        }).eq("id", body2.searchId);
      }
    } catch (_) { /* falhar ao marcar "failed" não pode esconder o erro original, devolvido abaixo */ }
    return jsonResp({ success: false, error: error instanceof Error ? error.message : "Unknown error" }, 500);
  }
});

function jsonResp(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ═══════════════════════════════════════════════════════════
// TIMEOUT WRAPPER
// ═══════════════════════════════════════════════════════════

async function fetchWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  return Promise.race([
    fn(),
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("Timeout")), timeoutMs)),
  ]);
}

// ═══════════════════════════════════════════════════════════
// CLEAN INTERNAL FLAGS
// ═══════════════════════════════════════════════════════════

// Busca B2C: tira do lote (in place) os perfis comerciais. Contato novo desta busca, ainda sem mensagem, é apagado;
// contato que já existia antes (outra busca, cadastro) fica, mas sai da lista de destino. Devolve quantos saíram.
async function dropBusinessProfiles(supabase: SupabaseClient, search: LeadSearchRow, contacts: Contact[]): Promise<number> {
  const { kept, dropped } = splitBusinessProfiles(contacts, searchAudience(search));
  if (!dropped.length) return 0;
  const newIds = dropped.filter((c) => c._is_new && c._contact_id).map((c) => c._contact_id);
  const oldIds = dropped.filter((c) => !c._is_new && c._contact_id).map((c) => c._contact_id);
  if (newIds.length) {
    const { error } = await supabase.from("contacts").delete().in("id", newIds).is("first_outbound_at", null);
    if (error) console.warn("[lead-enrich] falha ao apagar perfis comerciais:", error.message);
  }
  if (oldIds.length && search.target_list_id) {
    await supabase.from("contacts").update({ list_id: null }).in("id", oldIds).eq("list_id", search.target_list_id);
  }
  contacts.splice(0, contacts.length, ...kept);
  const { data: cur } = await supabase.from("lead_searches").select("source_reports").eq("id", search.id).maybeSingle();
  const reports = bumpIcpRemoved(cur?.source_reports, dropped.length, String(search.source || ""));
  const { error: repErr } = await supabase.from("lead_searches").update({ source_reports: reports }).eq("id", search.id);
  if (repErr) console.warn("[lead-enrich] falha ao gravar icp_removed:", repErr.message);
  return dropped.length;
}

function cleanInternalFlags(contacts: Contact[]): Contact[] {
  return contacts.map((c) => {
    const clean = { ...c };
    delete clean._apollo_matched; delete clean._site_scraped;
    delete clean._collaborators_found;
    delete clean._expanded_from;
    return clean;
  });
}


// ═══════════════════════════════════════════════════════════
// FIRECRAWL ENDPOINTS
// ═══════════════════════════════════════════════════════════

async function scrapeCompanyWebsite(apiKey: string, url: string): Promise<SiteExtract | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const resp = await fetch("https://api.firecrawl.dev/v1/scrape", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          url, formats: ["extract"],
          extract: {
            schema: {
              type: "object",
              properties: {
                description: { type: "string", description: "Descrição ou 'sobre' da empresa" },
                services: { type: "string", description: "Serviços ou produtos oferecidos" },
                phone: { type: "string", description: "Telefone principal com DDD" },
                email: { type: "string", description: "Email de contato principal" },
                address: { type: "string", description: "Endereço completo" },
                instagram: { type: "string", description: "Link ou @ do Instagram" },
                facebook: { type: "string", description: "Link do Facebook" },
                whatsapp: { type: "string", description: "Número de WhatsApp" },
                employees_approx: { type: "string", description: "Número aproximado de funcionários" },
                founding_year: { type: "string", description: "Ano de fundação" },
                cnpj: { type: "string", description: "CNPJ da empresa (14 dígitos), geralmente no rodapé" },
              },
            },
            prompt: "Extraia informações de contato e sobre a empresa. Procure em rodapé, contato, sobre nós. NÃO extraia dados mascarados.",
          },
          onlyMainContent: false, timeout: 20000,
        }),
      });
      const data = (await resp.json()) as FirecrawlScrapeResponse;
      if (!resp.ok) return null;
      const extract = data.data?.extract || data.extract || null;
      if (extract) {
        if (extract.phone) {
          const d = extract.phone.replace(/\D/g, "");
          if (/[x*]{3,}/i.test(extract.phone) || d.length < 8 || isPlaceholderPhone(d)) extract.phone = "";
        }
        if (extract.whatsapp) {
          const d = extract.whatsapp.replace(/\D/g, "");
          if (d.length < 8 || isPlaceholderPhone(d)) extract.whatsapp = "";
        }
        if (extract.email && (/\*{2,}/.test(extract.email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(extract.email))) extract.email = "";
      }
      return extract;
    } finally {
      clearTimeout(timeout);
    }
  } catch { return null; }
}

// ═══════════════════════════════════════════════════════════
// FIRECRAWL FALLBACK — recover site/email/phone when Apollo is rate-limited
// ═══════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════
// GOOGLE MAPS / PLACES (New) — fonte primária para negócios locais
// Busca por nome + cidade e recupera telefone, site, endereço e redes.
// ═══════════════════════════════════════════════════════════
async function discoverCompanyDataViaGoogleMaps(
  mapsKey: string,
  contact: Contact,
  searchConfig: SearchConfig | null,
): Promise<{ phone: string; website: string; instagram: string; facebook: string; address: string } | null> {
  const company = (contact.company || contact.organization_name || "").trim();
  if (!company || company.length < 2) return null;

  // city_inferred (rede social) é só dica para a busca do site, nunca vira city.
  const cityHint = String(contact.city || contact.custom_fields?.city_inferred || searchConfig?.location?.person_locations?.[0] || searchConfig?.location?.org_locations?.[0] || "").trim();
  const textQuery = `${company}${cityHint ? ` ${cityHint}` : ""}`;
  const regionCode = (searchConfig?.location?.country || "BR").toString().slice(0, 2).toUpperCase();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    // Places API (New) direto, com a chave do cofre: o conector do Lovable não sobrevive ao remix.
    const resp = await fetch(
      PLACES_SEARCH_URL,
      {
        method: "POST",
        signal: controller.signal,
        headers: placesHeaders(mapsKey, "places.displayName,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.formattedAddress"),
        body: JSON.stringify({ textQuery, languageCode: "pt-BR", regionCode, maxResultCount: 1 }),
      },
    );
    if (!resp.ok) {
      console.warn(`[lead-enrich] Google Maps search failed (${resp.status}) for "${company}"`);
      return null;
    }
    const data = (await resp.json()) as PlacesSearchResponse;
    const place = (data.places || [])[0];
    if (!place) return null;

    const normalize = (v: string) => (v || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const placeName = normalize(place.displayName?.text || "");
    const companyNorm = normalize(company);
    const tokens = companyNorm.split(" ").filter((t) => t.length > 2);
    const matched = !!placeName && (
      placeName.includes(companyNorm) ||
      companyNorm.includes(placeName) ||
      tokens.some((t) => placeName.includes(t))
    );
    if (!matched) {
      console.log(`[lead-enrich] Google Maps name mismatch for "${company}" (got "${place.displayName?.text}")`);
      return null;
    }

    let phone = (place.internationalPhoneNumber || place.nationalPhoneNumber || "").toString().trim();
    if (phone) {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 8 || isPlaceholderPhone(digits)) phone = "";
    }

    let website = "";
    let instagram = "";
    let facebook = "";
    const uri = (place.websiteUri || "").toString();
    if (uri) {
      const low = uri.toLowerCase();
      if (low.includes("instagram.com")) instagram = uri;
      else if (low.includes("facebook.com")) facebook = uri;
      else if (!/google\.|bing\.|yahoo\.|duckduckgo\./i.test(low)) website = cleanWebsiteUrl(uri);
    }

    const address = (place.formattedAddress || "").toString();
    if (!phone && !website && !instagram && !facebook) return null;

    console.log(`[lead-enrich] Google Maps recovered for "${company}": phone=${!!phone}, website=${!!website}, ig=${!!instagram}`);
    return { phone, website, instagram, facebook, address };
  } catch (e) {
    console.warn(`[lead-enrich] Google Maps error for "${company}":`, e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function discoverCompanyDataViaFirecrawl(apiKey: string, contact: Contact, searchConfig: SearchConfig | null): Promise<FirecrawlFallback | null> {
  const company = (contact.company || contact.organization_name || "").trim();
  if (!company || company.length < 2) return null;

  // city_inferred (rede social) é só dica para a busca do site, nunca vira city.
  const cityHint = String(contact.city || contact.custom_fields?.city_inferred || searchConfig?.location?.person_locations?.[0] || searchConfig?.location?.org_locations?.[0] || "").trim();
  const query = `${company}${cityHint ? ` ${cityHint}` : ""} site oficial contato telefone email`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const resp = await fetch("https://api.firecrawl.dev/v1/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        query,
        limit: 2,
        lang: "pt-br",
        country: searchConfig?.location?.country || "BR",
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
                      company: { type: "string" },
                      website: { type: "string" },
                      email: { type: "string" },
                      phone: { type: "string" },
                      city: { type: "string" },
                      company_description: { type: "string" },
                      instagram: { type: "string" },
                      linkedin_url: { type: "string" },
                      cnpj: { type: "string" },
                    },
                  },
                },
              },
            },
            prompt: `Extraia contato da empresa alvo "${company}". Priorize dados exatos do site oficial: website, email, telefone, CNPJ e breve descrição.`,
          },
        },
      }),
    });

    if (!resp.ok) return null;
    const data = (await resp.json()) as FirecrawlSearchResponse;
    const pages = data.data || [];

    const normalize = (v: string) => (v || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const companyNorm = normalize(company);
    const companyTokens = companyNorm.split(" ").filter((t) => t.length > 2);

    const candidates: FirecrawlCandidate[] = [];
    for (const p of pages) {
      const extract = p.extract || p.json || p.data?.json || {};
      const items: FirecrawlCandidate[] = Array.isArray(extract.contacts) ? extract.contacts : [];
      for (const item of items) {
        const merged = { ...item };
        if (!merged.website && p.url) merged.website = p.url;
        candidates.push(merged);
      }
    }

    if (candidates.length === 0) {
      const firstUrl = pages.find((p) => typeof p?.url === "string" && p.url.length > 0)?.url;
      if (!firstUrl) return null;

      // At minimum recover official website so downstream scrape step can enrich phone/email
      const fallbackWebsite = cleanWebsiteUrl(firstUrl);
      if (!fallbackWebsite || /google\.|bing\.|yahoo\.|duckduckgo\./i.test(fallbackWebsite)) return null;

      console.log(`[lead-enrich] Firecrawl fallback recovered website-only for "${company}": ${fallbackWebsite}`);
      return {
        website: fallbackWebsite,
        email: "",
        phone: "",
        city: "",
        company_description: "",
        instagram: "",
        linkedin_url: "",
      };
    }

    const scoreCandidate = (c: FirecrawlCandidate) => {
      const cName = normalize(c.company || "");
      if (!cName) return 0;
      let score = 0;
      for (const t of companyTokens) if (cName.includes(t)) score += 1;
      if (cName === companyNorm) score += 3;
      return score;
    };

    candidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const best = candidates[0] || null;
    if (!best) return null;

    const rawPhone = (best.phone || "").toString().trim();
    let phone = rawPhone;
    if (phone) {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 8 || isPlaceholderPhone(digits) || /[x*]{3,}/i.test(phone)) phone = "";
    }

    const rawEmail = (best.email || "").toString().trim();
    const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) && !/\*{2,}/.test(rawEmail) ? rawEmail : "";

    const website = best.website ? cleanWebsiteUrl(best.website) : "";
    const company_description = (best.company_description || "").toString();

    if (!website && !email && !phone) return null;

    console.log(`[lead-enrich] Firecrawl fallback recovered for "${company}": website=${!!website}, email=${!!email}, phone=${!!phone}`);

    return {
      website,
      email,
      phone,
      city: (best.city || "").toString(),
      company_description,
      instagram: (best.instagram || "").toString(),
      linkedin_url: (best.linkedin_url || "").toString(),
      cnpj: (best.cnpj || "").toString(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ═══════════════════════════════════════════════════════════
// AI SUMMARY
// ═══════════════════════════════════════════════════════════

async function generateAISummaries(apiKey: string, contacts: Contact[], searchConfig: SearchConfig | null): Promise<AISummary[]> {
  const industry = searchConfig?.company?.industries?.join(", ") || searchConfig?.query || "setor não especificado";
  const contactDescriptions = contacts.map((c, i: number) => {
    const parts = [`Lead ${i + 1}:`];
    if (c.name) parts.push(`Nome: ${c.name}`);
    if (c.title) parts.push(`Cargo: ${c.title}`);
    if (c.seniority) parts.push(`Senioridade: ${c.seniority}`);
    if (c.company || c.organization_name) parts.push(`Empresa: ${c.company || c.organization_name}`);
    if (c.industry) parts.push(`Indústria: ${c.industry}`);
    if (c.city) parts.push(`Cidade: ${c.city}`);
    if (c.website) parts.push(`Site: ${c.website}`);
    if (c.revenue) parts.push(`Receita: ${c.revenue}`);
    if (c.employees_count) parts.push(`Funcionários: ${c.employees_count}`);
    if (c.company_description) parts.push(`Sobre: ${c.company_description}`);
    if (c.company_services) parts.push(`Serviços: ${c.company_services}`);
    if (c._source === "expansion") parts.push(`[Descoberto via expansão]`);
    return parts.join(" | ");
  }).join("\n\n");

  const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      messages: [
        { role: "system", content: "Você é um analista de leads B2B. Para cada lead, gere resumo executivo conciso. Responda APENAS com JSON válido." },
        { role: "user", content: `Analise ${contacts.length} leads do setor "${industry}". Para cada:\n- summary: resumo 2-3 frases\n- tags: array 2-4 tags\n- relevance_score: 0-100\n- insights: 1 insight acionável\n\n${contactDescriptions}\n\nResponda com array JSON de ${contacts.length} objetos na mesma ordem.` },
      ],
      tools: [{
        type: "function",
        function: {
          name: "return_lead_summaries",
          description: "Return AI-generated summaries for each lead",
          parameters: {
            type: "object",
            properties: {
              summaries: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    summary: { type: "string" }, tags: { type: "array", items: { type: "string" } },
                    relevance_score: { type: "number" }, insights: { type: "string" },
                  },
                  required: ["summary", "tags", "relevance_score", "insights"],
                },
              },
            },
            required: ["summaries"],
          },
        },
      }],
      tool_choice: { type: "function", function: { name: "return_lead_summaries" } },
    }),
  });

  if (!resp.ok) { const t = await resp.text(); console.error("[lead-enrich] AI error:", resp.status, t); throw new Error(`AI error ${resp.status}`); }
  const data = (await resp.json()) as ChatCompletionResponse;
  const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
  if (toolCall?.function?.arguments) {
    const parsed = JSON.parse(toolCall.function.arguments) as { summaries?: AISummary[] };
    return parsed.summaries || [];
  }
  const content = data.choices?.[0]?.message?.content || "";
  try { const parsed = JSON.parse(content) as AISummary[] | { summaries?: AISummary[] }; return Array.isArray(parsed) ? parsed : parsed.summaries || []; }
  catch { console.error("[lead-enrich] Failed to parse AI response"); return []; }
}

// ═══════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════

function cleanWebsiteUrl(url: string): string {
  if (!url) return "";
  try { const u = new URL(url.startsWith("http") ? url : `https://${url}`); return `${u.protocol}//${u.hostname}`; }
  catch { return url; }
}

function extractDomainFromEmail(email: string | undefined): string | null {
  if (!email || isGenericEmail(email)) return null;
  const domain = email.split("@")[1];
  if (!domain) return null;
  const free = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "icloud.com", "live.com", "msn.com", "aol.com", "protonmail.com", "zoho.com", "uol.com.br", "bol.com.br", "terra.com.br", "ig.com.br"];
  if (free.includes(domain.toLowerCase())) return null;
  return domain;
}

function extractDomainFromWebsite(website: string | undefined): string | null {
  if (!website) return null;
  try { const u = new URL(website.startsWith("http") ? website : `https://${website}`); return u.hostname.replace(/^www\./, ""); }
  catch { return null; }
}

function isGenericEmail(email: string): boolean {
  if (!email) return true;
  const prefix = email.split("@")[0].toLowerCase();
  const generic = ["contato", "contact", "info", "comercial", "vendas", "sales", "atendimento", "suporte", "support", "sac", "adm", "admin", "financeiro", "rh", "marketing", "compras", "geral", "noreply", "no-reply", "hello", "office", "mail", "email"];
  return generic.some((g) => prefix === g || prefix.startsWith(g + "."));
}

function isPlaceholderPhone(digits: string): boolean {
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
  if (["12345678", "87654321", "98765432", "88888888", "99999999", "00000000"].includes(sub)) return true;
  return false;
}

function isCompanyLinkedIn(url: string): boolean {
  if (!url) return false;
  return /linkedin\.com\/company\//i.test(url);
}
