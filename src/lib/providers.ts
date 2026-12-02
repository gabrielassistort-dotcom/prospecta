// Catálogo dos provedores de prospecção. Fonte única de nome, papel, preço e link
// para onboarding, Configurações e a tela de busca.

export type ProviderId = "zerobounce" | "apify" | "crustdata" | "pdl" | "lusha" | "apollo" | "tavily" | "resend" | "firecrawl" | "google_maps";
// discovery: monta a lista · company: completa dados da empresa · phone: cascata de telefone · email: envio e verificação.
export type ProviderRole = "discovery" | "company" | "phone" | "email";

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  roles: ProviderRole[];
  tagline: string;
  pricing: string;
  keyLabel: string;
  keyPlaceholder: string;
  keyUrl: string;
  recommended: boolean;
  caveat?: string;
  /** Fora do destaque: não aparece no assistente de configuração e, em Integrações, fica recolhido em "Opcional". */
  secondary?: boolean;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "apify",
    name: "Apify",
    roles: ["discovery"],
    tagline: "LinkedIn, Instagram, grupos públicos de Facebook e Google Maps, sem login.",
    pricing: "US$ 0,003 a 0,05 por pessoa · plano Starter US$ 19/mês",
    keyLabel: "API token",
    keyPlaceholder: "apify_api_...",
    keyUrl: "https://console.apify.com/settings/integrations",
    recommended: true,
    caveat: "O telefone só vem quando a pessoa publicou na bio ou na página.",
  },
  {
    id: "crustdata",
    name: "Crustdata",
    roles: ["discovery", "phone"],
    tagline: "Perfis do LinkedIn atualizados, com sinal de troca de emprego.",
    pricing: "Busca 0,03 crédito/resultado · perfil 1 + telefone 2 créditos",
    keyLabel: "API token",
    keyPlaceholder: "Token da Crustdata",
    keyUrl: "https://crustdata.com/dashboard/api",
    recommended: false,
    caveat: "Não publica o preço em dólar do crédito; o tempo real é plano de quatro dígitos.",
  },
  {
    id: "lusha",
    name: "Lusha",
    roles: ["phone"],
    tagline: "Telefone e e-mail por LinkedIn ou nome + empresa.",
    pricing: "~US$ 0,45 por telefone · cobra 1 crédito mesmo quando não acha",
    keyLabel: "API key",
    keyPlaceholder: "Chave da Lusha",
    keyUrl: "https://dashboard.lusha.com/enrich/api",
    recommended: false,
    caveat: "Cobra a consulta mesmo sem resultado e a cobertura no Brasil é fraca: deixe no fim da cascata.",
  },
  {
    id: "pdl",
    name: "People Data Labs",
    roles: ["phone"],
    tagline: "Enriquecimento de pessoa por LinkedIn, e-mail ou nome + empresa.",
    pricing: "US$ 0,28 por pessoa com celular · mínimo US$ 98/mês",
    keyLabel: "API key",
    keyPlaceholder: "Chave da People Data Labs",
    keyUrl: "https://dashboard.peopledatalabs.com/api-keys",
    recommended: false,
    caveat: "Só cobra quando devolve celular, mas a base brasileira tem pouco celular.",
  },
  {
    id: "apollo",
    name: "Apollo",
    roles: ["discovery"],
    tagline: "Pessoas por cargo, senioridade e empresa, com e-mail e celular.",
    pricing: "Planos a partir de US$ 49/mês · 1 crédito por e-mail · 8 créditos por celular achado",
    keyLabel: "API key",
    keyPlaceholder: "Chave da Apollo.io",
    keyUrl: "https://app.apollo.io/#/settings/integrations/api",
    recommended: true,
    caveat: "O plano free bloqueia a API de busca. O celular chega alguns minutos depois da busca (8 créditos por celular achado; sem número, não cobra) e precisa de créditos de celular no plano.",
  },
  {
    id: "tavily",
    name: "Tavily",
    roles: ["discovery"],
    tagline: "Busca na web por páginas com telefone, e-mail e Instagram. Bom para profissionais liberais.",
    pricing: "1.000 créditos grátis/mês · busca avançada = 2 créditos",
    keyLabel: "API key",
    keyPlaceholder: "tvly-...",
    keyUrl: "https://app.tavily.com/home",
    recommended: false,
    caveat: "Lê páginas públicas: o nome vem do título da página e nem sempre é de uma pessoa.",
  },
  {
    id: "resend",
    name: "Resend",
    roles: ["email"],
    tagline: "Canal de envio de e-mail das abordagens.",
    pricing: "3.000 e-mails grátis/mês",
    keyLabel: "API key",
    keyPlaceholder: "re_...",
    keyUrl: "https://resend.com/api-keys",
    recommended: false,
    caveat: "Verifique um domínio no Resend antes de enviar.",
  },
  {
    id: "zerobounce",
    name: "ZeroBounce",
    roles: ["email"],
    tagline: "Verifica o e-mail antes do envio frio. Só endereço válido recebe.",
    pricing: "100 verificações grátis/mês · ~US$ 0,008 por e-mail",
    keyLabel: "API key",
    keyPlaceholder: "Chave da ZeroBounce",
    keyUrl: "https://www.zerobounce.net/members/apikey",
    recommended: false,
    secondary: true,
    caveat: "Sem verificação, bounce acima de 2% derruba a entrega do domínio no Gmail e no Outlook.",
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    roles: ["discovery"],
    tagline: "Busca na web com extração por IA: páginas que citam o público (B2B) e pesquisa restrita a um site.",
    pricing: "500 créditos grátis · ~5 créditos por resultado · planos a partir de US$ 16/mês",
    keyLabel: "API key",
    keyPlaceholder: "fc-...",
    keyUrl: "https://www.firecrawl.dev/app/api-keys",
    recommended: false,
    caveat: "Lê páginas públicas: o resultado depende do que está escrito no site.",
  },
  {
    id: "google_maps",
    name: "Google Maps (Places)",
    roles: ["company"],
    tagline: "Completa telefone, site e endereço da empresa pelo Google Meu Negócio, no enriquecimento.",
    pricing: "US$ 200 de crédito mensal do Google Cloud · ~US$ 0,032 por consulta",
    keyLabel: "API key",
    keyPlaceholder: "AIza...",
    keyUrl: "https://console.cloud.google.com/google/maps-apis/credentials",
    recommended: false,
    caveat: "Habilite a Places API (New) no projeto do Google Cloud e restrinja a chave a essa API.",
  },
];

