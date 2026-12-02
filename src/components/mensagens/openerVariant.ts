// Variante da abertura no Compor: qual das 3 sugestões (A, B, C) o usuário escolheu.
// Vai no envio como opener_variant por contato; o funil mede a taxa de resposta por variante.
// Editar o texto depois de escolher não apaga a variante: ela é a origem da mensagem.

const LABELS = ["A", "B", "C"] as const;

export interface OpenerChoice { openers: string[]; variants?: string[] }

/** Rótulo da sugestão na posição `index`: o que o generate-opener mandou, senão A/B/C pela posição. */
export function variantAt(choice: OpenerChoice | undefined, index: number): string | undefined {
  if (!choice || index < 0 || index >= choice.openers.length) return undefined;
  const fromServer = choice.variants?.[index];
  return (typeof fromServer === "string" && fromServer.trim()) ? fromServer.trim() : LABELS[index];
}

/**
 * Variante depois de o texto mudar: se o texto é igual a uma sugestão, é a variante dela;
 * se foi editado à mão, fica a variante de origem (a última sugestão escolhida).
 */
export function nextVariant(previous: string | undefined, text: string, choice: OpenerChoice | undefined): string | undefined {
  const index = choice ? choice.openers.indexOf(text) : -1;
  return index >= 0 ? variantAt(choice, index) : previous;
}

export interface SendItem { contact_id: string; text: string; opener_variant?: string }

/** Corpo `contacts` do outreach-send/email-send: texto aparado e a variante de quem tem uma. */
export function buildSendContacts(
  ids: string[],
  texts: Record<string, string>,
  variants: Record<string, string | undefined>,
): SendItem[] {
  return ids.map((id) => {
    const variant = variants[id];
    return { contact_id: id, text: (texts[id] ?? "").trim(), ...(variant ? { opener_variant: variant } : {}) };
  });
}
