// Filtros de público aplicados depois da descoberta (vindos do B2C). Função pura: não muda a entrada.
import type { Person, SearchConfig } from "./core.ts";
import { EMPLOYEE_RANGES, employeeRanges, industriesOf, type EmployeeRange } from "./icp.ts";

type Contact = Partial<Person> & { custom_fields?: Record<string, unknown>; [k: string]: unknown };

const lower = (v: unknown) => String(v ?? "").toLowerCase();

// "Feminino"/"mulher" e "female" querem dizer a mesma coisa; a PDL devolve em inglês.
const GENDER: Record<string, string> = { feminino: "female", mulher: "female", f: "female", masculino: "male", homem: "male", m: "male" };
const normGender = (v: unknown): string => {
  const g = lower(v).trim();
  return GENDER[g] || g;
};

// O que a busca exige de contato (telefone, e-mail). Avaliado no fim do enriquecimento,
// porque Apollo e LinkedIn quase nunca trazem telefone na descoberta.
export function meetsContactRequirements(c: Contact, config: SearchConfig | null | undefined): boolean {
  const req: NonNullable<SearchConfig["contact_requirements"]> = config?.contact_requirements || {};
  const cf = c.custom_fields || {};
  // Celular pedido ao Apollo ainda a caminho (apollo-phone-webhook): conta como telefone, senão sairia da lista
  // antes de o número chegar.
  const apolloPending = (cf.apollo_phone as { status?: unknown } | undefined)?.status === "pendente";
  if (req.require_phone && !(c.phone || c.phone_found || apolloPending)) return false;
  if (req.require_email && !(c.email || cf.email || c.email_found)) return false;
  return true;
}

// `deferContact`: deixa telefone/e-mail para depois do enriquecimento (quando ele vai rodar).
export function applyAudienceFilters<T extends Contact>(people: readonly T[], config: SearchConfig | null | undefined, deferContact = false): T[] {
  const exclude: string[] = (config?.persona?.exclude_keywords || []).map(lower).filter(Boolean);
  const social: NonNullable<SearchConfig["social"]> = config?.social || {};
  const minFollowers = Number(social.min_followers) || 0;
  const gender = config?.demographics?.gender ? normGender(config.demographics.gender) : "";

  return people.filter((c) => {
    const cf = c.custom_fields || {};
    if (exclude.length) {
      const text = [c.name, c.title, c.company, c.city, c.bio, cf.bio, cf.headline].map(lower).join(" ");
      if (exclude.some((t) => text.includes(t))) return false;
    }
    if (!deferContact && !meetsContactRequirements(c, config)) return false;
    if (social.require_instagram && !(c.instagram || cf.instagram)) return false;
    if (social.require_linkedin && !(c.linkedin_url || cf.linkedin)) return false;
    // Post de hashtag e comentário não trazem seguidores: com enriquecimento ligado, o perfil é lido
    // depois e o corte final fica para lá (meetsFollowers). Sem enriquecimento, sem número = fora.
    const unknown = cf.followers === undefined || cf.followers === null;
    if (minFollowers > 0 && !(unknown && deferContact) && (Number(cf.followers) || 0) < minFollowers) return false;
    // Sem gênero informado a pessoa fica: a maioria das fontes não diz.
    if (gender && cf.gender && normGender(cf.gender) !== gender) return false;
    return true;
  });
}

// Corte final de seguidores, depois do enriquecimento: só sai quem tem número e está abaixo.
export function meetsFollowers(c: Contact, config: SearchConfig | null | undefined): boolean {
  const min = Number(config?.social?.min_followers) || 0;
  const f = (c.custom_fields || {}).followers ?? c.followers;
  if (!min || f === undefined || f === null) return true;
  return (Number(f) || 0) >= min;
}

// ── Casamento por radical, sem acento ──
// "alugar" casa "aluguel" e "alugo"; "comprar" casa "compra" e "compro". Radical simples (corta a
// terminação mais comum do português) e prefixo: barato e previsível, sem dicionário.
export const normalizeText = (v: unknown): string =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const SUFFIXES = [
  "amentos", "imentos", "amento", "imento", "acoes", "icoes", "acao", "icao", "ando", "endo", "indo",
  "aram", "eram", "iram", "ados", "adas", "idos", "idas", "ado", "ada", "ido", "ida", "eis", "ais",
  "el", "ar", "er", "ir", "as", "es", "os", "is", "a", "e", "o", "s",
];
const MIN_STEM = 3;
const MIN_PREFIX = 4;

export function stem(word: string): string {
  const w = normalizeText(word).replace(/[^a-z0-9]/g, "");
  for (const suf of SUFFIXES) {
    if (w.endsWith(suf) && w.length - suf.length >= MIN_STEM) return w.slice(0, -suf.length);
  }
  return w;
}