export const providerById = (id: string): ProviderInfo | undefined => PROVIDERS.find((p) => p.id === id);

export type Audience = "b2b" | "b2c";

// Fontes de busca (lead_searches.source). `provider` é a chave que precisa estar conectada.
// `audience`: para qual público a fonte rende (empresa/decisor ou pessoa física).
export interface SearchSource {
  value: string;
  label: string;
  desc: string;
  provider: ProviderId;
  costHint: string;
  audience: Audience[];
}

export const SEARCH_SOURCES: SearchSource[] = [
  { value: "linkedin", label: "LinkedIn", desc: "Pessoas por cargo, palavra-chave e cidade", provider: "apify", costHint: "~US$ 0,008/pessoa", audience: ["b2b", "b2c"] },
  { value: "apollo", label: "Apollo", desc: "Pessoas por cargo, senioridade e empresa (B2B)", provider: "apollo", costHint: "1 crédito/e-mail · 8/celular", audience: ["b2b"] },
  { value: "instagram", label: "Instagram", desc: "Posts de uma hashtag, perfis por @ ou busca; bio pode ter WhatsApp", provider: "apify", costHint: "~US$ 0,003/perfil", audience: ["b2c"] },
  { value: "instagram_comments", label: "Comentaram no post", desc: "Quem comentou num post do Instagram; o comentário vira o gatilho", provider: "apify", costHint: "~US$ 0,002/comentário", audience: ["b2c"] },
  { value: "instagram_followers", label: "Público de concorrente", desc: "Quem comentou nos posts recentes do @concorrente; o comentário vira o gatilho", provider: "apify", costHint: "~US$ 0,003/concorrente", audience: ["b2c"] },
  { value: "facebook_groups", label: "Grupos de Facebook", desc: "Posts de grupos públicos com intenção", provider: "apify", costHint: "~US$ 0,004/post", audience: ["b2c"] },
  { value: "twitter", label: "X / Twitter", desc: "Quem publicou sobre o assunto; bio pode ter contato", provider: "apify", costHint: "~US$ 0,0004/tweet", audience: ["b2c"] },
  { value: "tiktok", label: "TikTok", desc: "Perfis pela busca de usuários; bio pode ter contato", provider: "apify", costHint: "~US$ 0,005/perfil", audience: ["b2c"] },
  { value: "google_maps", label: "Google Maps", desc: "Negócios locais com telefone e site", provider: "apify", costHint: "~US$ 0,005/lugar", audience: ["b2b", "b2c"] },
  { value: "tavily", label: "Busca na web (Tavily)", desc: "Páginas com telefone, e-mail e Instagram", provider: "tavily", costHint: "2 créditos/busca", audience: ["b2c"] },
  { value: "pdl_search", label: "People Data Labs", desc: "Pessoas por cargo e cidade", provider: "pdl", costHint: "~US$ 0,28/pessoa", audience: ["b2b", "b2c"] },
  { value: "crustdata", label: "Crustdata", desc: "Perfis do LinkedIn com filtros de carreira", provider: "crustdata", costHint: "0,03 crédito/resultado", audience: ["b2b"] },
  { value: "firecrawl", label: "Busca na web", desc: "Firecrawl: páginas que citam o público", provider: "firecrawl", costHint: "5 créditos/resultado", audience: ["b2b"] },
  { value: "firecrawl_site", label: "Web + domínio fixo", desc: "Firecrawl restrito a um site", provider: "firecrawl", costHint: "5 créditos/resultado", audience: ["b2b"] },
];

