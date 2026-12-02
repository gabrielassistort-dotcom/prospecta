import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { requireUser } from "./auth.ts";

// Cliente falso: getUser devolve o usuário do token; user_roles devolve os papéis dele.
function fakeDb(roles: { role: string }[] | null, user: { id: string } | null = { id: "u1" }) {
  return {
    auth: { getUser: () => Promise.resolve({ data: { user }, error: user ? null : { message: "invalid" } }) },
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: roles, error: roles ? null : { message: "boom" } }) }) }),
  } as unknown as SupabaseClient;
}
const req = (token?: string) => new Request("http://x", { headers: token ? { Authorization: `Bearer ${token}` } : {} });

Deno.test("sem token: 401", async () => {
  const r = await requireUser(req(), fakeDb([]));
  assertEquals(r.ok ? 0 : r.status, 401);
});

Deno.test("sessão inválida: 401", async () => {
  const r = await requireUser(req("t"), fakeDb([], null));
  assertEquals(r.ok ? 0 : r.status, 401);
});

Deno.test("logado sem papel (acesso removido ou convite não aceito): 403", async () => {
  const r = await requireUser(req("t"), fakeDb([]));
  assertEquals(r.ok ? 0 : r.status, 403);
});

Deno.test("usuário com papel passa; admin é reconhecido", async () => {
  const u = await requireUser(req("t"), fakeDb([{ role: "user" }]));
  assertEquals(u.ok && u.isAdmin, false);
  assertEquals(u.ok, true);
  const a = await requireUser(req("t"), fakeDb([{ role: "admin" }]));
  assertEquals(a.ok && a.isAdmin, true);
});

Deno.test("erro ao ler papéis: 500, nunca libera", async () => {
  const r = await requireUser(req("t"), fakeDb(null));
  assertEquals(r.ok ? 0 : r.status, 500);
});
