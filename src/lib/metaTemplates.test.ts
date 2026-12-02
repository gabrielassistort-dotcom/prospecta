import { describe, expect, it } from "vitest";
import { paramsReady, previewBody, sortTemplates, suggestParams, templateCategory, templateLanguage, templateStatus } from "./metaTemplates";

describe("modelos da Meta", () => {
  it("status em português, com cor só para aprovado e recusado/pausado", () => {
    expect(templateStatus("APPROVED")).toEqual({ label: "aprovado", tone: "success" });
    expect(templateStatus("REJECTED").tone).toBe("danger");
    expect(templateStatus("PAUSED").tone).toBe("danger");
    expect(templateStatus("PENDING").tone).toBe("neutral");
    expect(templateStatus("ALGO_NOVO")).toEqual({ label: "algo_novo", tone: "neutral" });
  });

  it("categoria e idioma legíveis", () => {
    expect(templateCategory("MARKETING")).toBe("Marketing");
    expect(templateCategory(null)).toBe("-");
    expect(templateLanguage("pt_BR")).toBe("Português (BR)");
    expect(templateLanguage("fr")).toBe("fr");
  });

  it("aprovados primeiro, depois em análise, depois o resto", () => {
    const rows = [
      { name: "c", status: "REJECTED" }, { name: "b", status: "PENDING" }, { name: "z", status: "APPROVED" }, { name: "a", status: "APPROVED" },
    ];
    expect(sortTemplates(rows).map((r) => r.name)).toEqual(["a", "z", "b", "c"]);
  });
});

describe("campanha pelo número oficial", () => {
  it("sugere nome e empresa só quando o campo existe", () => {
    expect(suggestParams(3, ["nome", "empresa", "cidade"])).toEqual(["nome", "empresa", ""]);
    expect(suggestParams(2, ["telefone", "empresa"])).toEqual(["", "empresa"]);
    expect(suggestParams(0, ["nome"])).toEqual([]);
  });

  it("pronto quando todo {{n}} tem campo", () => {
    expect(paramsReady(2, ["nome", "empresa"])).toBe(true);
    expect(paramsReady(2, ["nome", ""])).toBe(false);
    expect(paramsReady(2, ["nome"])).toBe(false);
    expect(paramsReady(0, [])).toBe(true);
  });

  it("prévia com o exemplo, ou o nome do campo quando falta", () => {
    expect(previewBody("Oi {{1}}, vi a {{2}}.", ["nome", "resumo_empresa"], { nome: "Ana" })).toBe("Oi Ana, vi a [resumo empresa].");
    expect(previewBody("Oi {{1}}", [], {})).toBe("Oi {{1}}");
  });
});
