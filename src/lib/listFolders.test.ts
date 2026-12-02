import { describe, expect, it } from "vitest";
import { SECTOR_EXAMPLES_B2B, SECTOR_EXAMPLES_B2C, folderNameError, groupListsByFolder, listIdsOfFolder, sectorSuggestions } from "./listFolders";

const folders = [{ id: "f2", name: "Pousadas" }, { id: "f1", name: "Hotéis" }, { id: "f3", name: "Arquitetura" }];
const lists = [
  { id: "l1", name: "Hotéis SP", folder_id: "f1", contact_count: 10 },
  { id: "l2", name: "Hotéis RJ", folder_id: "f1", contact_count: 5 },
  { id: "l3", name: "Pousadas SC", folder_id: "f2", contact_count: 7 },
  { id: "l4", name: "Avulsa", folder_id: null, contact_count: 2 },
  { id: "l5", name: "Órfã", folder_id: "apagada", contact_count: 1 },
];

describe("pastas de listas", () => {
  it("agrupa por pasta em ordem alfabética, com pasta vazia e 'sem pasta' no fim", () => {
    const g = groupListsByFolder(lists, folders);
    expect(g.map((x) => x.folder?.name ?? null)).toEqual(["Arquitetura", "Hotéis", "Pousadas", null]);
    expect(g[0].lists).toEqual([]);
    expect(g[1].lists.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(g[1].contactCount).toBe(15);
    // Lista de pasta que não existe mais entra em "sem pasta".
    expect(g[3].lists.map((l) => l.id)).toEqual(["l4", "l5"]);
  });

  it("sem pasta nenhuma, tudo fica num grupo só", () => {
    const g = groupListsByFolder(lists, []);
    expect(g).toHaveLength(1);
    expect(g[0].folder).toBeNull();
    expect(g[0].lists).toHaveLength(5);
  });

  it("devolve as listas da pasta para o filtro", () => {
    expect(listIdsOfFolder(lists, "f1")).toEqual(["l1", "l2"]);
    expect(listIdsOfFolder(lists, "f3")).toEqual([]);
  });

  it("recusa nome vazio, longo ou repetido; aceita o próprio nome ao renomear", () => {
    expect(folderNameError("  ", folders)).toBe("Dê um nome para a pasta.");
    expect(folderNameError(" hotéis ", folders)).toBe("Já existe uma pasta com esse nome.");
    expect(folderNameError("Hotéis", folders, "f1")).toBeNull();
    expect(folderNameError("x".repeat(61), folders)).toBe("Use até 60 caracteres no nome da pasta.");
    expect(folderNameError("Construtoras", folders)).toBeNull();
  });
});

describe("pastas por setor", () => {
  it("sugere Empresas (B2B) e depois Pessoas (B2C), sem o que já é pasta", () => {
    const s = sectorSuggestions(["hotelaria", "Dentistas"]);
    const names = s.map((x) => x.name);
    expect(names).not.toContain("Hotelaria");
    expect(names).not.toContain("Dentistas");
    expect(s.find((x) => x.name === "Construtoras")?.group).toBe("b2b");
    expect(s.find((x) => x.name === "Nutricionistas")?.group).toBe("b2c");
    expect(s.findIndex((x) => x.group === "b2c")).toBeGreaterThan(s.findIndex((x) => x.group === "b2b"));
  });

  it("mostra só os exemplos do público ligado no workspace", () => {
    expect(sectorSuggestions([], { b2b: true, b2c: false }).every((x) => x.group === "b2b")).toBe(true);
    expect(sectorSuggestions([], { b2b: false, b2c: true }).every((x) => x.group === "b2c")).toBe(true);
    expect(sectorSuggestions([]).some((x) => x.group === "b2c")).toBe(true);
  });

  it("nenhum exemplo passa do tamanho aceito para nome de pasta nem se repete", () => {
    const all = [...SECTOR_EXAMPLES_B2B, ...SECTOR_EXAMPLES_B2C];
    expect(all.every((n) => folderNameError(n, []) === null)).toBe(true);
    expect(new Set(all.map((n) => n.toLowerCase())).size).toBe(all.length);
  });
});
