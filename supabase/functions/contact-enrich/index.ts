// Enriquece contatos já salvos: telefone e e-mail pelo que a pessoa publicou (Instagram, site),
// depois busca na web (Tavily) e, se ainda faltar telefone, a cascata paga das Integrações.
// Chaves só de provider_secrets via activeProviders: provedor desligado não é usado.
import { corsHeaders, json, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { CONTATO_DE_OUTRA_PESSOA, splitAccessibleContacts } from "../_shared/contact_access.ts";
import { activeProviders, emailFromText, normalizePhone, phoneFromText, recordUsage, type ActiveProvider } from "../_shared/providers/core.ts";
import { instagramHandle, mapContactPages, mapInstagramProfile, runActor, type ProfileContact } from "../_shared/providers/apify.ts";
import { tavilySearch } from "../_shared/providers/tavily.ts";
import { findPhoneWaterfall, newWaterfallState, type WaterfallState } from "../_shared/providers/registry.ts";
import { remainingBudget, spentLast24h, TETO_DIARIO_MSG } from "../_shared/spend_cap.ts";

const MAX_CONTACTS = 10;
const PARALLEL = 5;
// A função morre perto de 150 s: não começa lote novo depois de 100 s, e cada etapa externa
// só começa se ainda couber inteira antes de 130 s (cada uma tem o próprio teto de tempo).
const DEADLINE_MS = 100_000;
const HARD_STOP_MS = 130_000;
const ACTOR_BUDGET_MS = 40_000;
const ACTOR_MAX_USD = 0.5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOCIAL_HOSTS = /(instagram\.com|facebook\.com|linkedin\.com|tiktok\.com|x\.com|twitter\.com|youtube\.com)/i;

// Colunas de contacts lidas aqui e os campos de custom_fields que o enriquecimento usa.
interface EnrichFields {
  email?: string; instagram?: string; website?: string; bio?: string; title?: string; linkedin?: string;
  enrich_sources?: string[];
  [key: string]: unknown;
}
interface EnrichContact {
  id: string; name: string | null; phone: string | null; company: string | null; city: string | null;
  tags: string[] | null; custom_fields: EnrichFields | null;
}

interface EnrichBody { contactIds?: unknown; contactId?: unknown }

interface EnrichResult { id: string; phone_found: boolean; email_found: boolean; sources: string[]; skipped?: boolean; error?: string }

interface Ctx {
  db: ReturnType<typeof serviceClient>;
  providers: ActiveProvider[];
  apify?: string;
  tavily?: string;
  waterfall: WaterfallState;
  startedAt: number;
}

// Cabe uma etapa de `needMs` antes do teto duro?
const fits = (ctx: Ctx, needMs: number) => Date.now() - ctx.startedAt + needMs < HARD_STOP_MS;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Use POST." }, 405);

  const db = serviceClient();
  const caller = await requireUserOrService(req, db);
  if (!caller.ok) return json({ success: false, error: caller.message }, caller.status);

  let body: EnrichBody;
  try {
    const parsed = await req.json();
    body = parsed && typeof parsed === "object" ? parsed as EnrichBody : {};
  } catch { return json({ success: false, error: "Corpo inválido." }, 400); }
  const raw: unknown[] = Array.isArray(body?.contactIds) ? body.contactIds : body?.contactId ? [body.contactId] : [];
  const ids = [...new Set(raw.filter((v): v is string => typeof v === "string" && UUID.test(v)))];
  if (!ids.length) return json({ success: false, error: "Informe contactId ou contactIds." }, 400);
  if (ids.length > MAX_CONTACTS) return json({ success: false, error: `No máximo ${MAX_CONTACTS} contatos por vez.` }, 400);

  try {
    // Usuário só enriquece os próprios leads e os sem dono; a plataforma (cron, encadeamento) passa direto.
    const { allowed, denied } = await splitAccessibleContacts(db, caller, ids);
    if (!allowed.length) return json({ success: false, error: CONTATO_DE_OUTRA_PESSOA }, 403);
    const { data: contactRows, error } = await db.from("contacts").select("id, name, phone, company, city, tags, custom_fields").in("id", allowed);
    if (error) throw error;
    const contacts = contactRows as EnrichContact[] | null;
    if (!contacts?.length) return json({ success: false, error: "Contatos não encontrados." }, 404);

    // Teto do dia batido (ou gasto ilegível): só o grátis (bio e o que já está no contato), nenhum provedor pago.
    const paidOk = await spentLast24h(db).then((day) => remainingBudget(0, day) > 0).catch(() => false);
    const providers = paidOk ? await activeProviders(db) : [];
    const ctx: Ctx = {
      db, providers,
      apify: providers.find((p) => p.provider === "apify")?.key,
      tavily: providers.find((p) => p.provider === "tavily")?.key,
      waterfall: newWaterfallState(),
      startedAt: Date.now(),
    };

    const started = Date.now();
    const results: EnrichResult[] = denied.map((id) => ({ id, phone_found: false, email_found: false, sources: [], skipped: true, error: CONTATO_DE_OUTRA_PESSOA }));
    for (let i = 0; i < contacts.length; i += PARALLEL) {
      const batch = contacts.slice(i, i + PARALLEL);
      if (Date.now() - started > DEADLINE_MS) {
        results.push(...batch.map((c) => ({ id: c.id, phone_found: false, email_found: false, sources: [], skipped: true })));
        continue;
      }
      results.push(...await Promise.all(batch.map((c) => enrichOne(ctx, c).catch((e): EnrichResult => {
        console.error(`[contact-enrich] ${c.id}:`, e instanceof Error ? e.message : e);
        return { id: c.id, phone_found: false, email_found: false, sources: [], error: "Falha ao enriquecer este contato." };
      }))));
    }
    return json({ success: true, results, ...(paidOk ? {} : { warning: TETO_DIARIO_MSG }) });
  } catch (e) {
    console.error("[contact-enrich]", e instanceof Error ? e.message : e);
    return json({ success: false, error: "Erro interno ao enriquecer. Tente de novo." }, 500);
  }
});

