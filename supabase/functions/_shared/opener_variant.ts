// Variante da abertura que saiu (metadata.opener_variant da 1ª mensagem): o funil mede a resposta por variante.
// generate-opener devolve 3 aberturas rotuladas A, B, C; a campanha grava 'tpl:<índices do spintax>'.
export const OPENER_LABELS = ["A", "B", "C"] as const;
const MAX_LEN = 40;
const SAFE = /^[A-Za-z0-9:._-]+$/;

// Aceita "A"/"b"/"tpl:0.2" (texto curto e sem espaço). Qualquer outra coisa: null (não grava).
export function normalizeOpenerVariant(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.length > MAX_LEN || !SAFE.test(t)) return null;
  return /^[abc]$/i.test(t) ? t.toUpperCase() : t;
}

// Rótulo da abertura pela posição devolvida pelo generate-opener (0 → A).
export function openerLabel(index: number): string | null {
  return OPENER_LABELS[index] ?? null;
}

// Campanha: a combinação sorteada do spintax ({a|b}) identifica a variante. Sem spintax, sem variante.
export function templateVariant(indices: number[] | null | undefined): string | null {
  return indices && indices.length ? `tpl:${indices.join(".")}` : null;
}
