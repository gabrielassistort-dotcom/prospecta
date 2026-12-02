import { describe, expect, it } from "vitest";
import { resultKey, resultKeys, splitResults } from "./searchResults";

const results = [
  { name: "Ana", _contact_id: "a" },
  { name: "Bia" },
  { name: "Caio", _contact_id: "c" },
  { name: "Ana de novo", _contact_id: "a" },
];

describe("resultado da busca: seleção e exclusão", () => {
  it("usa o contato gravado como chave e cai na posição quando a busca é antiga", () => {
    expect(resultKey(results[0], 0)).toBe("c:a");
    expect(resultKey(results[1], 1)).toBe("i:1");
    expect(resultKeys(results)).toEqual(["c:a", "i:1", "c:c", "c:a"]);
  });

  it("tira os itens marcados e devolve os contatos que saem da base, sem repetir", () => {
    const r = splitResults(results, new Set(["c:a", "i:1"]));
    expect(r.keep.map((c) => c.name)).toEqual(["Caio"]);
    expect(r.removed).toBe(3);
    expect(r.contactIds).toEqual(["a"]);
  });

  it("sem nada marcado, não muda o resultado", () => {
    const r = splitResults(results, new Set());
    expect(r.keep).toHaveLength(4);
    expect(r.removed).toBe(0);
    expect(r.contactIds).toEqual([]);
  });
});
