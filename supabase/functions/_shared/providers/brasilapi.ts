// CNPJ: achar no texto do site e ler os dados da Receita pela BrasilAPI (grátis, sem chave).
// Contrato: https://brasilapi.com.br/api/cnpj/v1/{cnpj} → razao_social, nome_fantasia, municipio, uf,
// cnae_fiscal, cnae_fiscal_descricao, porte, ddd_telefone_1, email, situacao_cadastral (descricao_situacao_cadastral),
// qsa: [{ nome_socio, qualificacao_socio, ... }] (quadro de sócios e administradores).
import { fetchJson } from "./core.ts";

const BASE = "https://brasilapi.com.br/api/cnpj/v1";
const TIMEOUT_MS = 10_000;

// Dígito verificador do CNPJ (módulo 11). Barra número que só parece CNPJ.
export function isValidCnpj(raw: string): boolean {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + w * Number(d[i]), 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

const CNPJ_RE = /(?<!\d)(\d{2})\.?(\d{3})\.?(\d{3})\/?(\d{4})-?(\d{2})(?!\d)/g;

// Primeiro CNPJ válido escrito em qualquer dos textos (rodapé do site, página do Google).
export function cnpjFromText(...texts: Array<string | undefined | null>): string | null {
  for (const t of texts) {
    if (!t) continue;
    for (const m of String(t).matchAll(CNPJ_RE)) {
      const d = m.slice(1).join("");
      if (isValidCnpj(d)) return d;
    }
  }
  return null;
}

export interface ReceitaCompany {
  cnpj: string;
  name: string;
  legal_name: string;
  city: string;
  state: string;
  industry: string;
  cnae: string;
  employees_range: string;
  phone: string;
  email: string;
  status: string;
  qsa: Decisor[];
}

// Sócio ou administrador do QSA: quem decide na empresa. Vai para companies.receita.qsa e, no
// contato-geral-de-empresa, para custom_fields.decisores (o SDR procura a pessoa certa por ele).
export interface Decisor { nome: string; qualificacao: string }
const MAX_DECISORES = 10;
interface QsaItem { nome_socio?: unknown; nome?: unknown; qualificacao_socio?: unknown; qualificacao?: unknown }

// Corpo de /cnpj/v1/{cnpj}: só os campos lidos, todos passados por String().
interface BrasilApiCnpj {
  cnpj?: unknown; razao_social?: unknown; nome_fantasia?: unknown; municipio?: unknown; uf?: unknown;
  cnae_fiscal?: unknown; cnae_fiscal_descricao?: unknown; porte?: unknown; ddd_telefone_1?: unknown; email?: unknown;
  descricao_situacao_cadastral?: unknown; situacao_cadastral?: unknown; qsa?: unknown;
}

export function decisoresFromQsa(qsa: unknown): Decisor[] {
  if (!Array.isArray(qsa)) return [];
  const seen = new Set<string>();
  const out: Decisor[] = [];
  for (const s of qsa) {
    const socio = s as QsaItem | null | undefined;
    const nome = String(socio?.nome_socio ?? socio?.nome ?? "").replace(/\s+/g, " ").trim();
    if (!nome || seen.has(nome.toLowerCase())) continue;
    seen.add(nome.toLowerCase());
    out.push({ nome, qualificacao: String(socio?.qualificacao_socio ?? socio?.qualificacao ?? "").trim() });
    if (out.length >= MAX_DECISORES) break;
  }
  return out;
}

// Porte da Receita não é número de funcionários; vira rótulo legível para o ICP.
const PORTE: Record<string, string> = {
  "MICRO EMPRESA": "micro (ME)",
  "EMPRESA DE PEQUENO PORTE": "pequena (EPP)",
  "DEMAIS": "média ou grande",
};

const title = (s: string) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

export function mapReceita(body: unknown): ReceitaCompany | null {
  const b = body as BrasilApiCnpj | null | undefined;
  const cnpj = String(b?.cnpj || "").replace(/\D/g, "");
  // !b é redundante (sem b o cnpj fica vazio), só estreita o tipo.
  if (!b || cnpj.length !== 14) return null;
  const legal = String(b.razao_social || "").trim();
  const ddd = String(b.ddd_telefone_1 || "").replace(/\D/g, "");
  return {
    cnpj,
    name: String(b.nome_fantasia || "").trim() || legal,
    legal_name: legal,
    city: b.municipio ? title(String(b.municipio)) : "",
    state: String(b.uf || ""),
    industry: String(b.cnae_fiscal_descricao || ""),
    cnae: b.cnae_fiscal ? String(b.cnae_fiscal) : "",
    employees_range: PORTE[String(b.porte || "").toUpperCase()] || String(b.porte || ""),
    phone: ddd.length >= 10 ? `55${ddd}` : "",
    email: String(b.email || "").toLowerCase(),
    status: String(b.descricao_situacao_cadastral || b.situacao_cadastral || ""),
    qsa: decisoresFromQsa(b.qsa),
  };
}

export type ReceitaResult =
  | { ok: true; company: ReceitaCompany }
  | { ok: false; reason: "not_found" | "rate_limited" | "error" };

// 404 = CNPJ não existe; 429 = BrasilAPI limitou (quem chama para de consultar nesta execução).
export async function fetchCnpj(cnpj: string): Promise<ReceitaResult> {
  const d = String(cnpj).replace(/\D/g, "");
  if (!isValidCnpj(d)) return { ok: false, reason: "not_found" };
  try {
    const { status, body } = await fetchJson("brasilapi", `${BASE}/${d}`, { headers: { Accept: "application/json" } }, TIMEOUT_MS);
    if (status === 404 || status === 400) return { ok: false, reason: "not_found" };
    if (status === 429) return { ok: false, reason: "rate_limited" };
    if (status !== 200) return { ok: false, reason: "error" };
    const company = mapReceita(body);
    return company ? { ok: true, company } : { ok: false, reason: "error" };
  } catch {
    return { ok: false, reason: "error" };
  }
}
