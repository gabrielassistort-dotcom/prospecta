// Funções puras para ler contatos do schema unificado (B2B + B2C).
// E-mail, cargo, redes e afins ficam em contacts.custom_fields (jsonb).

import type { Json } from "@/integrations/supabase/types";

export type LeadStatus =
  | "novo" | "contatado" | "respondeu" | "qualificado" | "reuniao" | "venda" | "perdido" | "optout";

export interface LeadStatusOption {
  value: LeadStatus;
  label: string;
  /** Bolinha do seletor e do cabeçalho da coluna. */
  dot: string;
  /** Pill canônica do DS para tabelas. */
  pill: string;
}

/**
 * Status único do lead (o mesmo check do banco, migration 20261021170000_eficacia).
 * Rampa navy pela etapa do funil: quanto mais avançado, mais tinta. Perdido recua; coral só no opt-out.
 */
export const LEAD_STATUSES: readonly LeadStatusOption[] = [
  { value: "novo", label: "Novo", dot: "bg-[var(--via-navy-14)]", pill: "pill" },
  { value: "contatado", label: "Contatado", dot: "bg-chart-4", pill: "pill pill--soft" },
  { value: "respondeu", label: "Respondeu", dot: "bg-chart-3", pill: "pill bg-[var(--via-navy-10)] border-[var(--via-navy-14)]" },
  { value: "qualificado", label: "Qualificado", dot: "bg-chart-2", pill: "pill bg-[var(--via-navy-14)] border-[var(--via-navy-20)]" },
  { value: "reuniao", label: "Reunião/visita", dot: "bg-chart-1", pill: "pill bg-[var(--via-navy-20)] border-[var(--via-navy-20)] text-foreground" },
  { value: "venda", label: "Venda", dot: "bg-[var(--via-navy)]", pill: "pill pill--solid" },
  { value: "perdido", label: "Perdido", dot: "bg-[var(--via-navy-10)]", pill: "pill border-dashed text-muted-foreground" },
  { value: "optout", label: "Opt-out", dot: "bg-destructive", pill: "pill pill--danger" },
];

/**
 * Status que a pessoa escolhe à mão (seletor, kanban). Opt-out fica fora: ele só entra pela ação
 * "Marcar opt-out", que chama suppress_contact e tira o contato de toda cadência e da base de envio.
 */
export const SELECTABLE_LEAD_STATUSES: readonly LeadStatusOption[] = LEAD_STATUSES.filter((s) => s.value !== "optout");

// Status antigos (antes do status único) continuam legíveis, caso apareçam em dado não migrado.
const LEGACY_STATUS_LABELS: Record<string, string> = {
  descartado: "Perdido",
  disparado: "Contatado",
  interessado: "Qualificado",
  convertido: "Venda",
  bloqueado: "Opt-out",
};

export function isLeadStatus(value: string): value is LeadStatus {
  return LEAD_STATUSES.some((s) => s.value === value);
}

export function isSelectableStatus(value: string): boolean {
  return SELECTABLE_LEAD_STATUSES.some((s) => s.value === value);
}

export function statusLabel(status: string): string {
  return LEAD_STATUSES.find((s) => s.value === status)?.label ?? LEGACY_STATUS_LABELS[status] ?? status;
}

export function statusDot(status: string): string {
  return LEAD_STATUSES.find((s) => s.value === status)?.dot ?? "bg-muted-foreground/40";
}

export function statusPill(status: string): string {
  return LEAD_STATUSES.find((s) => s.value === status)?.pill ?? "pill text-muted-foreground";
}

// Fontes conhecidas de contacts.source, para os filtros.
export const KNOWN_CONTACT_SOURCES: readonly string[] = [
  "apollo", "linkedin", "instagram", "google_maps", "tavily", "pdl_search", "twitter",
  "tiktok", "vibe", "crustdata", "firecrawl", "manual", "import",
];

