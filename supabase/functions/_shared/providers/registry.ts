// Registro dos provedores: teste de chave, fontes de busca e cascata de telefone.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { phoneFromText, recordUsage, ProviderError, type ActiveProvider, type Person, type PhoneLookup, type ProviderId, type SearchConfig, type TestResult } from "./core.ts";
import * as apify from "./apify.ts";
import { testCrustdata, searchCrustdata, phoneCrustdata } from "./crustdata.ts";
import { testPdl, phonePdl, searchPdl } from "./pdl.ts";
import { testLusha, phoneLusha } from "./lusha.ts";
import { testApollo, searchApollo, apolloEmailNote, apolloPhoneNote, apolloRevealCount } from "./apollo.ts";
import { testTavily, searchTavily } from "./tavily.ts";
import { testResend } from "./resend.ts";
import { testZerobounce } from "./zerobounce.ts";
import { testFirecrawl } from "./firecrawl.ts";
import { testGoogleMaps } from "./google_maps.ts";
import { classifyIntents, INSTAGRAM_COMMENTS } from "./intent.ts";
import { clampPerPage, MAX_PEOPLE_PER_SEARCH } from "../spend_cap.ts";
import { apolloPhoneWebhookUrl } from "../webhook_token.ts";

export async function testProvider(provider: ProviderId, key: string): Promise<TestResult> {
  try {
    switch (provider) {
      case "apify": return await apify.testApify(key);
      case "crustdata": return await testCrustdata(key);
      case "pdl": return await testPdl(key);
      case "lusha": return await testLusha(key);
      case "apollo": return await testApollo(key);
      case "tavily": return await testTavily(key);
      case "resend": return await testResend(key);
      case "zerobounce": return await testZerobounce(key);
      case "firecrawl": return await testFirecrawl(key);
      case "google_maps": return await testGoogleMaps(key);
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Falha ao falar com o provedor." };
  }
}

// Teto de pessoas por busca: mora em spend_cap.ts (o mesmo do Firecrawl e do chat).
export { MAX_PEOPLE_PER_SEARCH };
// Teto de gasto por execução de ator do Apify (US$). Protege contra filtro amplo demais.
const APIFY_MAX_CHARGE_USD = 5;
// Público de concorrente roda dois atores em sequência: a soma fica abaixo dos 150 s da função.
const AUDIENCE_POSTS_BUDGET_MS = 40_000;
const AUDIENCE_COMMENTS_BUDGET_MS = 65_000;

export const DISCOVERY_SOURCES: Record<string, { provider: ProviderId; label: string }> = {
  linkedin: { provider: "apify", label: "Apify (LinkedIn)" },
  instagram: { provider: "apify", label: "Apify (Instagram)" },
  instagram_comments: { provider: "apify", label: "Apify (comentários do Instagram)" },
  instagram_followers: { provider: "apify", label: "Apify (quem comenta nos posts do concorrente no Instagram)" },
  facebook_groups: { provider: "apify", label: "Apify (grupos de Facebook)" },
  google_maps: { provider: "apify", label: "Apify (Google Maps)" },
  crustdata: { provider: "crustdata", label: "Crustdata" },
  apollo: { provider: "apollo", label: "Apollo" },
  tavily: { provider: "tavily", label: "Tavily (busca na web)" },
  pdl_search: { provider: "pdl", label: "People Data Labs" },
  twitter: { provider: "apify", label: "Apify (X / Twitter)" },
  tiktok: { provider: "apify", label: "Apify (TikTok)" },
};

export interface DiscoverOptions {
  // Chave do Lovable AI Gateway: classifica a intenção dos posts de grupo. Sem ela, ninguém é cortado.
  aiKey?: string;
  /** Aviso de telefone que a fonte dá na hora da busca (ex.: Apollo pediu o celular, chega em minutos). */
  onPhoneNote?: (note: string) => void;
  // Aviso de e-mail da própria fonte (Apollo: quantos vieram e o motivo quando o pedido foi recusado).
  onEmailNote?: (note: string) => void;
}

// Posts de grupo: por padrão só fica quem PROCURA. config.facebook.intent = "todos" mantém quem procura
// e quem oferece, e tira só o que não tem a ver com o assunto ("outro") quando há assunto.
// Sem chave de IA não há corte aqui: mapFacebook já cortou por palavra-chave.
export async function keepByIntent(people: Person[], config: SearchConfig | null | undefined, aiKey?: string): Promise<Person[]> {
  const mode = config?.facebook?.intent === "todos" ? "todos" : "procura";
  if (!people.length || !aiKey) return people;
  const hasTopic = !!socialTopic(config);
  const texts = people.map((p) => String(snippetOfContext(p) || p.bio || ""));
  const intents = await classifyIntents(aiKey, texts, socialTopic(config));
  const tagged = people.map((p, i) => {
    const intent = intents[i];
    if (!intent) return p;
    const cf = p.custom_fields || {};
    return { ...p, custom_fields: { ...cf, discovery_context: { ...(cf.discovery_context as object || {}), intent } } };
  });
  // Lote que a IA não classificou fica (undefined): melhor um falso positivo que perder lead.
  if (mode === "todos") return hasTopic ? tagged.filter((_, i) => intents[i] !== "outro") : tagged;
  return tagged.filter((_, i) => intents[i] === undefined || intents[i] === "procura");
}

// Comentários do Instagram (inclusive no @concorrente): o mesmo classificador do Facebook, mas só sai quem
// OFERECE (vende, divulga serviço: é concorrente pescando no mesmo post). Sem assunto: um vendedor fora do
// tema continua vendedor. Sem chave de IA, ou lote que a IA não classificou, ninguém sai.
export async function dropSellers(people: Person[], aiKey?: string): Promise<Person[]> {
  if (!people.length || !aiKey) return people;
  const texts = people.map((p) => String(snippetOfContext(p) || ""));
  const intents = await classifyIntents(aiKey, texts, "", INSTAGRAM_COMMENTS);
  const out: Person[] = [];
  people.forEach((p, i) => {
    const intent = intents[i];
    if (intent === "oferece") return;
    if (!intent) { out.push(p); return; }
    const cf = p.custom_fields || {};
    out.push({ ...p, custom_fields: { ...cf, discovery_context: { ...(cf.discovery_context as object || {}), intent } } });
  });
  return out;
}

// discovery_context é gravado por discoveryPart (objeto com snippet), mas custom_fields é livre.
const snippetOfContext = (p: Person): unknown => (p.custom_fields?.discovery_context as { snippet?: unknown } | null | undefined)?.snippet;

const socialTopic = (config: SearchConfig | null | undefined): string =>
  [config?.query, ...(config?.persona?.keywords || [])].filter(Boolean).join(", ").slice(0, 120);

export async function discoverPeople(db: SupabaseClient, source: string, key: string, config: SearchConfig, searchId: string, opts: DiscoverOptions = {}): Promise<Person[]> {
  const want = clampPerPage(config?.volume?.per_page);

  switch (source) {
    case "linkedin": {
      const items = await apify.runActor<apify.LinkedinItem>(key, "harvestapi~linkedin-profile-search", apify.linkedinInput(config, want), want, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: "linkedin_search", search_id: searchId, units: Math.ceil(items.length / 25), hits: items.length, price_key: "apify:linkedin_page" });
      return apify.mapLinkedin(items);
    }
    case "instagram": {
      // Hashtag devolve posts: o mesmo autor aparece mais de uma vez, então lê mais itens que pessoas.
      const byHashtag = !(config?.instagram?.profiles?.length) && !!(config?.instagram?.hashtags?.length);
      const n = byHashtag ? Math.min(want * 2, 1000) : want;
      const items = await apify.runActor<apify.InstagramItem>(key, "apify~instagram-scraper", apify.instagramInput(config, n), n, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: byHashtag ? "instagram_hashtag_posts" : "instagram_search", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:instagram_result" });
      return apify.mapInstagram(items, config).slice(0, want);
    }
    case "instagram_comments": {
      const n = Math.min(want * 2, 1000);
      const items = await apify.runActor<apify.InstagramCommentItem>(key, apify.IG_COMMENTS_ACTOR, apify.instagramCommentsInput(config, n), n, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: "instagram_comments", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:ig_comment" });
      return (await dropSellers(apify.mapInstagramComments(items, config), opts.aiKey)).slice(0, want);
    }
    case "instagram_followers": {
      // 1) posts recentes do @concorrente; 2) quem comentou neles. Os dois atores cabem em ~110 s.
      const postsInput = apify.competitorPostsInput(config);
      if (!postsInput.directUrls.length) throw new Error("Informe pelo menos um @ de concorrente.");
      const nPosts = postsInput.directUrls.length * postsInput.resultsLimit;
      const postItems = await apify.runActor<apify.InstagramItem>(key, apify.IG_AUDIENCE_POSTS_ACTOR, postsInput, nPosts, APIFY_MAX_CHARGE_USD, AUDIENCE_POSTS_BUDGET_MS);
      await recordUsage(db, { provider: "apify", operation: "instagram_competitor_posts", search_id: searchId, units: postItems.length, hits: postItems.length, price_key: "apify:instagram_result" });
      const posts = apify.competitorPostUrls(postItems);
      if (!posts.size) return [];
      const n = Math.min(want * 2, 1000);
      const comments = await apify.runActor<apify.InstagramCommentItem>(key, apify.IG_COMMENTS_ACTOR, apify.competitorCommentsInput([...posts.keys()], n), n, APIFY_MAX_CHARGE_USD, AUDIENCE_COMMENTS_BUDGET_MS);
      await recordUsage(db, { provider: "apify", operation: "instagram_competitor_audience", search_id: searchId, units: comments.length, hits: comments.length, price_key: "apify:ig_comment" });
      return (await dropSellers(apify.mapInstagramAudience(comments, posts, config), opts.aiKey)).slice(0, want);
    }
    case "facebook_groups": {
      // Lê mais posts que pessoas: só uma parte dos posts fala do assunto.
      const posts = Math.min(want * 4, 1000);
      const items = await apify.runActor<apify.FacebookPostItem>(key, "apify~facebook-groups-scraper", apify.facebookInput(config, posts), posts, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: "facebook_groups", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:facebook_post" });
      // Com IA, o corte é pelo sentido (intenção + assunto); sem IA, por radical da palavra-chave.
      const mapped = apify.mapFacebook(items, config, !opts.aiKey);
      return (await keepByIntent(mapped, config, opts.aiKey)).slice(0, want);
    }
    case "google_maps": {
      const items = await apify.runActor<apify.MapsPlaceItem>(key, "compass~crawler-google-places", apify.mapsInput(config, want), want, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: "google_maps", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:maps_place" });
      return apify.mapMaps(items);
    }
    case "crustdata": {
      const { people, results } = await searchCrustdata(key, config, want);
      await recordUsage(db, { provider: "crustdata", operation: "person_search", search_id: searchId, units: results * 0.03, hits: people.length, price_key: "crustdata:credit" });
      return people;
    }
    case "apollo": {
      const max = Math.min(want, 100);
      // Celular pelo próprio Apollo: pedido junto do e-mail, entregue depois na apollo-phone-webhook (que grava o
      // gasto real em provider_usage). Respeita "buscar telefone" e "Enriquecer X%" da busca.
      const reveal = apolloRevealCount(config, max);
      const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
      let phone: { webhookUrl: string; reveal: number } | null = null;
      if (reveal > 0 && supabaseUrl) {
        try {
          phone = { webhookUrl: await apolloPhoneWebhookUrl(db, supabaseUrl), reveal };
        } catch (e) {
          opts.onPhoneNote?.(`Apollo: não deu para pedir o celular (${e instanceof Error ? e.message : String(e)}).`);
        }
      }
      const result = await searchApollo(key, config, max, phone);
      await recordUsage(db, { provider: "apollo", operation: "people_search", search_id: searchId, units: result.credits, hits: result.people.length, price_key: "apollo:credit" });
      const note = apolloPhoneNote(result);
      if (note) opts.onPhoneNote?.(note);
      const emailNote = apolloEmailNote(result);
      if (emailNote) opts.onEmailNote?.(emailNote);
      return result.people;
    }
    case "tavily": {
      const { people, credits } = await searchTavily(key, config, want);
      await recordUsage(db, { provider: "tavily", operation: "web_search", search_id: searchId, units: credits, hits: people.length, price_key: "tavily:credit" });
      return people;
    }
    case "pdl_search": {
      const { people, records } = await searchPdl(key, config, want);
      await recordUsage(db, { provider: "pdl", operation: "person_search", search_id: searchId, units: records, hits: people.length, price_key: "pdl:search_record" });
      return people;
    }
    case "twitter": {
      // Lê mais tweets que pessoas: o mesmo autor aparece várias vezes.
      const tweets = Math.min(want * 3, 1000);
      const items = await apify.runActor<apify.TweetItem>(key, "apidojo~tweet-scraper", apify.twitterInput(config, tweets), tweets, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: "twitter_search", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:tweet" });
      return apify.mapTwitter(items, config).slice(0, want);
    }
    case "tiktok": {
      const items = await apify.runActor<apify.TiktokItem>(key, "clockworks~tiktok-scraper", apify.tiktokInput(config, want), want, APIFY_MAX_CHARGE_USD);
      await recordUsage(db, { provider: "apify", operation: "tiktok_search", search_id: searchId, units: items.length, hits: items.length, price_key: "apify:tiktok_result" });
      return apify.mapTiktok(items, config).slice(0, want);
    }
    default:
      throw new Error(`Fonte desconhecida: ${source}`);
  }
}

export interface WaterfallResult {
  phone?: string;
  email?: string;
  provider?: string;
  paidTried?: boolean;
}

export const PHONE_PROVIDERS: ProviderId[] = ["crustdata", "lusha", "pdl"];
// Depois de tantas falhas seguidas, o provedor sai da cascata nesta execução.
const MAX_CONSECUTIVE_FAILURES = 3;

// Estado de uma execução da etapa: quem caiu fora e por quê. Nada fica preso entre execuções.
export interface WaterfallState {
  excluded: Set<string>;
  failures: Map<string, number>;
  // Consultas pagas feitas e o último motivo de cada provedor que falhou: vão para o relatório da busca.
  lookups: number;
  errors: Map<string, string>;
}
export const newWaterfallState = (): WaterfallState => ({ excluded: new Set(), failures: new Map(), lookups: 0, errors: new Map() });

// Só o número que a própria pessoa publicou (bio, post, link wa.me) é grátis. Telefone da
// empresa (company_phone) e o site não entram: o dedupe já tirou o fixo compartilhado de `phone`.
export function freePhone(contact: PhoneLookup): string | null {
  // Mesmo contrato de antes: bio é texto; valor não-texto chega a phoneFromText como antes (sem conversão).
  return phoneFromText(contact.bio as string | null | undefined, contact.whatsapp_site);
}

export async function findPhoneWaterfall(
  db: SupabaseClient, providers: ActiveProvider[], contact: PhoneLookup, searchId: string,
  state: WaterfallState = newWaterfallState(), allowPaid = true,
): Promise<WaterfallResult> {
  const free = freePhone(contact);
  if (free) return { phone: free, provider: "bio" };
  if (!allowPaid) return {};

  const chain = providers
    .filter((p) => PHONE_PROVIDERS.includes(p.provider) && !state.excluded.has(p.provider))
    .sort((a, b) => (a.phone_priority ?? 99) - (b.phone_priority ?? 99));

  let email: string | undefined;
  for (const p of chain) {
    try {
      state.lookups++;
      const r = await lookup(db, p, contact, searchId);
      state.failures.set(p.provider, 0);
      if (r.unsupported) { state.excluded.add(p.provider); continue; }
      email ||= r.email;
      if (r.phone) return { phone: r.phone, email, provider: p.provider, paidTried: true };
    } catch (e) {
      const status = e instanceof ProviderError ? e.status : 0;
      const n = (state.failures.get(p.provider) || 0) + 1;
      state.failures.set(p.provider, n);
      // Chave recusada ou sem crédito não melhora na próxima pessoa: sai já.
      if ([401, 402, 403].includes(status) || n >= MAX_CONSECUTIVE_FAILURES) state.excluded.add(p.provider);
      state.errors.set(p.provider, e instanceof Error ? e.message : String(e));
      console.warn(`[phone-waterfall] ${p.provider}:`, e instanceof Error ? e.message : e);
    }
  }
  return { email, paidTried: chain.length > 0 };
}

async function lookup(db: SupabaseClient, p: ActiveProvider, contact: PhoneLookup, searchId: string): Promise<{ phone?: string; email?: string; unsupported?: boolean }> {
  switch (p.provider) {
    case "crustdata": {
      const r = await phoneCrustdata(p.key, contact);
      if (r.charged) await recordUsage(db, { provider: "crustdata", operation: "phone", search_id: searchId, units: r.credits, hits: r.phone ? 1 : 0, price_key: "crustdata:credit" });
      return r;
    }
    case "lusha": {
      const r = await phoneLusha(p.key, contact);
      if (r.charged) await recordUsage(db, { provider: "lusha", operation: "phone", search_id: searchId, units: r.phone ? 5 : 1, hits: r.phone ? 1 : 0, price_key: "lusha:credit" });
      return r;
    }
    case "pdl": {
      const r = await phonePdl(p.key, contact);
      if (r.charged) await recordUsage(db, { provider: "pdl", operation: "phone", search_id: searchId, units: 1, hits: r.phone ? 1 : 0, price_key: "pdl:record" });
      return r;
    }
    default:
      return {};
  }
}
