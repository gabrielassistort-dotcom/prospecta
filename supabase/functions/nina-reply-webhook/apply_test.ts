import { assertEquals } from "jsr:@std/assert@1";
import { contactIdFromLeadId, parseNinaReplies } from "./apply.ts";

const ID = "de2d6053-0000-4000-8000-000000000001";

Deno.test("id do lead: só prospecta-<uuid> vira contato", () => {
  assertEquals(contactIdFromLeadId(`prospecta-${ID}`), ID);
  assertEquals(contactIdFromLeadId(`PROSPECTA-${ID.toUpperCase()}`), ID);
  assertEquals(contactIdFromLeadId("prospecta-123"), null);
  assertEquals(contactIdFromLeadId(ID), null);
  assertEquals(contactIdFromLeadId(null), null);
});

Deno.test("avisos da Nina: objeto, lista e envelopes; sem identificador é descartado", () => {
  const one = parseNinaReplies({ id: `prospecta-${ID}`, message: " Tenho interesse ", message_id: "m1" });
  assertEquals(one, [{ leadId: ID, ninaContactId: null, phone: null, text: "Tenho interesse", messageId: "m1", event: null }]);

  const many = parseNinaReplies({ events: [{ contact_id: "n-9" }, { telefone: "+55 (48) 99999-0001" }, { foo: "bar" }, null] });
  assertEquals(many.map((r) => [r.leadId, r.ninaContactId, r.phone]), [[null, "n-9", null], [null, null, "5548999990001"]]);

  assertEquals(parseNinaReplies([{ lead: { id: `prospecta-${ID}` }, text: "oi" }])[0].leadId, ID);
  assertEquals(parseNinaReplies({ leads: [{ lead_id: `prospecta-${ID}` }] }).length, 1);
  // Telefone curto demais não identifica ninguém.
  assertEquals(parseNinaReplies({ phone: "123" }), []);
  assertEquals(parseNinaReplies("texto"), []);
  assertEquals(parseNinaReplies(null), []);
});

Deno.test("webhook de saída da Nina: acha o lead pelo telefone do contato e descreve o evento", () => {
  const body = {
    event: "deal.stage_changed", id: "deal.stage_changed:d1:s2:1", occurred_at: "2026-11-14T12:00:00Z",
    data: { stage: "Qualificado", previous_stage: "Novo", contact: { name: "Ana", phone: "5548999990001", email: null, origem: null }, deal: { stage: "Qualificado", value: null }, summary: "Quer orçamento para o jardim do hotel.", conversation_url: null },
  };
  const [r] = parseNinaReplies(body);
  assertEquals(r.event, "deal.stage_changed");
  assertEquals(r.phone, "5548999990001");
  // O id do evento é da Nina: não vira id de contato, mas evita gravar a mesma entrega duas vezes.
  assertEquals(r.leadId, null);
  assertEquals(r.messageId, "deal.stage_changed:d1:s2:1");
  assertEquals(r.text, "O negócio mudou de etapa na Nina (Qualificado). Quer orçamento para o jardim do hotel.");

  assertEquals(parseNinaReplies({ event: "opt_out.registered", id: "opt_out.registered:c1", data: { contact: { phone: "48999990001" } } })[0].event, "opt_out.registered");
  // O teste da tela da Nina não tem lead de verdade: é reconhecido e respondido com sucesso.
  assertEquals(parseNinaReplies({ event: "webhook.test", id: "t1", data: { contact: { phone: "5511900000000" } } }), [
    { leadId: null, ninaContactId: null, phone: null, text: "", messageId: null, event: "webhook.test" },
  ]);
  // Evento desconhecido sem telefone não identifica ninguém.
  assertEquals(parseNinaReplies({ event: "outro", id: "x", data: {} }), []);
});
