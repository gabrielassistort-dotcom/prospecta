// Apify: LinkedIn, Instagram, grupos públicos de Facebook, Google Maps, X e TikTok, sem login.
// Contratos: inputSchema dos atores (builds de 19 a 21/10/2026) e docs.apify.com/api/v2.
import { fetchJson, describeHttpError, emailFromText, normalizePhone, phoneFromText, ProviderError, type Person, type SearchConfig, type TestResult } from "./core.ts";
import { discoveryPart } from "./discovery.ts";
import { matchesKeywords } from "./filters.ts";

const BASE = "https://api.apify.com/v2";
// A função de borda morre perto de 150 s; o ator precisa terminar antes disso.
const RUN_BUDGET_MS = 70_000;
const POLL_WAIT_S = 30;

// ── Itens dos datasets dos atores: só os campos lidos aqui. O ator devolve mais; o resto fica livre. ──
export interface LinkedinItem {
  firstName?: string; lastName?: string; fullName?: string; headline?: string; email?: string;
  emails?: { email?: string }[];
  currentPosition?: { title?: string; companyName?: string }[];
  location?: { parsed?: { city?: string }; linkedinText?: string };
  linkedinUrl?: string; publicIdentifier?: string;
  [k: string]: unknown;
}

// apify/instagram-scraper (perfil ou post) e apify/instagram-profile-scraper.
export interface InstagramItem {
  username?: string; ownerUsername?: string; ownerFullName?: string; fullName?: string;
  shortCode?: string; caption?: string; url?: string; inputUrl?: string; timestamp?: string; locationName?: string;
  hashtags?: string[];
  followersCount?: number | null;
  biography?: string; businessCategoryName?: string; businessAddress?: { city_name?: string };
  externalUrl?: string; businessPhoneNumber?: string; contactPhoneNumber?: string;
  businessEmail?: string; publicEmail?: string; isBusinessAccount?: boolean;
  [k: string]: unknown;
}

// apify/instagram-comment-scraper.
export interface InstagramCommentItem {
  text?: string; ownerUsername?: string; ownerFullName?: string; owner?: { username?: string; full_name?: string };
  postUrl?: string; inputUrl?: string; timestamp?: string;
  [k: string]: unknown;
}

export interface FacebookPostItem {
  user?: { name?: string; profileUrl?: string; id?: string };
  text?: string; url?: string; time?: string; location?: string; groupTitle?: string; inputUrl?: string; facebookUrl?: string;
  [k: string]: unknown;
}

export interface MapsPlaceItem {
  title?: string; categoryName?: string; city?: string; phoneUnformatted?: string; phone?: string; website?: string;
  instagrams?: string[]; facebooks?: string[]; emails?: string[];
  placeId?: string; url?: string; address?: string; totalScore?: number; reviewsCount?: number; searchString?: string;
  [k: string]: unknown;
}

export interface TweetItem {
  text?: string; url?: string;
  author?: { userName?: string; name?: string; description?: string; followers?: number; location?: string };
  user?: { screen_name?: string; name?: string; description?: string; followers_count?: number; location?: string };
  [k: string]: unknown;
}

interface TiktokAuthor { name?: string; uniqueId?: string; nickName?: string; nickname?: string; signature?: string; bioLink?: string; fans?: number; heart?: number }
export interface TiktokItem {
  uniqueId?: string; nickname?: string; signature?: string; bioLink?: { link?: string }; fans?: number; heart?: number;
  text?: string; webVideoUrl?: string; authorMeta?: TiktokAuthor; author?: TiktokAuthor;
  [k: string]: unknown;
}

// vdrmota/contact-info-scraper: listas cruas, convertidas com String() abaixo.
interface ContactPageItem { whatsapps?: unknown[]; phones?: unknown[]; phonesUncertain?: unknown[]; emails?: unknown[] }

const auth = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });

export async function testApify(token: string): Promise<TestResult> {
  const { status, body } = await fetchJson("apify", `${BASE}/users/me`, { headers: auth(token) });
  if (status !== 200) return { ok: false, message: describeHttpError("Apify", status, body) };
  const d = body?.data || {};
  return {
    ok: true,
    message: `Conectado como ${d.username || "usuário Apify"}${d.plan?.id ? ` · plano ${d.plan.id}` : ""}.`,
    account: { username: d.username, plan: d.plan?.id, monthly_usage_usd: d.plan?.monthlyUsageCreditsUsd },
  };
}

