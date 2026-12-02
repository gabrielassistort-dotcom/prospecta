import { describe, expect, it } from "vitest";
import { accessChangeBlocked, type AccessRow } from "./userAccess";

const rows: AccessRow[] = [
  { id: "eu", role: "admin" },
  { id: "ana", role: "user" },
  { id: "bia", role: "none" },
];

describe("acesso na tela Usuários", () => {
  it("admin remove o acesso de um usuário e devolve depois", () => {
    expect(accessChangeBlocked(rows, "ana", "none", "eu")).toBeNull();
    expect(accessChangeBlocked(rows, "bia", "user", "eu")).toBeNull();
  });

  it("ninguém tira o próprio acesso de administrador", () => {
    const dois = [...rows, { id: "caio", role: "admin" as const }];
    expect(accessChangeBlocked(dois, "eu", "none", "eu")).toMatch(/próprio/);
    expect(accessChangeBlocked(dois, "eu", "user", "eu")).toMatch(/próprio/);
  });

  it("o último admin não sai, nem por outro admin", () => {
    const um = [{ id: "caio", role: "admin" as const }, { id: "eu", role: "user" as const }];
    expect(accessChangeBlocked(um, "caio", "none", "eu")).toMatch(/pelo menos um/);
  });

  it("com dois admins, um pode rebaixar o outro", () => {
    const dois = [...rows, { id: "caio", role: "admin" as const }];
    expect(accessChangeBlocked(dois, "caio", "user", "eu")).toBeNull();
  });
});
