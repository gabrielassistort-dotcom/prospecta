// Contexto da descoberta: de onde a pessoa veio e o trecho que a revelou (post, tweet, comentário,
// legenda, página). Vai para contacts.custom_fields.discovery_context e alimenta a abertura por IA.
// Funções puras: não mudam a entrada.
import type { Person } from "./core.ts";

export type Intent = "procura" | "oferece" | "outro";

// O que é o trecho, para a abertura saber se pode citar:
// - post / comentario: a pessoa escreveu (pode citar, "vi seu post");
// - bio: texto de perfil ou dado declarado (contexto, sem "você escreveu");
// - sintetico: texto que NÓS montamos (ex.: "Perfil que o Instagram relaciona a @X"). Nunca citar.
export type SnippetKind = "post" | "comentario" | "bio" | "sintetico";
export const SNIPPET_KINDS: readonly SnippetKind[] = ["post", "comentario", "bio", "sintetico"];
export const isSnippetKind = (v: unknown): v is SnippetKind => typeof v === "string" && (SNIPPET_KINDS as readonly string[]).includes(v);

export interface DiscoveryContext {
  source: string;
  snippet: string;
  url: string;
  group: string;
  found_at: string;
  snippet_kind: SnippetKind;
  author?: string;
  intent?: Intent;
}

export const SNIPPET_MAX = 280;

// Uma linha só, sem espaço sobrando, cortada em 280 com reticências.
export function snippetOf(raw: unknown, max = SNIPPET_MAX): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

// O que o mapeador da fonte sabe; source e found_at são completados em finalizeDiscovery.
export function discoveryPart(p: { snippet?: unknown; url?: unknown; group?: unknown; author?: unknown; intent?: Intent; kind?: SnippetKind }): Partial<DiscoveryContext> {
  const out: Partial<DiscoveryContext> = {
    snippet: snippetOf(p.snippet),
    url: String(p.url ?? "").trim(),
    group: snippetOf(p.group, 120),
  };
  if (p.kind) out.snippet_kind = p.kind;
  if (p.author) out.author = String(p.author);
  if (p.intent) out.intent = p.intent;
  return out;
}

const firstUrl = (p: Partial<Person>): string =>
  p.linkedin_url || p.instagram || p.facebook || p.website || "";

// Contato antigo (sem snippet_kind): deduz pela fonte e pelo texto que nós mesmos fabricávamos.
const POST_SOURCES = new Set(["facebook_groups", "twitter"]);
export function snippetKindOf(ctx: { snippet_kind?: unknown; snippet?: unknown; source?: unknown } | null | undefined): SnippetKind {
  if (!ctx) return "sintetico";
  if (isSnippetKind(ctx.snippet_kind)) return ctx.snippet_kind;
  const snippet = String(ctx.snippet ?? "").trim();
  const source = String(ctx.source ?? "");
  if (!snippet || /^Perfil que o Instagram relaciona/i.test(snippet) || source === "instagram_followers") return "sintetico";
  if (source === "instagram_comments") return "comentario";
  if (POST_SOURCES.has(source)) return "post";
  return "bio";
}

// Toda pessoa sai da busca com discovery_context completo. Sem trecho da fonte, usa bio ou cargo.
export function finalizeDiscovery<T extends Partial<Person>>(person: T, source: string, nowIso: string): T {
  const cf = person.custom_fields || {};
  const prev = (cf.discovery_context || {}) as Partial<DiscoveryContext>;
  const snippet = prev.snippet || snippetOf(
    person.bio || (person as { company_description?: string }).company_description || [person.title, person.company].filter(Boolean).join(" · "),
  );
  const ctx: DiscoveryContext = {
    source: prev.source || person._source || source,
    snippet,
    url: prev.url || String(cf.source_url || cf.post_url || firstUrl(person) || ""),
    group: prev.group || "",
    found_at: prev.found_at || nowIso,
    // Trecho que veio do perfil (bio, cargo, descrição) é dado declarado; sem trecho, nada a citar.
    snippet_kind: isSnippetKind(prev.snippet_kind) ? prev.snippet_kind : prev.snippet ? snippetKindOf({ ...prev, source: prev.source || person._source || source }) : snippet ? "bio" : "sintetico",
    ...(prev.author ? { author: prev.author } : {}),
    ...(prev.intent ? { intent: prev.intent } : {}),
  };
  return { ...person, custom_fields: { ...cf, discovery_context: ctx } };
}
