import { describe, expect, it } from "vitest";
import { guessExclusionKind, normalizeDomain, parseDomainList, parseExclusion } from "./exclusionList";

describe("lista de exclusão", () => {
  it("normaliza domínio como o banco compara", () => {
    expect(normalizeDomain("https://www.Acme.com.br/contato")).toBe("acme.com.br");
    expect(normalizeDomain("vendas@acme.com.br")).toBe("acme.com.br");
    expect(parseExclusion("acme", "domain").ok).toBe(false);
  });

  it("CNPJ grava só os 14 dígitos; nome tira espaço repetido", () => {
    expect(parseExclusion("12.345.678/0001-90", "cnpj")).toEqual({ ok: true, kind: "cnpj", value: "12345678000190" });
    expect(parseExclusion("123", "cnpj").ok).toBe(false);
    expect(parseExclusion("  Acme   Ltda ", "name")).toEqual({ ok: true, kind: "name", value: "Acme Ltda" });
  });

  it("importação colada: um por linha, vírgula ou espaço; sem repetir; separa os inválidos", () => {
    const r = parseDomainList("acme.com.br\nhttps://www.acme.com.br, beta.io;  nada\n\n");
    expect(r.domains).toEqual(["acme.com.br", "beta.io"]);
    expect(r.invalid).toEqual(["nada"]);
  });

  it("adivinha o tipo pelo que foi digitado", () => {
    expect(guessExclusionKind("12.345.678/0001-90")).toBe("cnpj");
    expect(guessExclusionKind("acme.com.br")).toBe("domain");
    expect(guessExclusionKind("Acme Ltda")).toBe("name");
  });
});
