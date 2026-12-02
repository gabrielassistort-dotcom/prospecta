import { describe, expect, it } from "vitest";
import { blockedSummary, contactBlockReason, isPhoneInSet, normalizePhoneBr, phoneVariants, skipReasonLabel, splitByCompliance } from "./sendCompliance";

describe("regra de quem fica de fora", () => {
  it("normaliza como o banco e casa o 9º dígito", () => {
    expect(normalizePhoneBr("(48) 99999-0001")).toBe("5548999990001");
    expect(normalizePhoneBr("004899990001")).toBe("554899990001");
    expect(phoneVariants("5548999990001")).toEqual(["5548999990001", "554899990001"]);
    expect(phoneVariants("554899990001")).toEqual(["554899990001", "5548999990001"]);
    expect(phoneVariants("")).toEqual([]);
    expect(isPhoneInSet("48 9999-0001", new Set(["5548999990001"]))).toBe(true);
  });

  it("motivo pelo contato", () => {
    expect(contactBlockReason({ is_blacklisted: true, status: "novo" })).toBe("bloqueado");
    expect(contactBlockReason({ status: "optout" })).toBe("optout");
    expect(contactBlockReason({ status: "perdido" })).toBe("perdido");
    expect(contactBlockReason({ status: "novo", custom_fields: { company_contact: true } })).toBe("contato_empresa");
    expect(contactBlockReason({ status: "respondeu" })).toBeNull();
  });

  it("separa permitidos e barrados com contagem por motivo", () => {
    const rows = [
      { phone: "5548999990001", c: { status: "novo" } },
      { phone: "5548999990002", c: { status: "optout" } },
      { phone: "554899990003", c: null },
      { phone: "5548999990004", c: { status: "novo", is_blacklisted: true } },
    ];
    const split = splitByCompliance(rows, (r) => r.phone, (r) => r.c, new Set(["5548999990003"]));
    expect(split.allowed.map((r) => r.phone)).toEqual(["5548999990001"]);
    expect(split.counts).toEqual({ optout: 1, suprimido: 1, bloqueado: 1 });
    expect(blockedSummary(split.counts)).toBe("3 fora: 1 pediu para sair, 1 na lista de supressão, 1 bloqueado");
    expect(blockedSummary({})).toBe("");
  });

  it("rotula os motivos que só o servidor decide", () => {
    expect(skipReasonLabel("em_negociacao")).toBe("Já está em conversa: fale 1 a 1");
    expect(skipReasonLabel("cadencia_ativa")).toBe("Está numa cadência ativa");
    expect(skipReasonLabel("tocado_hoje")).toBe("Já recebeu mensagem hoje");
    expect(skipReasonLabel("b2c_sem_consentimento")).toContain("aborde 1 a 1");
    expect(skipReasonLabel("sem_verificacao")).toContain("ZeroBounce");
    expect(skipReasonLabel("suprimido")).toBe("na lista de supressão");
    expect(skipReasonLabel("csv_sem_base_legal")).toContain("marque consentimento ou cliente");
    expect(skipReasonLabel("excluido")).toBe("Cliente, parceiro ou concorrente na lista de exclusão");
    expect(skipReasonLabel("empresa_inativa")).toBe("Empresa baixada ou inapta na Receita");
    expect(skipReasonLabel("numero_pausado")).toBe("Número pausado hoje por muitos pedidos de saída");
    expect(skipReasonLabel("motivo_novo")).toBe("motivo_novo");
    expect(skipReasonLabel(null)).toBeNull();
  });
});