// Roda o ator de forma assíncrona e espera até o orçamento de tempo. Se passar, aborta (não fica cobrando).
// T é o formato do item do dataset daquele ator; sem T, unknown (quem chama confere).
export async function runActor<T = unknown>(
  token: string, actor: string, input: unknown, maxItems: number, maxChargeUsd: number, budgetMs = RUN_BUDGET_MS,
): Promise<T[]> {
  const started = Date.now();
  const firstWait = Math.max(1, Math.min(POLL_WAIT_S, Math.floor(budgetMs / 1000)));
  const qs = new URLSearchParams({ maxItems: String(maxItems), maxTotalChargeUsd: String(maxChargeUsd), waitForFinish: String(firstWait) });
  const start = await fetchJson("apify", `${BASE}/acts/${actor}/runs?${qs}`, { method: "POST", headers: auth(token), body: JSON.stringify(input) }, (firstWait + 10) * 1000);
  if (start.status !== 201 && start.status !== 200) throw new ProviderError("apify", start.status, describeHttpError("Apify", start.status, start.body));

  let run = start.body?.data;
  while (run && ["READY", "RUNNING"].includes(run.status)) {
    if (Date.now() - started > budgetMs) {
      await fetchJson("apify", `${BASE}/actor-runs/${run.id}/abort`, { method: "POST", headers: auth(token) }).catch(() => null);
      throw new ProviderError("apify", 408, `A coleta passou de ${Math.round(budgetMs / 1000)} segundos e foi interrompida. Reduza a quantidade de pessoas e rode de novo.`);
    }
    const waitS = Math.max(1, Math.min(POLL_WAIT_S, Math.floor((budgetMs - (Date.now() - started)) / 1000)));
    const poll = await fetchJson("apify", `${BASE}/actor-runs/${run.id}?waitForFinish=${waitS}`, { headers: auth(token) }, (waitS + 10) * 1000);
    run = poll.body?.data;
  }
  if (!run || run.status !== "SUCCEEDED") {
    throw new ProviderError("apify", 500, `O ator ${actor} terminou com status ${run?.status || "desconhecido"}.`);
  }

  const items = await fetchJson("apify", `${BASE}/datasets/${run.defaultDatasetId}/items?clean=true&limit=${maxItems}`, { headers: auth(token) });
  if (items.status !== 200 || !Array.isArray(items.body)) throw new ProviderError("apify", items.status, "Não consegui ler o resultado do ator.");
  return items.body as T[];
}

const cityOf = (config: SearchConfig | null | undefined): string => config?.location?.person_locations?.[0] || "";

// Rede social (post, comentário, perfil de pessoa) não declara cidade: a cidade da busca ou a que o
// post marca é só uma dica. Vai para custom_fields.city_inferred e `city` fica vazio. Só fonte com
// dado declarado (Google Maps, Apollo, LinkedIn) preenche `city`.
const inferredCity = (...hints: unknown[]): Record<string, string> => {
  const hint = hints.map((h) => String(h ?? "").trim()).find(Boolean);
  return hint ? { city_inferred: hint } : {};
};

// ── LinkedIn (harvestapi/linkedin-profile-search, modo Short: US$ 0,10 por página de 25) ──
export function linkedinInput(config: SearchConfig, maxItems: number) {
  const keywords = [config.query, ...(config.persona?.keywords || [])].filter(Boolean);
  const input: Record<string, unknown> = {
    searchQuery: [...new Set(keywords)].join(" ").slice(0, 300),
    profileScraperMode: "Short",
    maxItems,
    takePages: Math.min(100, Math.ceil(maxItems / 25)),
  };
  if (config.persona?.titles?.length) input.currentJobTitles = config.persona.titles;
  if (config.company?.names?.length) input.currentCompanies = config.company.names;
  const locations = config.location?.person_locations?.length ? config.location.person_locations : [config.location?.country === "PT" ? "Portugal" : "Brazil"];
  input.locations = locations;
  return input;
}

