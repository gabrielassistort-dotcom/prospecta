// Chamadas à Evolution fora do envio: com tempo-limite, para um servidor travado não segurar a function.
// O envio (send-evolution-message) fica de fora de propósito: cortar um envio no meio e tentar de novo pode
// mandar a mesma mensagem duas vezes.
export const EVOLUTION_TIMEOUT_MS = 20_000;

export function evoFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(EVOLUTION_TIMEOUT_MS) });
}

// Conversa que não é de uma pessoa: grupo, status do WhatsApp, lista de transmissão e canal. Nada disso é lead:
// sem opt-out, sem fluxo, sem negócio. Devolve o motivo, ou null quando é conversa de pessoa.
export function nonPersonJid(jid: string): "group" | "status" | "broadcast" | "newsletter" | null {
  const j = String(jid || "").trim().toLowerCase();
  if (j.endsWith("@g.us")) return "group";
  if (j === "status@broadcast") return "status";
  if (j.endsWith("@broadcast")) return "broadcast";
  if (j.endsWith("@newsletter")) return "newsletter";
  return null;
}