export function asRecord(value: Json | Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

export function cfString(cf: Record<string, unknown>, key: string): string {
  const v = cf[key];
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  return "";
}

export interface ContactLike {
  name: string;
  phone: string;
  company: string | null;
  city: string | null;
  status: string;
  score: number;
  tags: string[] | null;
  source: string;
  custom_fields: Json | Record<string, unknown> | null;
  created_at: string;
}

export interface ContactExtras {
  email: string;
  title: string;
  linkedin: string;
  instagram: string;
  website: string;
  bio: string;
  followers: string;
  profilePic: string;
  enrichedAt: string;
  /** Telefone e e-mail gerais da empresa (não são do decisor): vêm da fonte ou do e-mail repetido na mesma empresa. */
  companyPhone: string;
  companyEmail: string;
  /** WhatsApp conferido na Evolution (contact-verify ou validação na geração da lista). */
  whatsappVerified: boolean;
  /** E-mail válido pela ZeroBounce ou domínio com MX (contact-verify). */
  emailVerified: boolean;
}

export function contactExtras(contact: Pick<ContactLike, "custom_fields">): ContactExtras {
  const cf = asRecord(contact.custom_fields);
  return {
    email: cfString(cf, "email"),
    title: cfString(cf, "title"),
    linkedin: cfString(cf, "linkedin") || cfString(cf, "linkedin_url"),
    instagram: cfString(cf, "instagram"),
    website: cfString(cf, "website"),
    bio: cfString(cf, "bio"),
    followers: cfString(cf, "followers"),
    profilePic: cfString(cf, "profile_pic") || cfString(cf, "profile_pic_url"),
    enrichedAt: cfString(cf, "enriched_at"),
    companyPhone: cfString(cf, "company_phone"),
    companyEmail: cfString(cf, "company_email"),
    whatsappVerified: asRecord(cf.whatsapp_check as Record<string, unknown> | null).status === "verificado",
    emailVerified:
      asRecord(cf.email_check as Record<string, unknown> | null).verdict === "valid" ||
      asRecord(cf.email_domain_check as Record<string, unknown> | null).status === "valido_dominio",
  };
}

// Campos de custom_fields que já aparecem em lugar próprio na tela.
export const KNOWN_EXTRA_KEYS: readonly string[] = [
  "email", "title", "linkedin", "linkedin_url", "instagram", "website", "bio", "followers",
  "profile_pic", "profile_pic_url", "enriched_at", "discovery_context", "decisores", "audience",
  "whatsapp_check", "email_check", "email_domain_check", "flowcrm", "nina", "receita", "situacao_cadastral", "contact_kind",
  "company_phone", "company_email",
];

export type ContactAudience = "b2b" | "b2c";

export const AUDIENCE_OPTIONS: ReadonlyArray<{ value: ContactAudience; label: string }> = [
  { value: "b2b", label: "Empresa (B2B)" },
  { value: "b2c", label: "Pessoa física (B2C)" },
];

/** B2C sem consentimento registrado não entra em campanha em massa (o servidor barra); 1 a 1 segue liberado. */
export function blocksMassCampaign(audience: string | null | undefined, legalBasis: string | null | undefined): boolean {
  return audience === "b2c" && legalBasis !== "consentimento";
}

export interface Decisor {
  nome: string;
  qualificacao: string;
}

/** custom_fields.decisores: sócios e administradores da Receita, [{ nome, qualificacao }]. Ignora item sem nome. */
export function parseDecisores(customFields: Json | null | undefined): Decisor[] {
  const raw = asRecord(customFields).decisores;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((d) => asRecord(d as Json))
    .map((d) => ({
      nome: typeof d.nome === "string" ? d.nome.trim() : "",
      qualificacao: typeof d.qualificacao === "string" ? d.qualificacao.trim() : "",
    }))
    .filter((d) => d.nome);
}

export function otherCustomFields(contact: Pick<ContactLike, "custom_fields">): Array<[string, string]> {
  const cf = asRecord(contact.custom_fields);
  return Object.entries(cf)
    .filter(([k, v]) => !KNOWN_EXTRA_KEYS.includes(k) && v !== null && v !== undefined && v !== "")
    .map(([k, v]): [string, string] => [k, typeof v === "object" ? JSON.stringify(v) : String(v)])
    .filter(([, v]) => v.length <= 500);
}

export function hasPhone(phone: string | null | undefined): boolean {
  return (phone ?? "").replace(/\D/g, "").length >= 8;
}

/** Só devolve URLs http(s); qualquer outro esquema vira undefined. */
export function safeUrl(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function instagramUrl(handleOrUrl: string): string | undefined {
  const v = handleOrUrl.trim();
  if (!v) return undefined;
  if (/instagram\.com/i.test(v)) return safeUrl(v);
  return safeUrl(`https://instagram.com/${v.replace(/^@/, "")}`);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((p) => p[0]).join("") || "?").toUpperCase();
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (size <= 0) return [items.slice()];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Remove caracteres que quebram o filtro `or=` do PostgREST. */
export function sanitizeSearchTerm(term: string): string {
  return term.replace(/[,()*%\\:"]/g, " ").replace(/\s+/g, " ").trim();
}

/* ── relatório por fonte das buscas ─────────────────────────── */

export interface SourceReport {
  source: string;
  found: number;
  error: string | null;
  excluded: number;
  icpRemoved: number;
  alreadySeen: number;
  /** Cascata de telefone: consultas pagas, telefones achados, quem saiu sem o contato exigido e o porquê. */
  phoneLookups: number;
  phoneFound: number;
  phoneMissing: number;
  phoneNote: string | null;
  /** Aviso de e-mail da fonte (Apollo: quantos vieram com e-mail, ou por que o pedido foi recusado). */
  emailNote: string | null;
}

const countOf = (v: unknown): number => (typeof v === "number" ? v : Number(v) || 0);

/** "3 excluídos (cliente/concorrente) · 5 fora do perfil · 12 já vistos": o porquê de a fonte ter entregado menos. */
export function reportDropped(r: SourceReport): string {
  return [
    r.excluded ? `${r.excluded} excluído${r.excluded === 1 ? "" : "s"} (cliente/concorrente)` : "",
    r.icpRemoved ? `${r.icpRemoved} fora do perfil` : "",
    r.alreadySeen ? `${r.alreadySeen} já visto${r.alreadySeen === 1 ? "" : "s"}` : "",
    r.phoneMissing ? `${r.phoneMissing} sem o telefone/e-mail exigido` : "",
  ].filter(Boolean).join(" · ");
}

/** "Telefone: 3 achados em 10 consultas": o que a cascata de telefone fez. Vazio se ela não rodou. */
export function reportPhone(r: SourceReport): string {
  if (!r.phoneLookups && !r.phoneFound) return "";
  const achados = `${r.phoneFound} achado${r.phoneFound === 1 ? "" : "s"}`;
  return r.phoneLookups ? `Telefone: ${achados} em ${r.phoneLookups} consulta${r.phoneLookups === 1 ? "" : "s"}` : `Telefone: ${achados}`;
}

export function parseSourceReports(value: Json | null | undefined): SourceReport[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const r = asRecord(item as Json);
    const source = typeof r.source === "string" ? r.source : "";
    if (!source) return [];
    const found = countOf(r.found);
    const error = typeof r.error === "string" && r.error.trim() ? r.error.trim() : null;
    const phoneNote = typeof r.phone_note === "string" && r.phone_note.trim() ? r.phone_note.trim() : null;
    const emailNote = typeof r.email_note === "string" && r.email_note.trim() ? r.email_note.trim() : null;
    return [{
      source, found, error, excluded: countOf(r.excluded), icpRemoved: countOf(r.icp_removed), alreadySeen: countOf(r.already_seen),
      phoneLookups: countOf(r.phone_lookups), phoneFound: countOf(r.phone_found), phoneMissing: countOf(r.phone_missing), phoneNote, emailNote,
    }];
  });
}

/* ── CSV ─────────────────────────────────────────────────────── */

export const CSV_HEADER: readonly string[] = [
  "nome", "telefone", "email", "empresa", "cargo", "cidade", "linkedin", "instagram",
  "site", "fonte", "status", "score", "tags", "criado_em", "telefone_empresa", "email_empresa",
];

/** Escapa um valor para CSV e neutraliza fórmulas de planilha (=, @, +texto, -texto). */
export function csvCell(raw: string | number | null | undefined): string {
  let value = raw === null || raw === undefined ? "" : String(raw);
  const looksLikeNumber = /^[+-]?[\d\s().-]+$/.test(value);
  if (/^[=@\t\r]/.test(value) || (/^[+-]/.test(value) && !looksLikeNumber)) value = `'${value}`;
  return `"${value.replace(/"/g, '""')}"`;
}

export function contactToCsvRow(c: ContactLike, labelOfSource: (s: string) => string): string {
  const x = contactExtras(c);
  return [
    c.name, c.phone, x.email, c.company, x.title, c.city, x.linkedin, x.instagram, x.website,
    labelOfSource(c.source || ""), statusLabel(c.status), c.score, (c.tags ?? []).join("; "),
    c.created_at ? c.created_at.slice(0, 10) : "", x.companyPhone, x.companyEmail,
  ].map(csvCell).join(",");
}

export function buildContactsCsv(contacts: readonly ContactLike[], labelOfSource: (s: string) => string = (s) => s): string {
  const header = CSV_HEADER.map(csvCell).join(",");
  return [header, ...contacts.map((c) => contactToCsvRow(c, labelOfSource))].join("\n");
}

export function csvFileName(base: string, now: Date = new Date()): string {
  const slug = base
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "contatos";
  return `${slug}_${now.toISOString().slice(0, 10)}.csv`;
}

/* ── análise de contatos ──────────────────────────────────────── */

export interface ContactStatsInput {
  source: string;
  status: string;
  score: number;
  phone: string;
  email: string | null;
  created_at: string;
}

export interface ContactSummary {
  total: number;
  newThisWeek: number;
  avgScore: number;
  withPhone: number;
  withEmail: number;
  phonePct: number;
  emailPct: number;
  byDay: Array<{ day: string; label: string; total: number }>;
  bySource: Array<{ source: string; total: number }>;
  byStatus: Array<{ status: string; label: string; total: number }>;
}

const pct = (n: number, total: number): number => (total > 0 ? Math.round((n / total) * 100) : 0);

function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function summarizeContacts(rows: readonly ContactStatsInput[], now: Date = new Date(), days = 14): ContactSummary {
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const dayKeys = Array.from({ length: days }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (days - 1 - i));
    return localDayKey(d);
  });
  const dayCounts = new Map<string, number>(dayKeys.map((k) => [k, 0]));
  const sourceCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  let newThisWeek = 0, scoreSum = 0, withPhone = 0, withEmail = 0;

  for (const r of rows) {
    const created = new Date(r.created_at);
    if (created.getTime() >= weekAgo) newThisWeek += 1;
    const key = localDayKey(created);
    if (dayCounts.has(key)) dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1);
    const src = r.source || "sem_fonte";
    sourceCounts.set(src, (sourceCounts.get(src) ?? 0) + 1);
    const st = r.status || "novo";
    statusCounts.set(st, (statusCounts.get(st) ?? 0) + 1);
    scoreSum += Number(r.score) || 0;
    if (hasPhone(r.phone)) withPhone += 1;
    if (r.email && r.email.trim()) withEmail += 1;
  }

  const total = rows.length;
  const extraStatuses = [...statusCounts.keys()].filter((s) => !isLeadStatus(s));
  return {
    total,
    newThisWeek,
    avgScore: total > 0 ? Math.round(scoreSum / total) : 0,
    withPhone,
    withEmail,
    phonePct: pct(withPhone, total),
    emailPct: pct(withEmail, total),
    byDay: dayKeys.map((day) => ({ day, label: `${day.slice(8)}/${day.slice(5, 7)}`, total: dayCounts.get(day) ?? 0 })),
    bySource: [...sourceCounts.entries()]
      .map(([source, n]) => ({ source, total: n }))
      .sort((a, b) => b.total - a.total),
    byStatus: [...LEAD_STATUSES.map((s) => s.value as string), ...extraStatuses].map((status) => ({
      status, label: statusLabel(status), total: statusCounts.get(status) ?? 0,
    })),
  };
}

