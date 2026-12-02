// Contexto do contato, prompt e leitura da resposta da IA para os openers. Funções puras para dar para testar.
import { snippetKindOf, type SnippetKind } from "../_shared/providers/discovery.ts";

export type OpenerChannel = "whatsapp" | "email";
export type OpenerMode = "b2b" | "b2c";

export interface DiscoveryContext {
  source?: string;
  snippet?: string;
  url?: string;
  group?: string;
  found_at?: string;
  intent?: string;
  snippet_kind?: SnippetKind;
}

// Só post e comentário foram escritos pela pessoa: só esses podem ser citados.
export const quotableKind = (k: SnippetKind | null): boolean => k === "post" || k === "comentario";

export function triggerKind(c: OpenerContact): SnippetKind | null {
  const d = discoveryOf(c);
  return d ? snippetKindOf(d) : null;
}

export interface OpenerContact {
  name?: string | null;
  company?: string | null;
  city?: string | null;
  tags?: string[] | null;
  source?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

// Resumo da empresa: companies.ai_summary (conta global) ou, sem ela, lead_companies.ai_summary.
export interface OpenerCompany {
  name?: string | null;
  ai_summary?: string | null;
  industry?: string | null;
  employees_range?: string | null;
}

// Mesma lista de src/lib/providers.ts (audience só "b2c"): pessoa física, sem empresa no meio.
export const B2C_SOURCES = new Set([
  "instagram", "instagram_comments", "instagram_followers", "facebook_groups", "twitter", "tiktok", "tavily",
]);

// Ordem: parâmetro explícito → público gravado na descoberta → fonte → tem empresa? b2b : b2c.
export function resolveMode(c: OpenerContact, param?: unknown): OpenerMode {
  if (param === "b2b" || param === "b2c") return param;
  const cf = c.custom_fields || {};
  if (cf.audience === "b2b" || cf.audience === "b2c") return cf.audience;
  const source = String(c.source || cf.source || "");
  if (B2C_SOURCES.has(source)) return "b2c";
  return c.company ? "b2b" : "b2c";
}

export function discoveryOf(c: OpenerContact): DiscoveryContext | null {
  const d = (c.custom_fields || {}).discovery_context;
  if (!d || typeof d !== "object") return null;
  const ctx = d as DiscoveryContext;
  return ctx.snippet || ctx.group ? ctx : null;
}

const CF_LABELS: Array<[string, string]> = [
  ["title", "Cargo"],
  ["industry", "Setor"],
  ["category", "Categoria"],
  ["website", "Site"],
  ["instagram", "Instagram"],
  ["linkedin", "LinkedIn"],
  ["biography", "Bio"],
  ["bio", "Bio"],
  ["description", "Descrição"],
  ["followers", "Seguidores"],
  ["followersCount", "Seguidores"],
];

// B2C não fala de empresa nem de setor: a pessoa é a pessoa.
const B2C_SKIP = new Set(["Setor", "Site", "LinkedIn"]);

const SOURCE_NAMES: Record<string, string> = {
  instagram: "Instagram", instagram_comments: "comentário no Instagram", instagram_followers: "Instagram",
  facebook_groups: "grupo de Facebook", twitter: "X (Twitter)", tiktok: "TikTok", tavily: "página na web",
  linkedin: "LinkedIn", apollo: "Apollo", vibe: "Vibe", crustdata: "LinkedIn", pdl_search: "base de dados",
  google_maps: "Google Maps", firecrawl: "página na web",
};

// Só o que ajuda a personalizar; texto longo é cortado para não gastar token à toa.
export function contactContext(c: OpenerContact, company: OpenerCompany | null = null, mode: OpenerMode = "b2b"): string {
  const parts: string[] = [];
  if (c.name && c.name !== "Sem nome") parts.push(`Nome: ${c.name}`);
  if (mode === "b2b" && c.company) parts.push(`Empresa: ${c.company}`);
  if (c.city) parts.push(`Cidade: ${c.city}`);
  if (c.tags?.length) parts.push(`Tags: ${c.tags.slice(0, 8).join(", ")}`);
  const cf = c.custom_fields || {};
  const seen = new Set<string>();
  for (const [key, label] of CF_LABELS) {
    const v = cf[key];
    if (v === undefined || v === null || v === "" || seen.has(label)) continue;
    if (typeof v !== "string" && typeof v !== "number") continue;
    if (mode === "b2c" && B2C_SKIP.has(label)) continue;
    seen.add(label);
    parts.push(`${label}: ${String(v).slice(0, 300)}`);
  }
  if (mode === "b2b" && company) {
    if (company.industry && !seen.has("Setor")) parts.push(`Setor da empresa: ${company.industry}`);
    if (company.employees_range) parts.push(`Porte: ${company.employees_range}`);
    if (company.ai_summary) parts.push(`Resumo da empresa: ${String(company.ai_summary).slice(0, 500)}`);
  }
  const d = discoveryOf(c);
  if (d) {
    const kind = snippetKindOf(d);
    // Público de concorrente: o @ do concorrente não entra (a abertura não fala do concorrente).
    const group = d.source === "instagram_followers" ? "" : d.group;
    const where = [SOURCE_NAMES[d.source || ""] || d.source, group].filter(Boolean).join(" · ");
    if (quotableKind(kind)) {
      parts.push(`GATILHO (onde e por que a pessoa apareceu): ${where || "descoberta"}`);
      if (d.snippet) parts.push(`Trecho ${kind === "comentario" ? "do comentário" : "do post"} que a pessoa escreveu: "${String(d.snippet).slice(0, 280)}"`);
      if (d.found_at) parts.push(`Quando: ${String(d.found_at).slice(0, 10)}`);
    } else if (kind === "bio") {
      // Perfil é contexto, não conversa: a pessoa não escreveu isso para ninguém.
      if (d.snippet) parts.push(`Perfil (contexto, não é post nem mensagem): "${String(d.snippet).slice(0, 280)}"`);
    }
    // sintetico: texto que nós montamos. Não vai para a IA, para ela não ter o que citar.
  }
  return parts.join("\n");
}

// Regra do gatilho por tipo de trecho. Só post/comentário pode ser citado.
export function triggerRule(kind: SnippetKind | null): string {
  if (quotableKind(kind)) {
    return `- GATILHO: os dados trazem onde a pessoa apareceu e o trecho que ela escreveu (${kind === "comentario" ? "um comentário" : "um post"}). Cite esse gatilho concreto em até 1 frase
  (ex.: o post, o comentário, a pergunta no grupo). Não copie o trecho inteiro, não diga que "monitorou" ou "raspou".`;
  }
  if (kind === "bio") {
    return `- PERFIL: o trecho é a bio ou um dado do perfil, não algo que a pessoa escreveu para alguém. Use só como contexto para
  personalizar. NUNCA diga "você escreveu", "vi seu post", "vi seu comentário" nem trate o perfil como mensagem.`;
  }
  if (kind === "sintetico") {
    return `- ORIGEM SEM TRECHO: não sabemos o que a pessoa escreveu. NUNCA cite como você a encontrou e NUNCA diga "vi que você segue @...",
  "vi que você curtiu", "vi seu post", "vi seu comentário" ou "você escreveu". Personalize só pelo que existe nos dados.`;
  }
  return `- Sem gatilho nos dados: personalize pelo que existe, sem inventar contexto.`;
}

export function systemPrompt(channel: OpenerChannel, hint: string, mode: OpenerMode, kind: SnippetKind | null): string {
  const canal = channel === "email"
    ? `E-MAIL frio. Corpo curto (3 a 6 linhas), sem assunto (o assunto é escrito à parte), sem assinatura longa.`
    : `WHATSAPP. Mensagem curta (2 a 4 linhas). Use só formatação do WhatsApp (*negrito*, _itálico_), nunca Markdown.`;
  const publico = mode === "b2c"
    ? `PÚBLICO: pessoa física (B2C). Fale como gente falando com gente: nada de "sua empresa", "seu negócio",
"problema do setor" ou jargão de vendas. Não trate a pessoa como empresa nem como decisor.`
    : `PÚBLICO: empresa (B2B). Fale com o decisor pelo cargo dele, cite a empresa e use o resumo da empresa
quando houver para mostrar que você entendeu o que ela faz.`;
  const gatilho = triggerRule(kind);
  const angulos = mode === "b2c"
    ? "curiosidade, algo específico que a pessoa disse ou mostrou, oferta de ajuda leve"
    : "curiosidade, elogio específico à empresa, desafio comum do cargo";
  return `Você escreve mensagens de primeira abordagem (prospecção fria) para o mercado brasileiro.
Canal: ${canal}
${publico}

REGRAS:
- Tom de pessoa real: casual e profissional. Nada de "Prezado(a)".
- Use os dados do contato para personalizar. Não invente fato que não está nos dados.
${gatilho}
- No máximo 1 emoji. Não pareça template.
- Termine com uma pergunta simples que convide a responder.
- Gere 3 versões com abordagens diferentes (${angulos}).
- Não use variáveis como {{nome}} nem spintax; escreva o texto final.
${hint ? `\nCONTEXTO DE QUEM ESTÁ ENVIANDO: ${hint.slice(0, 1500)}` : ""}`;
}

// Prompt completo de um contato: o que vai para a IA. Uma porta só, testável.
export function buildOpenerMessages(
  c: OpenerContact, opts: { channel: OpenerChannel; hint: string; mode?: unknown; company?: OpenerCompany | null },
): { mode: OpenerMode; messages: Array<{ role: "system" | "user"; content: string }> } {
  const mode = resolveMode(c, opts.mode);
  const context = contactContext(c, opts.company ?? null, mode);
  return {
    mode,
    messages: [
      { role: "system", content: systemPrompt(opts.channel, opts.hint, mode, triggerKind(c)) },
      { role: "user", content: `Dados do contato:\n${context || "(sem dados além do contato existir)"}\n\nGere os 3 openers.` },
    ],
  };
}

// A IA responde pela ferramenta (arguments) ou, se ignorar, em texto com JSON.
interface AiChatResponse {
  choices?: Array<{ message?: { tool_calls?: Array<{ function?: { arguments?: unknown } }>; content?: unknown } }>;
}

export function parseOpeners(aiData: unknown): string[] {
  const msg = (aiData as AiChatResponse | null | undefined)?.choices?.[0]?.message;
  const raw = msg?.tool_calls?.[0]?.function?.arguments ?? msg?.content ?? "";
  let list: unknown = null;
  try {
    const text = typeof raw === "string" ? raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim() : raw;
    const parsed: unknown = typeof text === "string" ? JSON.parse(text) : text;
    list = Array.isArray(parsed) ? parsed : (parsed as { openers?: unknown } | null)?.openers;
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter((s) => s.length > 5)
    .slice(0, 3);
}
