import { describe, expect, it } from "vitest";
import { ninaSummary } from "./nina";

describe("resumo do Enviar para a Nina", () => {
  it("conta enviados, sem primeiro contato, duplicados, erros e pulados", () => {
    expect(ninaSummary({ ok: true, sent: 1, skipped: 1 })).toBe("1 recebeu o primeiro contato, 1 pulado.");
    expect(ninaSummary({ ok: true, sent: 3, waiting: 2, duplicated: 1, errors: 1, skipped: 4 }))
      .toBe("3 receberam o primeiro contato, 2 entraram sem primeiro contato, 1 já estava na Nina, 1 com erro, 4 pulados.");
    expect(ninaSummary({ ok: true })).toBe("0 receberam o primeiro contato.");
  });
});

describe("aviso de quem ficou sem primeiro contato", () => {
  it("conta só quem tem erro e não foi entregue, com o motivo mais comum", async () => {
    const { ninaFailedSummary } = await import("./nina");
    expect(ninaFailedSummary([null, { status: "enviado", delivered_at: "2026-11-18T10:00:00Z", error: null }])).toBeNull();
    expect(ninaFailedSummary([
      { status: "sem_primeiro_contato", delivered_at: null, error: "Escolha o template" },
      { status: "sem_primeiro_contato", delivered_at: null, error: "Escolha o template" },
      { status: "erro", delivered_at: null, error: "Telefone inválido" },
      { status: "enviado", delivered_at: "2026-11-18T10:00:00Z", error: null },
    ])).toEqual({ count: 3, reason: "Escolha o template" });
  });
});