/* ── resposta do contact-enrich ───────────────────────────────── */

export interface EnrichTotals {
  processed: number;
  phones: number;
  emails: number;
}

export function sumEnrichResults(data: unknown): EnrichTotals {
  const results = asRecord(data as Json).results;
  if (!Array.isArray(results)) return { processed: 0, phones: 0, emails: 0 };
  return results.reduce<EnrichTotals>((acc, item) => {
    const r = asRecord(item as Json);
    return {
      processed: acc.processed + 1,
      phones: acc.phones + (r.phone_found ? 1 : 0),
      emails: acc.emails + (r.email_found ? 1 : 0),
    };
  }, { processed: 0, phones: 0, emails: 0 });
}

/* ── status das buscas (lead_searches.status) ─────────────────── */

// Status de busca como pill do DS: minúscula, família navy; coral só quando falhou.
const SEARCH_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "na fila", tone: "bg-[var(--via-navy-04)] text-muted-foreground border border-[var(--via-navy-08)]" },
  running: { label: "buscando", tone: "bg-[var(--via-navy-08)] text-foreground border border-[var(--via-navy-12)]" },
  enriching: { label: "enriquecendo", tone: "bg-[var(--via-navy-08)] text-foreground border border-[var(--via-navy-12)]" },
  completed: { label: "concluída", tone: "bg-white/70 dark:bg-white/[0.06] text-muted-foreground border border-[var(--via-navy-10)]" },
  failed: { label: "falhou", tone: "bg-[rgba(184,58,58,0.08)] text-[var(--via-coral-dark)] border border-[rgba(184,58,58,0.2)]" },
  cancelled: { label: "cancelada", tone: "bg-[var(--via-navy-04)] text-muted-foreground border border-dashed border-[var(--via-navy-12)]" },
};