// Porte da empresa, no formato que o servidor traduz para o Apollo (_shared/providers/icp.ts).
export const EMPLOYEE_RANGES: { value: string; label: string }[] = [
  { value: "1-10", label: "1–10" },
  { value: "11-50", label: "11–50" },
  { value: "51-200", label: "51–200" },
  { value: "201-500", label: "201–500" },
  { value: "501-1000", label: "501–1.000" },
  { value: "1001-5000", label: "1.001–5.000" },
  { value: "5001-10000", label: "5.001–10.000" },
  { value: "10001+", label: "10.001+" },
];

export const sourcesFor = (audience: Audience): SearchSource[] => SEARCH_SOURCES.filter((s) => s.audience.includes(audience));

// Rótulos de buscas antigas continuam legíveis no histórico.
export const SOURCE_LABELS: Record<string, string> = {
  ...Object.fromEntries(SEARCH_SOURCES.map((s) => [s.value, s.label])),
  apollo_firecrawl: "Apollo + Firecrawl (descontinuado)",
  vibe: "Vibe Prospecting (descontinuada)",
  // Origem das listas (contact_lists.source): o que a tela grava ao criar a lista.
  "lead-search": "Busca de leads",
  manual: "Manual",
  importacao: "Importação",
  scraping: "Busca de leads",
  misto: "Mista",
};

export const sourceLabel = (value: string): string => SOURCE_LABELS[value] || value;

// Fonte, provedor ou canal → id do logo oficial em components/brand/brand-icon (DS Viver de IA: ferramenta sempre com logo).
// Fonte que não é marca (manual, import, csv) devolve null e fica só com o nome.
const BRAND_DIRETA = new Set(["linkedin", "apollo", "tiktok", "tavily", "vibe", "crustdata", "apify", "lusha", "zerobounce", "resend", "whatsapp", "elevenlabs", "evolution"]);
export function sourceBrand(value: string | null | undefined): string | null {
  const v = (value || "").toLowerCase();
  if (!v) return null;
  if (v.startsWith("instagram")) return "instagram";
  if (v.startsWith("firecrawl")) return "firecrawl";
  if (v.startsWith("facebook")) return "facebook";
  if (v.startsWith("pdl")) return "pdl";
  if (v === "google_maps" || v === "google_places") return "googlemaps";
  if (v === "twitter" || v === "x") return "twitter";
  return BRAND_DIRETA.has(v) ? v : null;
}

export interface ProviderConnection {
  provider: ProviderId;
  enabled: boolean;
  status: "not_configured" | "connected" | "error";
  key_hint: string | null;
  account_info: Record<string, unknown>;
  phone_priority: number | null;
  last_tested_at: string | null;
  last_error: string | null;
}

export const isUsable = (c?: ProviderConnection): boolean => !!c && c.enabled && c.status === "connected";

// Ordem da cascata de telefone: só quem tem papel "phone", está ligado e conectado.
export function phoneWaterfall(connections: ProviderConnection[]): ProviderConnection[] {
  return connections
    .filter((c) => isUsable(c) && providerById(c.provider)?.roles.includes("phone"))
    .sort((a, b) => (a.phone_priority ?? 99) - (b.phone_priority ?? 99));
}

// Move um provedor uma posição na cascata e devolve a nova ordem de ids (imutável).
export function movePriority(order: ProviderId[], id: ProviderId, delta: -1 | 1): ProviderId[] {
  const i = order.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