export function mapLinkedin(items: LinkedinItem[]): Person[] {
  return items.map((p) => ({
    name: [p.firstName, p.lastName].filter(Boolean).join(" ") || p.fullName || "",
    title: p.headline || p.currentPosition?.[0]?.title || "",
    company: p.currentPosition?.[0]?.companyName || "",
    city: p.location?.parsed?.city || p.location?.linkedinText || "",
    email: p.email || p.emails?.[0]?.email || "",
    linkedin_url: p.linkedinUrl || (p.publicIdentifier ? `https://www.linkedin.com/in/${p.publicIdentifier}` : ""),
    bio: p.headline || "",
    _source: "linkedin",
    custom_fields: {
      discovery_context: discoveryPart({
        snippet: p.headline || p.currentPosition?.[0]?.title || "",
        url: p.linkedinUrl || (p.publicIdentifier ? `https://www.linkedin.com/in/${p.publicIdentifier}` : ""),
        kind: "bio",
      }),
    },
  })).filter((p) => p.name);
}

// ── Instagram (apify/instagram-scraper) ──
// Três modos, cada um com o comportamento que a tela promete:
// - perfis: o próprio perfil de cada @ (resultsType "details": bio, seguidores, link);
// - hashtags: os POSTS da hashtag (resultsType "posts"), com a legenda como gatilho e o autor como lead;
// - termo livre: busca de usuários (perfis, "details").
export function instagramInput(config: SearchConfig, maxItems: number) {
  const profiles: string[] = config.instagram?.profiles || [];
  const hashtags: string[] = config.instagram?.hashtags || [];
  if (profiles.length) {
    return { directUrls: profiles.map((u) => `https://www.instagram.com/${u}/`), resultsType: "details", resultsLimit: maxItems };
  }
  if (hashtags.length) {
    return {
      directUrls: hashtags.map((h) => `https://www.instagram.com/explore/tags/${encodeURIComponent(h)}/`),
      resultsType: "posts",
      resultsLimit: Math.max(10, Math.ceil(maxItems / hashtags.length)),
      addParentData: false,
    };
  }
  return { search: config.query, searchType: "user", searchLimit: 3, resultsType: "details", resultsLimit: maxItems };
}

// Post: tem dono e legenda/shortCode, mas não tem contagem de seguidores do dono.
const isPost = (p: InstagramItem) => !!p.ownerUsername && (p.shortCode !== undefined || p.caption !== undefined) && p.followersCount === undefined;