export function searchStatusLabel(status: string): string {
  return SEARCH_STATUS[status]?.label ?? status;
}

export function searchStatusTone(status: string): string {
  return SEARCH_STATUS[status]?.tone ?? "bg-[var(--via-navy-04)] text-muted-foreground border border-[var(--via-navy-08)]";
}

/* ── LGPD: base legal e origem ────────────────────────────────── */

export type LegalBasis = "legitimo_interesse" | "consentimento" | "execucao_contrato" | "cliente";

export const LEGAL_BASES: ReadonlyArray<{ value: LegalBasis; label: string; hint: string }> = [
  { value: "legitimo_interesse", label: "Legítimo interesse", hint: "Prospecção B2B ou dado público, com teste de balanceamento e opt-out em todo canal." },
  { value: "consentimento", label: "Consentimento", hint: "A pessoa autorizou o contato (formulário, opt-in, isca)." },
  { value: "execucao_contrato", label: "Execução de contrato", hint: "Contato necessário para um contrato ou proposta em andamento." },
  { value: "cliente", label: "Cliente", hint: "Já existe relação comercial com a pessoa ou a empresa." },
];

export function legalBasisLabel(value: string | null | undefined): string {
  return LEGAL_BASES.find((b) => b.value === value)?.label ?? (value || "Não informada");
}

