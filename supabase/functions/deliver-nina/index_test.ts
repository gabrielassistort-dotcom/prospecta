import { assertEquals } from "jsr:@std/assert@1";
import { hasWhatsApp, ninaLead, ninaLeadId, readResults, type ContactRow } from "./index.ts";

const contact = (over: Partial<ContactRow> = {}): ContactRow => ({
  id: "c1", name: "Ana Souza", phone: "5548999990001", company: "Acme", city: "Florianópolis", status: "novo", audience: "b2b",
  is_blacklisted: false, whatsapp_valid: null, list_id: "l1",
  custom_fields: { email: "Ana@Acme.com", title: "CEO", instagram: "@ana", website: "" },
  ...over,
});

Deno.test("lead da Nina: id estável, e-mail em minúsculas, lista só em answers", () => {
  const lead = ninaLead(contact(), "Clínicas Floripa", "");
  assertEquals(lead.id, "prospecta-c1");
  assertEquals(lead.email, "ana@acme.com");
  assertEquals(lead.source, null);
  assertEquals(lead.answers, { origem: "Prospecta AI · Clínicas Floripa", cargo: "CEO", cidade: "Florianópolis", instagram: "@ana", publico: "b2b" });
});

Deno.test("lead da Nina: o texto da origem escolhido pelo admin vai em source", () => {
  assertEquals(ninaLead(contact(), "Clínicas Floripa", "seu perfil no Instagram").source, "seu perfil no Instagram");
});

Deno.test("WhatsApp verificado pela coluna ou pela checagem", () => {
  assertEquals(hasWhatsApp({ whatsapp_valid: true, custom_fields: null }), true);
  assertEquals(hasWhatsApp({ whatsapp_valid: null, custom_fields: { whatsapp_check: { status: "verificado" } } }), true);
  assertEquals(hasWhatsApp({ whatsapp_valid: false, custom_fields: { whatsapp_check: { status: "sem_whatsapp" } } }), false);
});

Deno.test("resultado da lead-inbound por id; status desconhecido vira erro", () => {
  const r = readResults({
    ok: false,
    resultados: [
      { id: ninaLeadId("c1"), status: "enviado", detalhe: "Primeiro contato enviado (zernio).", contact_id: "n1" },
      { id: ninaLeadId("c2"), status: "duplicado", detalhe: "Evento já recebido.", contact_id: null },
      { id: ninaLeadId("c3"), status: "sem_primeiro_contato", detalhe: "Escolha o template" },
      { id: ninaLeadId("c4"), status: "estranho" },
    ],
  });
  assertEquals(r.get("prospecta-c1"), { status: "enviado", detail: "Primeiro contato enviado (zernio).", ninaContactId: "n1" });
  assertEquals(r.get("prospecta-c2")?.status, "duplicado");
  assertEquals(r.get("prospecta-c3")?.status, "sem_primeiro_contato");
  assertEquals(r.get("prospecta-c4")?.status, "erro");
  assertEquals(readResults(null).size, 0);
});
