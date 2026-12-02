import { assertEquals } from "jsr:@std/assert@1";
import { flowCrmPayload, isVerified } from "./index.ts";

Deno.test("payload do Flow CRM: contact.upsert com tag de prospecção e a lista", () => {
  const p = flowCrmPayload({
    id: "c1", name: "Ana", phone: "5548999990001", company: "Acme", status: "novo", audience: "b2b", is_blacklisted: false, list_id: "l1",
    custom_fields: { email: "Ana@Acme.com", title: "CEO", instagram: "@ana" },
  }, "Clínicas Floripa");
  assertEquals(p.action, "contact.upsert");
  assertEquals(p.data.email, "ana@acme.com");
  assertEquals(p.data.tags, ["prospecção", "Clínicas Floripa"]);
  assertEquals(p.data.source, "prospecta");
});

Deno.test("verificado: WhatsApp, ZeroBounce válido ou domínio com MX", () => {
  assertEquals(isVerified({ whatsapp_check: { status: "verificado" } }), true);
  assertEquals(isVerified({ email_check: { verdict: "valid" } }), true);
  assertEquals(isVerified({ email_domain_check: { status: "valido_dominio" } }), true);
  assertEquals(isVerified({ email_domain_check: { status: "sem_mx" }, whatsapp_check: { status: "sem_whatsapp" } }), false);
  assertEquals(isVerified(null), false);
});