export interface DiscoveryContext {
  source: string;
  excerpt: string;
  url: string | undefined;
  where: string;
  at: string;
}

/** Lê custom_fields.discovery_context (post, tweet, comentário, grupo, hashtag) sem confiar no formato. */
export function parseDiscoveryContext(customFields: Json | Record<string, unknown> | null | undefined): DiscoveryContext | null {
  const raw = asRecord(customFields).discovery_context;
  if (typeof raw === "string") {
    const excerpt = raw.trim();
    return excerpt ? { source: "", excerpt, url: undefined, where: "", at: "" } : null;
  }
  const r = asRecord(raw as Json);
  const pick = (...keys: string[]) => keys.map((k) => cfString(r, k)).find(Boolean) ?? "";
  const ctx: DiscoveryContext = {
    source: pick("source", "fonte", "platform"),
    excerpt: pick("excerpt", "snippet", "trecho", "text", "caption", "comment"),
    url: safeUrl(pick("url", "link", "post_url")),
    where: pick("group", "grupo", "hashtag", "query", "where"),
    at: pick("at", "date", "data", "posted_at", "found_at"),
  };
  return ctx.source || ctx.excerpt || ctx.url || ctx.where ? ctx : null;
}

/* ── supressão: normalizar o que a pessoa digita ──────────────── */

