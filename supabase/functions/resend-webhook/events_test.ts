import { assertEquals } from "jsr:@std/assert@1";
import { inboundText, mapResendEvent, MESSAGE_STATUS, stripQuoted } from "./events.ts";

Deno.test("bounce permanente suprime e guarda o detalhe", () => {
  const e = mapResendEvent({
    type: "email.bounced",
    data: { email_id: "re_1", to: ["Joao <JOAO@cliente.com>"], subject: "Oi", bounce: { type: "Permanent", subType: "General", message: "No such user" } },
  });
  assertEquals(e?.type, "bounced");
  assertEquals(e?.email, "joao@cliente.com");
  assertEquals(e?.providerMessageId, "re_1");
  assertEquals(e?.suppress, "bounce");
  assertEquals(e?.bounceDetail, "Permanent · General · No such user");
  assertEquals(MESSAGE_STATUS.bounced, "failed");
});

Deno.test("bounce temporário não suprime", () => {
  assertEquals(mapResendEvent({ type: "email.bounced", data: { to: ["a@b.com"], bounce: { type: "Transient" } } })?.suppress, null);
});

Deno.test("reclamação de spam suprime como complaint", () => {
  assertEquals(mapResendEvent({ type: "email.complained", data: { to: ["a@b.com"] } })?.suppress, "complaint");
});

Deno.test("entrada usa o remetente como e-mail do contato", () => {
  const e = mapResendEvent({ type: "email.received", data: { email_id: "in_1", from: "Ana <ana@cliente.com>", to: ["vendas@nos.com"], subject: "Re: proposta" } });
  assertEquals(e?.type, "received");
  assertEquals(e?.email, "ana@cliente.com");
  assertEquals(e?.suppress, null);
});

Deno.test("entregue e aberto atualizam o status da linha; evento desconhecido é ignorado", () => {
  assertEquals(MESSAGE_STATUS[mapResendEvent({ type: "email.delivered", data: { to: ["a@b.com"] } })!.type], "delivered");
  assertEquals(MESSAGE_STATUS[mapResendEvent({ type: "email.opened", data: { to: ["a@b.com"] } })!.type], "read");
  assertEquals(mapResendEvent({ type: "contact.created", data: {} }), null);
  assertEquals(mapResendEvent(null), null);
});

Deno.test("texto da entrada cai no HTML e no assunto; histórico citado é cortado", () => {
  assertEquals(inboundText({ text: "  pode me ligar  " }), "pode me ligar");
  assertEquals(inboundText({ html: "<p>Quero <b>sair</b></p>" }), "Quero sair");
  assertEquals(inboundText({ subject: "unsubscribe" }), "unsubscribe");
  assertEquals(stripQuoted("Não tenho interesse\n\nEm ter., 21 de out. de 2026, Ana escreveu:\n> Oi"), "Não tenho interesse");
});
