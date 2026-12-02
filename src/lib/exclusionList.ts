// Lista de exclusão: clientes, concorrentes e parceiros que a prospecção nunca traz.
// O banco compara domínio sem "https://www." e sem caminho, CNPJ só pelos dígitos e nome sem caixa.

export type ExclusionKind = "domain" | "cnpj" | "name";
export type ExclusionReason = "cliente" | "concorrente" | "parceiro" | "outro";

export const EXCLUSION_KIND_LABELS: Record<ExclusionKind, string> = {
  domain: "domínio",
  cnpj: "cnpj",
  name: "nome",
};

export const EXCLUSION_REASONS: { value: ExclusionReason; label: string }[] = [
  { value: "cliente", label: "Cliente" },
  { value: "concorrente", label: "Concorrente" },
  { value: "parceiro", label: "Parceiro" },
  { value: "outro", label: "Outro" },
];

export function exclusionReasonLabel(reason: string): string {
  return EXCLUSION_REASONS.find((r) => r.value === reason)?.label ?? reason;
}

// Formato plano (o projeto não usa strictNullChecks, então união discriminada por boolean não estreita).
export interface ParsedExclusion {
  ok: boolean;
  kind?: ExclusionKind;
  value?: string;
  error?: string;
}

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** "https://www.Acme.com.br/contato" vira "acme.com.br"; e-mail vira o domínio dele. */
export function normalizeDomain(raw: string): string {
  let v = raw.trim().toLowerCase();
  if (v.includes("@") && !v.includes("/")) v = v.split("@").pop() || "";
  v = v.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "");
  return v.split(/[/?#:\s]/)[0].replace(/\.+$/, "");
}

export function parseExclusion(raw: string, kind: ExclusionKind): ParsedExclusion {
  const v = raw.trim();
  if (!v) return { ok: false, error: "Preencha o valor" };
  if (kind === "cnpj") {
    const digits = v.replace(/\D/g, "");
    if (digits.length !== 14) return { ok: false, error: "CNPJ tem 14 dígitos" };
    return { ok: true, kind, value: digits };
  }
  if (kind === "domain") {
    const d = normalizeDomain(v);
    if (!DOMAIN_RE.test(d)) return { ok: false, error: "Domínio inválido (ex.: empresa.com.br)" };
    return { ok: true, kind, value: d };
  }
  if (v.length < 2) return { ok: false, error: "Nome curto demais" };
  return { ok: true, kind, value: v.replace(/\s+/g, " ").slice(0, 200) };
}

/** Vários domínios colados (um por linha, vírgula ou espaço): devolve os válidos sem repetição e os recusados. */
export function parseDomainList(raw: string): { domains: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const invalid: string[] = [];
  for (const piece of raw.split(/[\s,;]+/)) {
    if (!piece.trim()) continue;
    const parsed = parseExclusion(piece, "domain");
    if (parsed.ok) seen.add(parsed.value);
    else invalid.push(piece.trim());
  }
  return { domains: [...seen], invalid };
}

/** Adivinha o tipo pelo que foi digitado: 14 dígitos é CNPJ, algo com ponto e sem espaço é domínio. */
export function guessExclusionKind(raw: string): ExclusionKind {
  const v = raw.trim();
  if (v.replace(/\D/g, "").length === 14 && /^[\d./\-\s]+$/.test(v)) return "cnpj";
  if (!/\s/.test(v) && /\.[a-z]{2,}/i.test(v)) return "domain";
  return "name";
}