/** Mesma regra do banco (normalize_phone_br): só dígitos, sem 00 na frente, DDI 55 quando tem 10 ou 11 dígitos. */
export function normalizePhoneBr(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^00/, "");
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

export interface SuppressionInput {
  ok: boolean;
  kind?: "phone" | "email";
  phone?: string;
  email?: string;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function parseSuppressionInput(raw: string): SuppressionInput {
  const value = raw.trim();
  if (!value) return { ok: false, error: "Digite um telefone ou um e-mail" };
  if (value.includes("@")) {
    const email = value.toLowerCase();
    return EMAIL_RE.test(email) ? { ok: true, kind: "email", email } : { ok: false, error: "E-mail inválido" };
  }
  const phone = normalizePhoneBr(value);
  if (phone.length < 10 || phone.length > 15) return { ok: false, error: "Telefone inválido: use DDD e número, com ou sem +55" };
  return { ok: true, kind: "phone", phone };
}

/**
 * Lista colada ou CSV (uma linha por contato, colunas por vírgula, ponto e vírgula ou tab). Cada célula com "@"
 * conta como e-mail e cada uma com 8+ dígitos como telefone; o resto (nome, cabeçalho) é ignorado sem erro.
 */
export function parseSuppressionList(raw: string): { phones: string[]; emails: string[]; invalid: string[] } {
  const phones = new Set<string>();
  const emails = new Set<string>();
  const invalid: string[] = [];
  for (const cell of raw.split(/[\r\n,;\t]+/)) {
    const value = cell.trim().replace(/^["']+|["']+$/g, "").trim();
    if (!value) continue;
    if (!value.includes("@") && (value.replace(/\D/g, "").length < 8 || /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/.test(value))) continue;
    const parsed = parseSuppressionInput(value);
    if (!parsed.ok) invalid.push(value);
    else if (parsed.kind === "phone") phones.add(parsed.phone);
    else emails.add(parsed.email);
  }
  return { phones: [...phones], emails: [...emails], invalid };
}

export const SUPPRESSION_REASONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "optout", label: "pediu para sair" },
  { value: "manual", label: "manual" },
  { value: "bounce", label: "e-mail voltou" },
  { value: "complaint", label: "reclamação" },
  { value: "blocked", label: "bloqueou o número" },
];

export function suppressionReasonLabel(reason: string): string {
  return SUPPRESSION_REASONS.find((r) => r.value === reason)?.label ?? reason;
}

/* ── dono do lead ─────────────────────────────────────────────── */

export const OWNER_ALL = "all";
export const OWNER_MINE = "mine";
export const OWNER_NONE = "none";

export type OwnerClause = { kind: "eq"; id: string } | { kind: "null" } | null;

/** Traduz o filtro "Dono" da tela para a cláusula do banco. "mine" sem usuário não abre a base toda por engano. */
export function ownerClause(filter: string | undefined, userId: string | null | undefined): OwnerClause {
  if (!filter || filter === OWNER_ALL) return null;
  if (filter === OWNER_NONE) return { kind: "null" };
  if (filter === OWNER_MINE) return userId ? { kind: "eq", id: userId } : { kind: "eq", id: "00000000-0000-0000-0000-000000000000" };
  return { kind: "eq", id: filter };
}

/** Padrão do filtro: quem não é admin começa em "Meus leads". Enquanto o papel carrega, mostra tudo. */
export function defaultOwnerFilter(role: string | null | undefined): string {
  return role && role !== "admin" ? OWNER_MINE : OWNER_ALL;
}

/* ── aguardando resposta ──────────────────────────────────────── */

export interface ReplyMarks {
  last_inbound_at?: string | null;
  last_outbound_at?: string | null;
}

/** O lead respondeu e ninguém respondeu de volta: last_inbound_at > coalesce(last_outbound_at, -infinito). */
export function isAwaitingReply(c: ReplyMarks): boolean {
  if (!c.last_inbound_at) return false;
  const inbound = Date.parse(c.last_inbound_at);
  if (Number.isNaN(inbound)) return false;
  if (!c.last_outbound_at) return true;
  const outbound = Date.parse(c.last_outbound_at);
  return Number.isNaN(outbound) || inbound > outbound;
}

/* ── funil e custo (funnel_stats) ─────────────────────────────── */

export interface FunnelTotals {
  contacts: number;
  contacted: number;
  replied: number;
  meetings: number;
  sales: number;
  optouts: number;
  cost_usd: number;
}

export interface FunnelSource extends Omit<FunnelTotals, "cost_usd"> {
  source: string;
  median_reply_hours: number | null;
  cost_usd: number;
}

export interface FunnelChannel {
  channel: string;
  contacted: number;
  replied: number;
}

/** Resposta por abertura (variante da primeira mensagem). */
export interface FunnelOpener {
  variant: string;
  sent: number;
  replied: number;
}

export interface FunnelStats {
  totals: FunnelTotals;
  bySource: FunnelSource[];
  byChannel: FunnelChannel[];
  /** Vazio quando o backend ainda não devolve by_opener. */
  byOpener: FunnelOpener[];
  /** Custo de provedor no período sem fonte de contato correspondente (busca apagada, enriquecimento avulso). */
  unattributedCostUsd: number;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** Lê o jsonb de funnel_stats tolerando campo ausente ou numérico em texto. */
export function parseFunnelStats(value: Json | null | undefined): FunnelStats {
  const r = asRecord(value);
  const t = asRecord(r.totals as Json);
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => asRecord(x as Json)) : []);
  return {
    totals: {
      contacts: num(t.contacts), contacted: num(t.contacted), replied: num(t.replied),
      meetings: num(t.meetings), sales: num(t.sales), optouts: num(t.optouts), cost_usd: num(t.cost_usd),
    },
    bySource: list(r.by_source).map((s) => ({
      source: typeof s.source === "string" && s.source ? s.source : "manual",
      contacts: num(s.contacts), contacted: num(s.contacted), replied: num(s.replied),
      meetings: num(s.meetings), sales: num(s.sales), optouts: num(s.optouts),
      median_reply_hours: numOrNull(s.median_reply_hours), cost_usd: num(s.cost_usd),
    })),
    byChannel: list(r.by_channel).map((c) => ({
      channel: typeof c.channel === "string" && c.channel ? c.channel : "outro",
      contacted: num(c.contacted), replied: num(c.replied),
    })),
    byOpener: list(r.by_opener).map((o) => ({
      variant: typeof o.variant === "string" && o.variant.trim() ? o.variant.trim() : "sem variante",
      sent: num(o.sent), replied: num(o.replied),
    })),
    unattributedCostUsd: num(r.unattributed_cost_usd),
  };
}

