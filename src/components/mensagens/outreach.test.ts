import { describe, expect, it } from "vitest";
import { groupConversations, lastInstanceId, recipientOf, timeAgo, type OutreachMessage } from "./outreach";

const msg = (over: Partial<OutreachMessage>): OutreachMessage => ({
  id: Math.random().toString(36).slice(2),
  contact_id: "c1",
  direction: "inbound",
  channel: "whatsapp",
  status: "received",
  content: "oi",
  source: "webhook",
  instance_id: null,
  message_id: null,
  error_message: null,
  metadata: {},
  created_at: "2026-10-21T10:00:00Z",
  contact: null,
  ...over,
});

describe("groupConversations", () => {
  it("uma conversa por contato, mais recente primeiro, contando o que chegou depois da nossa resposta", () => {
    const rows = [
      msg({ contact_id: "c2", created_at: "2026-10-21T12:00:00Z", content: "e aí" }),
      msg({ contact_id: "c1", created_at: "2026-10-21T11:00:00Z", content: "último" }),
      msg({ contact_id: "c1", created_at: "2026-10-21T10:30:00Z" }),
      msg({ contact_id: "c1", direction: "outbound", status: "sent", created_at: "2026-10-21T10:00:00Z" }),
      msg({ contact_id: "c1", created_at: "2026-10-21T09:00:00Z" }),
    ];
    const convs = groupConversations(rows);
    expect(convs.map((c) => c.contact_id)).toEqual(["c2", "c1"]);
    expect(convs[1].last.content).toBe("último");
    expect(convs[1].unreplied).toBe(2);
    expect(convs[0].unreplied).toBe(1);
  });

  it("quem só recebeu nossa mensagem não aparece; quem respondemos fica com zero", () => {
    const rows = [
      msg({ contact_id: "c3", direction: "outbound", status: "sent" }),
      msg({ contact_id: "c1", direction: "outbound", status: "sent", created_at: "2026-10-21T11:00:00Z" }),
      msg({ contact_id: "c1", created_at: "2026-10-21T10:00:00Z" }),
    ];
    const convs = groupConversations(rows);
    expect(convs).toHaveLength(1);
    expect(convs[0].unreplied).toBe(0);
  });
});

describe("recipientOf e lastInstanceId", () => {
  it("usa o número do envio ou o e-mail gravado", () => {
    expect(recipientOf(msg({ metadata: { resolved_phone: "5511987654321" } }))).toBe("5511987654321");
    expect(recipientOf(msg({ channel: "email", metadata: { email_to: "a@b.com" } }))).toBe("a@b.com");
    expect(recipientOf(msg({ channel: "email", contact: { id: "c1", name: "A", phone: "", company: null, custom_fields: { email: "x@y.com" } } }))).toBe("x@y.com");
  });

  it("pega a instância mais recente da conversa", () => {
    expect(lastInstanceId([msg({ instance_id: "i1" }), msg({ instance_id: "i2" }), msg({})])).toBe("i2");
    expect(lastInstanceId([msg({})])).toBeUndefined();
  });
});

describe("timeAgo", () => {
  it("fala em minutos, horas e dias", () => {
    const now = new Date("2026-10-21T12:00:00Z").getTime();
    expect(timeAgo("2026-10-21T11:59:40Z", now)).toBe("agora");
    expect(timeAgo("2026-10-21T11:15:00Z", now)).toBe("45 min");
    expect(timeAgo("2026-10-21T09:00:00Z", now)).toBe("3 h");
    expect(timeAgo("2026-10-20T10:00:00Z", now)).toBe("ontem");
    expect(timeAgo("2026-10-17T12:00:00Z", now)).toBe("4 dias");
  });
});
