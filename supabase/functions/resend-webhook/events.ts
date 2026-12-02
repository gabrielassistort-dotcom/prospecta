// Tradução do evento do Resend para o que o banco guarda. Função pura (testada em events_test.ts).
// Tipos: resend.com/docs/dashboard/webhooks/event-types
import { parseAddress } from "../_shared/email.ts";

export type EmailEventType = "sent" | "delivered" | "bounced" | "complained" | "opened" | "clicked" | "received" | "delivery_delayed";

const TYPE_MAP: Record<string, EmailEventType> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.opened": "opened",
  "email.clicked": "clicked",
  "email.received": "received",
};

// Status da linha em conversation_messages. Só sobe (read > delivered > sent); bounce marca falha.
export const MESSAGE_STATUS: Partial<Record<EmailEventType, "delivered" | "read" | "failed">> = {
  delivered: "delivered",
  opened: "read",
  clicked: "read",
  bounced: "failed",
};

export interface MappedEvent {
  type: EmailEventType;
  providerMessageId: string | null;
  /** Do lado do contato: destinatário na saída, remetente na entrada. */
  email: string;
  subject: string;
  suppress: "bounce" | "complaint" | null;
  bounceDetail: string | null;
}

function firstAddress(v: unknown): string | null {
  if (Array.isArray(v)) {
    for (const x of v) {
      const a = parseAddress(x);
      if (a) return a;
    }
    return null;
  }
  return parseAddress(v);
}

export function mapResendEvent(payload: unknown): MappedEvent | null {
  const p = (payload || {}) as { type?: string; data?: Record<string, unknown> };
  const type = TYPE_MAP[String(p.type || "")];
  if (!type) return null;
  const data = p.data || {};
  const email = (type === "received" ? firstAddress(data.from) : firstAddress(data.to)) || "";
  const bounce = (data.bounce || {}) as { type?: string; subType?: string; message?: string };
  // Bounce temporário (caixa cheia, servidor fora) não suprime; permanente e indeterminado suprimem.
  const permanent = type === "bounced" && String(bounce.type || "").toLowerCase() !== "transient";
  return {
    type,
    providerMessageId: typeof data.email_id === "string" ? data.email_id : null,
    email,
    subject: String(data.subject || ""),
    suppress: type === "complained" ? "complaint" : permanent ? "bounce" : null,
    bounceDetail: type === "bounced" ? [bounce.type, bounce.subType, bounce.message].filter(Boolean).join(" · ") || null : null,
  };
}

// Texto da resposta que chegou: texto puro, senão HTML sem tags, senão o assunto.
export function inboundText(data: { text?: unknown; html?: unknown; subject?: unknown }): string {
  const text = typeof data.text === "string" ? data.text.trim() : "";
  if (text) return text;
  const html = typeof data.html === "string" ? data.html : "";
  const stripped = html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  return stripped || String(data.subject || "").trim();
}

// Corta o histórico citado ("Em ... escreveu:", "> ...") para a detecção de saída olhar só a resposta nova.
export function stripQuoted(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) break;
    if (/^\s*(em|on)\s.+(escreveu|wrote):\s*$/i.test(l)) break;
    if (/^-{2,}\s*(mensagem original|original message)/i.test(l)) break;
    out.push(l);
  }
  return out.join("\n").trim();
}
