import { describe, expect, it } from "vitest";
import { readAllPages } from "./useContacts";

// Banco de mentira: devolve a fatia pedida, como o PostgREST com .range().
const fakeTable = (total: number) => {
  const calls: Array<[number, number]> = [];
  const fetchPage = async (from: number, to: number) => {
    calls.push([from, to]);
    const size = Math.max(0, Math.min(to + 1, total) - from);
    return { data: Array.from({ length: size }, (_, i) => from + i), error: null };
  };
  return { calls, fetchPage };
};

describe("leitura paginada dos contatos", () => {
  it("passa de 1.000: lê todas as páginas até acabar", async () => {
    const t = fakeTable(2350);
    const { rows, isTruncated } = await readAllPages(t.fetchPage);
    expect(rows).toHaveLength(2350);
    expect(rows[2349]).toBe(2349);
    expect(isTruncated).toBe(false);
    expect(t.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("base pequena: uma consulta só", async () => {
    const t = fakeTable(13);
    const { rows } = await readAllPages(t.fetchPage);
    expect(rows).toHaveLength(13);
    expect(t.calls).toHaveLength(1);
  });

  it("para no teto e avisa que cortou", async () => {
    const t = fakeTable(500);
    const { rows, isTruncated } = await readAllPages(t.fetchPage, 100, 300);
    expect(rows).toHaveLength(300);
    expect(isTruncated).toBe(true);
  });

  it("erro do banco não vira lista vazia", async () => {
    await expect(readAllPages(async () => ({ data: null, error: new Error("falhou") }))).rejects.toThrow("falhou");
  });
});
