// Regras do alerta de resposta sem retorno (funções puras, testadas em alerts_test.ts).

export const DEFAULT_ALERT_MINUTES = 15;
// Só olha respostas recentes: no primeiro deploy não dispara aviso de conversa de semanas atrás.
export const LOOKBACK_DAYS = 3;
export const SNIPPET_CHARS = 140;

export interface AlertContact {
  id: string;
  name?: string | null;
  company?: string | null;
  status?: string | null;
  owner_id?: string | null;
  last_inbound_at?: string | null;
  last_outbound_at?: string | null;
  reply_notified_at?: string | null;
}

const ms = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

export function alertMinutes(raw: unknown): number {
  const n = Number(String(raw ?? "").trim());
  return Number.isFinite(n) && n >= 1 && n <= 1440 ? Math.floor(n) : DEFAULT_ALERT_MINUTES;
}

// Respondeu, ninguém respondeu de volta, não pediu para sair, já passou do prazo e ainda não foi avisado desta resposta.
export function needsReplyAlert(c: AlertContact, now: Date, minutes: number): boolean {
  const inbound = ms(c.last_inbound_at);
  if (inbound === null || c.status === "optout") return false;
  const outbound = ms(c.last_outbound_at);
  if (outbound !== null && outbound >= inbound) return false;
  if (now.getTime() - inbound < minutes * 60_000) return false;
  const notified = ms(c.reply_notified_at);
  return notified === null || notified < inbound;
}

export function snippet(text: string | null | undefined, max = SNIPPET_CHARS): string {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return "(mensagem sem texto: áudio, imagem ou figurinha)";
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

export function inboxLink(appUrl: string | null | undefined, contactId: string): string | null {
  const base = String(appUrl || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) return null;
  return `${base}/mensagens/inbox?contato=${encodeURIComponent(contactId)}`;
}

export interface AlertLead { id: string; name: string; company: string; snippet: string; waitingMinutes: number }

const label = (l: AlertLead) => {
  const name = l.name && l.name !== "Sem nome" ? l.name : "Lead sem nome";
  return l.company ? `${name} (${l.company})` : name;
};

export function waitingText(minutes: number): string {
  if (minutes < 60) return `há ${minutes} min`;
  const h = Math.floor(minutes / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia(s)`;
}

export function buildAlertEmail(leads: AlertLead[], appUrl: string | null | undefined): { subject: string; text: string } {
  const subject = leads.length === 1
    ? `${label(leads[0])} respondeu e está sem retorno`
    : `${leads.length} leads responderam e estão sem retorno`;
  const blocks = leads.map((l) => {
    const link = inboxLink(appUrl, l.id);
    return [
      `• ${label(l)}, respondeu ${waitingText(l.waitingMinutes)}:`,
      `  "${l.snippet}"`,
      link ? `  Responder: ${link}` : "  Responder: abra Mensagens › Caixa de entrada.",
    ].join("\n");
  });
  const text = [
    "Lead que responde e espera esfria. Responda agora:",
    "",
    blocks.join("\n\n"),
    "",
    "Você recebe este aviso porque é o dono do lead (ou admin, quando o lead não tem dono).",
  ].join("\n");
  return { subject, text };
}