async function enrichOne(ctx: Ctx, contact: EnrichContact): Promise<EnrichResult> {
  const cf: EnrichFields = contact.custom_fields || {};
  const found: { phone?: string; email?: string } = {};
  const extra: Record<string, unknown> = {};
  const sources: string[] = [];
  const hasPhone = () => !!(contact.phone || found.phone);
  const hasEmail = () => !!(cf.email || found.email);
  const take = (src: string, r: ProfileContact | null | undefined) => {
    if (!r) return;
    let used = false;
    if (r.phone && !hasPhone()) { found.phone = r.phone; used = true; }
    if (r.email && !hasEmail()) { found.email = r.email; used = true; }
    if (used) sources.push(src);
  };

  // (a) Perfil do Instagram: bio, e-mail comercial e link externo.
  const handle = instagramHandle(cf.instagram);
  if (ctx.apify && handle && (!hasPhone() || !hasEmail()) && fits(ctx, ACTOR_BUDGET_MS)) {
    const items = await safe("instagram", () => runActor(ctx.apify!, "apify~instagram-profile-scraper", { usernames: [handle] }, 1, ACTOR_MAX_USD, ACTOR_BUDGET_MS));
    if (items) {
      await recordUsage(ctx.db, { provider: "apify", operation: "enrich_instagram", units: items.length, hits: items.length, price_key: "apify:ig_profile" });
      const ig = mapInstagramProfile(items[0]);
      take("instagram", ig);
      if (ig?.website && !cf.website) extra.website = ig.website;
      if (ig?.bio && !cf.bio) extra.bio = ig.bio;
      if (ig?.followers != null) extra.followers = ig.followers;
      if (ig?.is_business) extra.is_business = true;
    }
  }

  // (b) Site: páginas de contato, links wa.me.
  const site = String(extra.website || cf.website || "");
  if (ctx.apify && /^https?:\/\//i.test(site) && !SOCIAL_HOSTS.test(site) && (!hasPhone() || !hasEmail()) && fits(ctx, ACTOR_BUDGET_MS)) {
    const items = await safe("website", () => runActor(ctx.apify!, "vdrmota~contact-info-scraper", { startUrls: [{ url: site }], maxRequestsPerStartUrl: 3, maxDepth: 1, sameDomain: true }, 5, ACTOR_MAX_USD, ACTOR_BUDGET_MS));
    if (items) {
      await recordUsage(ctx.db, { provider: "apify", operation: "enrich_website", units: items.length, hits: items.length, price_key: "apify:contact_page" });
      const pages = mapContactPages(items);
      take("website", pages);
      if (pages.all_phones.length) extra.all_phones = pages.all_phones;
      if (pages.all_emails.length) extra.all_emails = pages.all_emails;
    }
  }

  // (c) Busca na web pelo nome. Só aproveita resultado que cita a pessoa.
  if (ctx.tavily && contact.name && contact.name !== "Sem nome" && (!hasPhone() || !hasEmail()) && fits(ctx, 25_000)) {
    const q = `"${contact.name}" ${cf.title || ""} ${contact.city || ""} contato telefone email`.replace(/\s+/g, " ").trim();
    const results = await safe("tavily", () => tavilySearch(ctx.tavily!, q, { depth: "basic", maxResults: 5, raw: false }));
    if (results) {
      await recordUsage(ctx.db, { provider: "tavily", operation: "enrich_search", units: 1, hits: results.length, price_key: "tavily:credit" });
      const name = String(contact.name).toLowerCase();
      for (const r of results) {
        const text = `${r.title || ""} ${r.content || ""}`;
        if (!text.toLowerCase().includes(name)) continue;
        take("tavily", { phone: phoneFromText(text) || undefined, email: emailFromText(text) || undefined });
        if (!cf.website && !extra.website && r.url && !SOCIAL_HOSTS.test(r.url)) extra.website = r.url;
      }
    }
  }

  // (d) Cascata paga de telefone (bio grátis primeiro, depois os provedores na ordem das Integrações).
  if (!hasPhone() && fits(ctx, 25_000)) {
    const lookup = {
      name: contact.name, company: contact.company, city: contact.city,
      email: found.email || cf.email || "", linkedin_url: cf.linkedin || "", bio: extra.bio || cf.bio || "",
    };
    const r = await safe("waterfall", () => findPhoneWaterfall(ctx.db, ctx.providers, lookup, "", ctx.waterfall));
    if (r?.phone || r?.email) take(r.provider || "cascata", { phone: r.phone, email: r.email });
  }

  await save(ctx, contact, cf, found, extra, sources);
  return { id: contact.id, phone_found: !!found.phone, email_found: !!found.email, sources: [...new Set(sources)] };
}