/** Percentual com 1 casa; null quando não há base (mostrar "-", nunca 0% inventado). */
export function ratePct(part: number, base: number): number | null {
  if (!(base > 0)) return null;
  return Math.round((part / base) * 1000) / 10;
}

/** Custo por unidade; null quando não houve unidade ou custo. */
export function costPer(costUsd: number, units: number): number | null {
  if (!(units > 0) || !(costUsd > 0)) return null;
  return costUsd / units;
}

export interface FunnelSourceRow extends FunnelSource {
  withPhone: number;
  replyRate: number | null;
  meetingRate: number | null;
  costPerPhone: number | null;
  costPerConversation: number | null;
  costPerMeeting: number | null;
}

/** Linha da tabela por fonte: taxa POR CONTATO (respondeu ÷ abordado) e custo por etapa. */
export function funnelSourceRows(stats: FunnelStats, withPhoneBySource: Readonly<Record<string, number>> = {}): FunnelSourceRow[] {
  return stats.bySource.map((s) => {
    const withPhone = withPhoneBySource[s.source] ?? 0;
    return {
      ...s,
      withPhone,
      replyRate: ratePct(s.replied, s.contacted),
      meetingRate: ratePct(s.meetings, s.contacted),
      costPerPhone: costPer(s.cost_usd, withPhone),
      costPerConversation: costPer(s.cost_usd, s.replied),
      costPerMeeting: costPer(s.cost_usd, s.meetings),
    };
  });
}

