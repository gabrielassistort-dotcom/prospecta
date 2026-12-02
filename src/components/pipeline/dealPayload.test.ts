import { describe, expect, it } from "vitest";
import { applyContact, buildDealPayload, EMPTY_DEAL_FORM } from "./dealPayload";

const carla = { id: "c1", name: "Carla Souza", phone: "5548999990001", company: "Clínica Sorriso", company_id: "co1" };

describe("Novo negócio manual: payload do insert", () => {
  it("com contato escolhido grava contact_id e company_id do contato", () => {
    const form = applyContact({ ...EMPTY_DEAL_FORM, title: " Plano anual ", value: "1200.5", tags: "vip, , b2b" }, carla);
    expect(buildDealPayload(form, carla, "st1")).toEqual({
      title: "Plano anual", company: "Clínica Sorriso", value: 1200.5, priority: "medium", stage_id: "st1",
      contact_name: "Carla Souza", contact_phone: "5548999990001", contact_email: null, tags: ["vip", "b2b"],
      contact_id: "c1", company_id: "co1",
    });
  });

  it("contato sem empresa ligada: contact_id sim, company_id nulo", () => {
    const p = buildDealPayload({ ...EMPTY_DEAL_FORM, title: "X" }, { ...carla, company_id: null }, null);
    expect(p).toMatchObject({ contact_id: "c1", company_id: null, stage_id: null });
  });

  it("sem contato escolhido o negócio fica solto, como antes", () => {
    const p = buildDealPayload({ ...EMPTY_DEAL_FORM, title: "Y", stage_id: "st2", contact_name: "Fulano" }, null, "st1");
    expect(p).toMatchObject({ contact_id: null, company_id: null, stage_id: "st2", contact_name: "Fulano", value: 0, tags: [] });
  });

  it("applyContact não sobrescreve a empresa que a pessoa já digitou", () => {
    expect(applyContact({ ...EMPTY_DEAL_FORM, company: "Grupo Sorriso" }, carla).company).toBe("Grupo Sorriso");
    expect(applyContact(EMPTY_DEAL_FORM, { ...carla, company: null }).company).toBe("");
  });
});