async function save(ctx: Ctx, contact: EnrichContact, cf: EnrichFields, found: { phone?: string; email?: string }, extra: Record<string, unknown>, sources: string[]) {
  const now = new Date().toISOString();
  const custom = {
    ...cf, ...extra,
    ...(found.email ? { email: found.email } : {}),
    enriched_at: now,
    enrich_sources: [...new Set([...(cf.enrich_sources || []), ...sources])],
  };
  const gotSomething = !!(found.phone || found.email);
  const tags = gotSomething ? [...new Set([...(contact.tags || []), "enriquecido"])] : contact.tags || [];
  const phone = found.phone ? normalizePhone(found.phone) : null;
  const patch: Record<string, unknown> = { custom_fields: custom, tags, updated_at: now };
  if (phone && !contact.phone) patch.phone = phone;

  let { error } = await ctx.db.from("contacts").update(patch).eq("id", contact.id);
  // O telefone é único em contacts: se outro contato já tem o número, guarda só como pista.
  if (error?.code === "23505" && patch.phone) {
    const { phone: _dup, ...rest } = patch;
    ({ error } = await ctx.db.from("contacts").update({ ...rest, custom_fields: { ...custom, phone_conflict: phone } }).eq("id", contact.id));
  }
  if (error) throw new Error(error.message);
}

// Falha de um passo não derruba os outros.
async function safe<T>(step: string, fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch (e) {
    console.warn(`[contact-enrich] ${step}:`, e instanceof Error ? e.message : e);
    return null;
  }
}