function hashtagOf(p: InstagramItem, config: SearchConfig): string {
  const fromUrl = String(p.inputUrl || "").match(/explore\/tags\/([^/?#]+)/i)?.[1];
  if (fromUrl) return `#${decodeURIComponent(fromUrl)}`;
  const wanted: string[] = (config?.instagram?.hashtags || []).map((h: string) => h.toLowerCase());
  const hit = (p.hashtags || []).find((h: string) => wanted.includes(String(h).toLowerCase()));
  return hit ? `#${hit}` : wanted[0] ? `#${wanted[0]}` : "";
}

export function mapInstagram(items: InstagramItem[], config: SearchConfig = {}): Person[] {
  const out: Person[] = [];
  const seen = new Set<string>();
  for (const p of items) {
    const username = p.username || p.ownerUsername;
    if (!username || seen.has(username.toLowerCase())) continue;
    seen.add(username.toLowerCase());
    if (isPost(p)) {
      const caption = String(p.caption || "");
      out.push({
        name: p.ownerFullName || username,
        city: "",
        instagram: `https://www.instagram.com/${username}/`,
        phone: phoneFromText(caption) || "",
        email: emailFromText(caption) || "",
        _source: "instagram",
        _provider_ref: username,
        custom_fields: {
          post_url: p.url || "",
          post_time: p.timestamp || "",
          ...inferredCity(p.locationName, cityOf(config)),
          discovery_context: discoveryPart({ snippet: caption, url: p.url, group: hashtagOf(p, config), author: username, kind: "post" }),
        },
      });
      continue;
    }
    const bio = p.biography || "";
    out.push({
      name: p.fullName || p.ownerFullName || username,
      title: p.businessCategoryName || "",
      // Endereço comercial é declarado pelo perfil; a cidade da busca não.
      city: p.businessAddress?.city_name || "",
      instagram: `https://www.instagram.com/${username}/`,
      website: p.externalUrl || "",
      phone: phoneFromText(bio, p.externalUrl, p.businessPhoneNumber) || "",
      email: (p.businessEmail || emailFromText(bio) || "").toLowerCase(),
      bio,
      _source: "instagram",
      _provider_ref: username,
      custom_fields: {
        followers: p.followersCount ?? null,
        ...(bio ? { bio: bio.slice(0, 500) } : {}),
        ...(p.isBusinessAccount ? { is_business: true } : {}),
        ...(p.businessAddress?.city_name ? {} : inferredCity(p.locationName, cityOf(config))),
        discovery_context: discoveryPart({ snippet: bio, url: `https://www.instagram.com/${username}/`, group: config?.query || "", kind: bio ? "bio" : "sintetico" }),
      },
    });
  }
  return out;
}

// ── Instagram · quem comentou num post (apify/instagram-comment-scraper) ──
// Contrato do ator: entrada { directUrls: [url do post], resultsLimit }; item { text, ownerUsername,
// owner: { username, full_name }, postUrl, timestamp }. ~US$ 2,30/1.000 comentários.
export const IG_COMMENTS_ACTOR = "apify~instagram-comment-scraper";

export function instagramCommentsInput(config: SearchConfig, maxItems: number) {
  const urls: string[] = (config.instagram?.post_urls || []).filter(Boolean);
  return { directUrls: urls, resultsLimit: Math.max(10, Math.ceil(maxItems / Math.max(1, urls.length))) };
}

export function mapInstagramComments(items: InstagramCommentItem[], config: SearchConfig = {}): Person[] {
  const out: Person[] = [];
  const seen = new Set<string>();
  for (const c of items) {
    const username = c.ownerUsername || c.owner?.username;
    if (!username || seen.has(username.toLowerCase())) continue;
    seen.add(username.toLowerCase());
    const text = String(c.text || "");
    const postUrl = c.postUrl || c.inputUrl || "";
    out.push(commenterPerson(c, username, text, postUrl, config, "instagram_comments", postUrl));
  }
  return out;
}

function commenterPerson(c: InstagramCommentItem, username: string, text: string, postUrl: string, config: SearchConfig, source: string, group: string, extra: Record<string, unknown> = {}): Person {
  return {
    name: c.owner?.full_name || c.ownerFullName || username,
    city: "",
    instagram: `https://www.instagram.com/${username}/`,
    phone: phoneFromText(text) || "",
    email: emailFromText(text) || "",
    _source: source,
    _provider_ref: username,
    custom_fields: {
      post_url: postUrl,
      comment_time: c.timestamp || "",
      ...extra,
      ...inferredCity(cityOf(config)),
      discovery_context: discoveryPart({ snippet: text, url: postUrl, group, author: username, kind: "comentario" }),
    },
  };
}

// ── Instagram · público de concorrente: quem comentou nos últimos posts do @concorrente ──
// O Instagram não entrega a lista de seguidores sem login. Quem comenta no concorrente é público
// real dele e escreveu algo (o comentário é o gatilho). Duas etapas, cada uma com o próprio teto de tempo:
// 1) apify~instagram-scraper nos perfis (resultsType "posts") → URLs dos N posts mais recentes;
// 2) o mesmo ator de comentários de instagram_comments nessas URLs.
// CONTRATO A VALIDAR na 1ª execução real: item de post do instagram-scraper com `url` (ou `shortCode`),
// `ownerUsername` e `inputUrl`; `resultsLimit` vale por URL de perfil. Comentário: `postUrl` ou `inputUrl`
// apontando para o post (é o que liga o comentário ao concorrente).
export const IG_AUDIENCE_POSTS_ACTOR = "apify~instagram-scraper";
export const COMPETITOR_POSTS_DEFAULT = 5;
export const COMPETITOR_POSTS_MAX = 12;

const competitorsOf = (config: SearchConfig | null | undefined): string[] =>
  [...new Set<string>((config?.instagram?.competitors || []).map((u: string) => String(u || "").trim().replace(/^@/, "").replace(/\/+$/, "").split("/").pop()!.toLowerCase()).filter(Boolean))];

export function competitorPostsInput(config: SearchConfig) {
  const n = Math.min(COMPETITOR_POSTS_MAX, Math.max(1, Number(config?.instagram?.competitor_posts) || COMPETITOR_POSTS_DEFAULT));
  return {
    directUrls: competitorsOf(config).map((u) => `https://www.instagram.com/${u}/`),
    resultsType: "posts",
    resultsLimit: n,
    addParentData: false,
  };
}

const ownerFromUrl = (u: unknown): string => String(u || "").match(/instagram\.com\/([\w.]{1,30})\/?(?:$|[?#])/i)?.[1]?.toLowerCase() || "";

// Posts → { url do post: @dono }. Ignora item sem URL (o ator às vezes devolve o perfil).
export function competitorPostUrls(items: InstagramItem[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of items) {
    const url = p.url || (p.shortCode ? `https://www.instagram.com/p/${p.shortCode}/` : "");
    if (!url || !/\/(p|reel)\//.test(url)) continue;
    const owner = String(p.ownerUsername || ownerFromUrl(p.inputUrl) || "").toLowerCase();
    out.set(url, owner);
  }
  return out;
}

export function competitorCommentsInput(postUrls: string[], maxItems: number) {
  return { directUrls: postUrls, resultsLimit: Math.max(10, Math.ceil(maxItems / Math.max(1, postUrls.length))) };
}

const postKey = (u: unknown) => String(u || "").replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();

// Comentários → leads. O próprio concorrente (respondendo) não entra; uma pessoa por @.
export function mapInstagramAudience(comments: InstagramCommentItem[], posts: Map<string, string>, config: SearchConfig = {}): Person[] {
  const competitors = new Set(competitorsOf(config));
  const ownerByPost = new Map([...posts].map(([u, o]) => [postKey(u), o]));
  const out: Person[] = [];
  const seen = new Set<string>();
  for (const c of comments) {
    const username = String(c.ownerUsername || c.owner?.username || "");
    const key = username.toLowerCase();
    if (!username || seen.has(key) || competitors.has(key)) continue;
    const text = String(c.text || "").trim();
    if (!text) continue;
    seen.add(key);
    const postUrl = c.postUrl || c.inputUrl || "";
    const owner = ownerByPost.get(postKey(postUrl)) || (competitors.size === 1 ? [...competitors][0] : "");
    const of = owner ? `@${owner}` : "";
    out.push(commenterPerson(c, username, text, postUrl, config, "instagram_followers", of, of ? { competitor: of } : {}));
  }
  return out;
}

// ── Grupos de Facebook (apify/facebook-groups-scraper): só grupos públicos ──
export function facebookInput(config: SearchConfig, maxItems: number) {
  const urls: string[] = config.facebook?.group_urls || [];
  return {
    startUrls: urls.map((url) => ({ url })),
    resultsLimit: Math.max(10, Math.ceil(maxItems / Math.max(1, urls.length))),
    viewOption: "CHRONOLOGICAL",
    onlyPostsNewerThan: `${config.facebook?.newer_than_days || 30} days`,
  };
}

export const facebookTerms = (config: SearchConfig | null | undefined): string[] =>
  [config?.query, ...(config?.persona?.keywords || [])].filter(Boolean).map((t: unknown) => String(t));

// `byKeyword`: sem IA, corta aqui por radical sem acento ("alugar" casa "aluguel"). Com IA de intenção,
// quem chama passa false e o corte é feito por ela (lê o sentido, não a palavra).
export function mapFacebook(items: FacebookPostItem[], config: SearchConfig, byKeyword = true): Person[] {
  const terms = facebookTerms(config);
  return items
    .filter((p): p is FacebookPostItem & { user: { name: string } } => !!p.user?.name)
    // Sem termo, todo autor entra; com termo, só quem falou do assunto no post.
    .filter((p) => !byKeyword || !terms.length || matchesKeywords(p.text, terms))
    .map((p) => ({
      name: p.user.name,
      city: "",
      facebook: p.user.profileUrl || "",
      phone: phoneFromText(p.text) || "",
      bio: (p.text || "").slice(0, 500),
      _source: "facebook_groups",
      _provider_ref: p.url || p.user.id,
      custom_fields: {
        post_url: p.url || "",
        post_time: p.time || "",
        ...inferredCity(p.location, cityOf(config)),
        discovery_context: discoveryPart({ snippet: p.text, url: p.url, group: p.groupTitle || p.inputUrl || p.facebookUrl || "", author: p.user.name, kind: p.text ? "post" : "sintetico" }),
      },
    }));
}

// ── Google Maps (compass/crawler-google-places) ──
export function mapsInput(config: SearchConfig, maxItems: number) {
  const searchTerms = config.maps?.search_terms;
  const terms: string[] = searchTerms?.filter(Boolean)?.length ? searchTerms : [config.query].filter((q): q is string => Boolean(q));
  const location = config.location?.person_locations?.join(", ") || (config.location?.country === "PT" ? "Portugal" : "Brasil");
  return {
    searchStringsArray: terms,
    locationQuery: location,
    maxCrawledPlacesPerSearch: Math.ceil(maxItems / Math.max(1, terms.length)),
    language: "pt-BR",
    scrapeContacts: true,
  };
}

export function mapMaps(items: MapsPlaceItem[]): Person[] {
  return items.filter((p): p is MapsPlaceItem & { title: string } => !!p.title).map((p) => ({
    name: p.title,
    company: p.title,
    title: p.categoryName || "",
    city: p.city || "",
    phone: p.phoneUnformatted || p.phone || "",
    website: p.website || "",
    instagram: p.instagrams?.[0] || "",
    facebook: p.facebooks?.[0] || "",
    email: p.emails?.[0] || "",
    _source: "google_maps",
    _provider_ref: p.placeId || p.url,
    custom_fields: {
      address: p.address || "", maps_url: p.url || "", rating: p.totalScore ?? null, reviews: p.reviewsCount ?? null,
      discovery_context: discoveryPart({
        snippet: [p.categoryName, p.totalScore ? `nota ${String(p.totalScore).replace(".", ",")} (${p.reviewsCount ?? 0} avaliações)` : "", p.address].filter(Boolean).join(" · "),
        url: p.url, group: p.searchString || "", kind: "bio",
      }),
    },
  }));
}

// Termo de busca das redes sociais: profissão, palavra-chave e cidade.
export function socialQuery(config: SearchConfig | null | undefined): string {
  const persona: NonNullable<SearchConfig["persona"]> = config?.persona || {};
  const parts = [
    ...(persona.titles || []), ...(persona.professions || []), ...(persona.specialties || []),
    ...(persona.interests || []), ...(persona.keywords || []), config?.location?.person_locations?.[0],
  ].filter(Boolean);
  const q = parts.length ? [...new Set(parts)].join(" ") : config?.query || "profissional";
  return String(q).slice(0, 200);
}

// ── X / Twitter (apidojo/tweet-scraper): autores de tweets recentes sobre o termo, US$ 0,40/1.000 tweets ──
export function twitterInput(config: SearchConfig, maxTweets: number) {
  return { searchTerms: [socialQuery(config)], maxItems: maxTweets, sort: "Latest", tweetLanguage: config?.location?.country === "US" ? "en" : "pt" };
}

export function mapTwitter(items: TweetItem[], config: SearchConfig): Person[] {
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const t of items) {
    const a: NonNullable<TweetItem["author"]> = t.author || {};
    const handle = a.userName || t.user?.screen_name || "";
    if (!handle || seen.has(handle.toLowerCase())) continue;
    seen.add(handle.toLowerCase());
    const bio = String(a.description || t.user?.description || "").slice(0, 500);
    out.push({
      name: a.name || t.user?.name || handle,
      city: "",
      phone: phoneFromText(bio) || "",
      email: emailFromText(bio) || "",
      bio,
      _source: "twitter",
      _provider_ref: handle,
      custom_fields: {
        twitter_handle: handle,
        source_url: `https://x.com/${handle}`,
        followers: a.followers ?? t.user?.followers_count ?? null,
        tweet: String(t.text || "").slice(0, 300),
        tweet_url: t.url || "",
        ...inferredCity(a.location, t.user?.location, cityOf(config)),
        discovery_context: discoveryPart({ snippet: t.text || bio, url: t.url || `https://x.com/${handle}`, group: socialQuery(config), author: handle, kind: t.text ? "post" : bio ? "bio" : "sintetico" }),
      },
    });
  }
  return out;
}

// ── TikTok (clockworks/tiktok-scraper): perfis pela busca de usuários ──
export function tiktokInput(config: SearchConfig, maxItems: number) {
  return { searchQueries: [socialQuery(config)], resultsPerPage: maxItems, searchSection: "/user", shouldDownloadVideos: false, shouldDownloadCovers: false };
}

export function mapTiktok(items: TiktokItem[], config: SearchConfig): Person[] {
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const r of items) {
    const m: TiktokAuthor = r.authorMeta || r.author || {};
    const handle = r.uniqueId || m.name || m.uniqueId || "";
    if (!handle || seen.has(handle.toLowerCase())) continue;
    seen.add(handle.toLowerCase());
    const bio = String(r.signature || m.signature || "").slice(0, 500);
    const rawLink = r.bioLink?.link ?? m.bioLink ?? "";
    const link = typeof rawLink === "string" ? rawLink : "";
    out.push({
      name: r.nickname || m.nickName || m.nickname || handle,
      city: "",
      phone: phoneFromText(bio, link) || "",
      email: emailFromText(bio) || "",
      website: typeof link === "string" ? link : "",
      bio,
      _source: "tiktok",
      _provider_ref: handle,
      custom_fields: {
        tiktok_handle: handle,
        source_url: `https://www.tiktok.com/@${handle}`,
        followers: r.fans ?? m.fans ?? null,
        hearts: r.heart ?? m.heart ?? null,
        ...inferredCity(cityOf(config)),
        discovery_context: discoveryPart({ snippet: r.text || bio, url: r.webVideoUrl || `https://www.tiktok.com/@${handle}`, group: socialQuery(config), author: handle, kind: r.text ? "post" : bio ? "bio" : "sintetico" }),
      },
    });
  }
  return out;
}

// ── Enriquecimento de um contato ──

// "https://www.instagram.com/ana.souza/" ou "@ana.souza" viram "ana.souza".
export function instagramHandle(raw: unknown): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const m = s.match(/instagram\.com\/([\w.]{1,30})/i);
  const h = (m ? m[1] : s.replace(/^@/, "")).toLowerCase();
  return /^[\w.]{1,30}$/.test(h) && !["p", "reel", "explore"].includes(h) ? h : null;
}

export interface ProfileContact { phone?: string; email?: string; website?: string; bio?: string; followers?: number | null; is_business?: boolean }

// apify/instagram-profile-scraper: ~US$ 2,60/1.000 perfis. Recebe o item cru do dataset (unknown).
export function mapInstagramProfile(item: unknown): ProfileContact | null {
  if (!item) return null;
  const p = item as InstagramItem;
  const bio = p.biography || "";
  return {
    phone: phoneFromText(bio, p.externalUrl, p.businessPhoneNumber, p.contactPhoneNumber) || undefined,
    email: (p.businessEmail || p.publicEmail || emailFromText(bio) || undefined)?.toLowerCase(),
    website: p.externalUrl || undefined,
    bio: bio || undefined,
    followers: p.followersCount ?? null,
    is_business: !!p.isBusinessAccount,
  };
}

// vdrmota/contact-info-scraper: lê o site e as páginas de contato.
export function mapContactPages(rawItems: readonly unknown[]): ProfileContact & { all_phones: string[]; all_emails: string[] } {
  const items = rawItems as readonly ContactPageItem[];
  const phones: string[] = [];
  const emails: string[] = [];
  for (const it of items) {
    for (const raw of [...(it.whatsapps || []), ...(it.phones || []), ...(it.phonesUncertain || [])]) {
      const n = phoneFromText(String(raw)) || normalizePhone(String(raw));
      if (n) phones.push(n);
    }
    for (const e of it.emails || []) {
      const ok = emailFromText(String(e));
      if (ok) emails.push(ok);
    }
  }
  const all_phones = [...new Set(phones)];
  const all_emails = [...new Set(emails)];
  return { phone: all_phones[0], email: all_emails[0], all_phones: all_phones.slice(0, 5), all_emails: all_emails.slice(0, 5) };
}
