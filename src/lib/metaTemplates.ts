// Modelos de mensagem da Meta (WhatsApp oficial): rótulos em português para status, categoria e idioma.
// Só modelo aprovado pode abrir conversa; os outros aparecem para o usuário saber o que falta na Meta.
export type TemplateTone = "success" | "danger" | "neutral";

const STATUS: Record<string, { label: string; tone: TemplateTone }> = {
  APPROVED: { label: "aprovado", tone: "success" },
  PENDING: { label: "em análise", tone: "neutral" },
  IN_APPEAL: { label: "em recurso", tone: "neutral" },
  REJECTED: { label: "recusado", tone: "danger" },
  PAUSED: { label: "pausado pela Meta", tone: "danger" },
  DISABLED: { label: "desativado", tone: "danger" },
  PENDING_DELETION: { label: "sendo apagado", tone: "neutral" },
  DELETED: { label: "apagado", tone: "neutral" },
};

export function templateStatus(status: string): { label: string; tone: TemplateTone } {
  return STATUS[status] ?? { label: status.toLowerCase(), tone: "neutral" };
}

const CATEGORY: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
export const templateCategory = (c: string | null): string => (c ? CATEGORY[c] ?? c : "-");

const LANGUAGE: Record<string, string> = { pt_BR: "Português (BR)", pt_PT: "Português (PT)", en_US: "Inglês (EUA)", en: "Inglês", es: "Espanhol" };
export const templateLanguage = (l: string): string => LANGUAGE[l] ?? l;

// Aprovados primeiro, depois em análise, depois o resto; dentro de cada grupo, por nome.
export function sortTemplates<T extends { status: string; name: string }>(rows: readonly T[]): T[] {
  const rank = (s: string) => (s === "APPROVED" ? 0 : s === "PENDING" || s === "IN_APPEAL" ? 1 : 2);
  return [...rows].sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
}

// ---- Campanha pelo número oficial: de onde vem cada {{n}} do modelo ----

/** Sugestão inicial: {{1}} = nome, {{2}} = empresa; o resto o usuário escolhe. */
export function suggestParams(variableCount: number, fields: readonly string[]): string[] {
  const defaults = ["nome", "empresa"];
  return Array.from({ length: variableCount }, (_, i) => (defaults[i] && fields.includes(defaults[i]) ? defaults[i] : ""));
}

/** Pronto para seguir: modelo escolhido e todo {{n}} com um campo. */
export function paramsReady(variableCount: number, params: readonly string[]): boolean {
  return params.length >= variableCount && params.slice(0, variableCount).every((p) => !!p);
}

/** Prévia: o corpo do modelo com o valor de exemplo de cada campo (ou o nome do campo entre colchetes). */
export function previewBody(body: string | null, params: readonly string[], sample: Record<string, string>): string {
  if (!body) return "";
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => {
    const field = params[Number(n) - 1];
    if (!field) return m;
    return sample[field] || `[${field.replace("_", " ")}]`;
  });
}