const words = (v: unknown): string[] => normalizeText(v).split(/[^a-z0-9]+/).filter((w) => w.length >= 2);

const stemsMatch = (a: string, b: string): boolean => {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= MIN_PREFIX && long.startsWith(short);
};

// Algum termo aparece no texto? Termo de várias palavras ("beach tennis") exige todas.
// Sem termo, tudo casa.
export function matchesKeywords(text: unknown, keywords: readonly unknown[]): boolean {
  const terms = keywords.map((k) => words(k).map(stem).filter(Boolean)).filter((t) => t.length);
  if (!terms.length) return true;
  const stems = words(text).map(stem);
  if (!stems.length) return false;
  return terms.some((term) => term.every((t) => stems.some((s) => stemsMatch(s, t))));
}

// ── ICP depois da busca (porte, setor, situação cadastral) ──
// Para fontes que não filtram na origem (Google Maps, Apify). Lead sem o dado NÃO sai: ganha
// custom_fields.icp_unknown com os critérios que não deu para conferir. Função pura.
export const INACTIVE_STATUS = ["BAIXADA", "INAPTA", "SUSPENSA", "NULA"] as const;

export type IcpCriterion = "porte" | "setor" | "situacao";

const RANGE_BOUNDS: Record<EmployeeRange, [number, number]> = Object.fromEntries(
  EMPLOYEE_RANGES.map((r) => {
    const [lo, hi] = r.endsWith("+") ? [Number(r.slice(0, -1)), Infinity] : r.split("-").map(Number);
    return [r, [lo, hi]];
  }),
) as Record<EmployeeRange, [number, number]>;

// Número de funcionários ou faixa canônica; rótulo da Receita ("micro (ME)") não diz quantos são.
function employeesOf(c: Contact): { count?: number; range?: EmployeeRange } | null {
  const cf = c.custom_fields || {};
  const raw = [c.employees_count, c.employees, cf.employees_count, cf.employees, c.employees_range, cf.employees_range]
    .find((v) => v !== undefined && v !== null && String(v).trim() !== "");
  if (raw === undefined) return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return { count: raw };
  const s = String(raw).trim().replace(/\s/g, "");
  if ((EMPLOYEE_RANGES as readonly string[]).includes(s)) return { range: s as EmployeeRange };
  if (/^\d+$/.test(s) && Number(s) > 0) return { count: Number(s) };
  return null;
}

function fitsRange(e: { count?: number; range?: EmployeeRange }, wanted: EmployeeRange[]): boolean {
  if (e.range) return wanted.includes(e.range);
  return wanted.some((r) => e.count! >= RANGE_BOUNDS[r][0] && e.count! <= RANGE_BOUNDS[r][1]);
}

// Texto de setor: setor/categoria declarados; a bio só conta quando o perfil é de empresa.
function sectorText(c: Contact): string {
  const cf = c.custom_fields || {};
  const business = !!(c.company || cf.is_business);
  return [c.industry, cf.industry, cf.category, c.category, c.title && c._source === "google_maps" ? c.title : "",
    business ? c.bio : "", business ? cf.bio : ""]
    .filter((v) => typeof v === "string" && v.trim()).join(" ");
}

function situacaoOf(c: Contact): string {
  const cf = c.custom_fields || {};
  const receita = (cf.receita || {}) as Record<string, unknown>;
  return String(c.situacao_cadastral || cf.situacao_cadastral || receita.situacao || "").trim().toUpperCase();
}

export interface IcpResult<T> { kept: T[]; removed: number }

export function applyIcpFilters<T extends Contact>(leads: readonly T[], icp: SearchConfig | null | undefined): IcpResult<T> {
  const ranges = employeeRanges(icp);
  const sectors = industriesOf(icp);
  const checkStatus = icp?.company?.require_active !== false;
  const kept: T[] = [];
  let removed = 0;
  for (const c of leads) {
    const unknown: IcpCriterion[] = [];
    let out = false;
    if (ranges.length) {
      const e = employeesOf(c);
      if (!e) unknown.push("porte");
      else if (!fitsRange(e, ranges)) out = true;
    }
    if (!out && sectors.length) {
      const text = sectorText(c);
      if (!text) unknown.push("setor");
      else if (!matchesKeywords(text, sectors)) out = true;
    }
    if (!out && checkStatus) {
      const st = situacaoOf(c);
      if (st && INACTIVE_STATUS.some((s) => st.includes(s))) out = true;
      else if (!st && (ranges.length || sectors.length)) unknown.push("situacao");
    }
    if (out) { removed++; continue; }
    kept.push(unknown.length ? { ...c, custom_fields: { ...(c.custom_fields || {}), icp_unknown: unknown } } : c);
  }
  return { kept, removed };
}