export interface ProviderUsageRow {
  provider: string;
  operation: string;
  units: number | string | null;
  hits: number | null;
  est_usd: number | string | null;
}

export interface ProviderCostLine {
  provider: string;
  operation: string;
  calls: number;
  units: number;
  hits: number;
  costUsd: number;
}

export interface ProviderCostSummary {
  totalUsd: number;
  byProvider: Array<{ provider: string; costUsd: number; calls: number; operations: ProviderCostLine[] }>;
}

/** Soma provider_usage por provedor e operação, do mais caro para o mais barato. */
export function summarizeProviderUsage(rows: readonly ProviderUsageRow[]): ProviderCostSummary {
  const lines = new Map<string, ProviderCostLine>();
  for (const r of rows) {
    const provider = r.provider || "desconhecido";
    const operation = r.operation || "-";
    const key = `${provider}\u0000${operation}`;
    const prev = lines.get(key) ?? { provider, operation, calls: 0, units: 0, hits: 0, costUsd: 0 };
    lines.set(key, {
      ...prev,
      calls: prev.calls + 1,
      units: prev.units + num(r.units),
      hits: prev.hits + num(r.hits),
      costUsd: prev.costUsd + num(r.est_usd),
    });
  }
  const grouped = new Map<string, ProviderCostLine[]>();
  for (const line of lines.values()) grouped.set(line.provider, [...(grouped.get(line.provider) ?? []), line]);
  const byProvider = [...grouped.entries()]
    .map(([provider, ops]) => ({
      provider,
      costUsd: ops.reduce((a, o) => a + o.costUsd, 0),
      calls: ops.reduce((a, o) => a + o.calls, 0),
      operations: [...ops].sort((a, b) => b.costUsd - a.costUsd),
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
  return { totalUsd: byProvider.reduce((a, p) => a + p.costUsd, 0), byProvider };
}

const usd2 = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd4 = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** US$ com 2 casas; abaixo de 1 centavo mostra até 4 para não virar "US$ 0,00". */
export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return (Math.abs(value) > 0 && Math.abs(value) < 0.01 ? usd4 : usd2).format(value).replace(/\u00a0/g, " ");
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined) return "-";
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return "-";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${hours.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
  return `${(hours / 24).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} d`;
}
