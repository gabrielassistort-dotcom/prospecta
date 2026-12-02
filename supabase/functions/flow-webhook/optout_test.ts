import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { OPT_OUT_CONFIRMATION } from "../_shared/compliance.ts";
import { decideOptOut, handleOptOut } from "./optout.ts";

type Json = Record<string, unknown>;
interface Calls { invoked: Json[]; rpc: Array<[string, Json]>; inserts: Array<[string, Json]>; updates: string[] }

// Banco falso: só o que o handleOptOut usa.
function fakeDb(opts: { suppressed: boolean; sendOk?: boolean; insertError?: { code: string; message: string } | null }) {
  const calls: Calls = { invoked: [], rpc: [], inserts: [], updates: [] };
  const chain = (rows: unknown[]) => {
    const q: Record<string, unknown> = {};
    Object.assign(q, { in: () => q, eq: () => q, select: async () => ({ data: rows, error: null }) });
    return q;
  };
  const db = {
    rpc: async (fn: string, args: Json) => {
      calls.rpc.push([fn, args]);
      if (fn === "is_suppressed") return { data: opts.suppressed, error: null };
      if (fn === "normalize_phone_br") return { data: "5548999990001", error: null };
      if (fn === "suppress_contact") return { data: { ok: true, enrollments_cancelled: 2, flows_cancelled: 1 }, error: null };
      return { data: null, error: null };
    },
    functions: {
      invoke: async (_fn: string, { body }: { body: Json }) => {
        calls.invoked.push(body);
        return opts.sendOk === false
          ? { data: { success: false, skipped: true, reason: "teto_diario" }, error: null }
          : { data: { success: true, messageId: "m1" }, error: null };
      },
    },
    from: (table: string) => ({
      insert: async (row: Json) => { calls.inserts.push([table, row]); return { error: table === "suppression_list" ? opts.insertError ?? null : null }; },
      update: () => { calls.updates.push(table); return chain([{ id: "e1" }]); },
    }),
  } as unknown as SupabaseClient;
  return { db, calls };
}

const base = { phone: "5548999990001", phoneVariants: ["5548999990001", "554899990001"], instanceId: "inst-1", text: "pare de me mandar" };

Deno.test("contato pede para sair: confirma ignorando a janela e suprime pelo banco", async () => {
  const { db, calls } = fakeDb({ suppressed: false });
  const out = await handleOptOut(db, { ...base, contactId: "c1" });
  assertEquals(out.confirmed, true);
  assertEquals(out.suppressed, true);
  assertEquals(out.enrollments_cancelled, 2);
  assertEquals(calls.invoked[0].content, OPT_OUT_CONFIRMATION);
  assertEquals(calls.invoked[0].ignore_window, true);
  assertEquals(calls.invoked[0].contact_id, undefined);
  assertEquals(calls.rpc.some(([fn, a]) => fn === "suppress_contact" && a.p_reason === "optout" && a.p_source === "flow-webhook"), true);
  assertEquals(calls.updates.includes("flow_executions"), true);
});

Deno.test("já suprimido: não confirma de novo", async () => {
  const { db, calls } = fakeDb({ suppressed: true });
  const out = await handleOptOut(db, { ...base, contactId: null });
  assertEquals(out.confirmed, false);
  assertEquals(out.confirmation_skipped, "ja_suprimido");
  assertEquals(calls.invoked.length, 0);
  assertEquals(calls.inserts.length, 0);
});

Deno.test("número sem contato (CSV) entra na supressão normalizado; duplicado não é erro", async () => {
  const { db, calls } = fakeDb({ suppressed: false, insertError: { code: "23505", message: "dup" } });
  const out = await handleOptOut(db, { ...base, contactId: null, phone: "48999990001" });
  assertEquals(out.suppressed, true);
  const row = calls.inserts.find(([t]) => t === "suppression_list")?.[1];
  assertEquals(row?.phone, "5548999990001");
  assertEquals(row?.reason, "optout");
});

Deno.test("sem instância ou teto batido: suprime mesmo assim", async () => {
  const a = fakeDb({ suppressed: false });
  assertEquals((await handleOptOut(a.db, { ...base, contactId: "c1", instanceId: null })).confirmation_skipped, "sem_instancia");
  const b = fakeDb({ suppressed: false, sendOk: false });
  const out = await handleOptOut(b.db, { ...base, contactId: "c1" });
  assertEquals(out.confirmed, false);
  assertEquals(out.confirmation_skipped, "teto_diario");
  assertEquals(out.suppressed, true);
});

// ── Decisão com a segunda opinião (classificador injetado) ──

const classifier = (verdict: boolean | null | "throw") => {
  const asked: string[] = [];
  const classify = async (t: string) => {
    asked.push(t);
    if (verdict === "throw") throw new Error("gateway fora");
    return verdict;
  };
  return { asked, classify };
};

Deno.test("frase explícita sai pela regra, sem perguntar à IA", async () => {
  const c = classifier(false);
  assertEquals(await decideOptOut({ text: "pare de me mandar", waitingFlowReply: true, classify: c.classify }), { optOut: true, via: "regra", ambiguous: false });
  assertEquals(c.asked.length, 0);
});

Deno.test("'não' solto fora de fluxo: a IA decide", async () => {
  const sim = classifier(true);
  assertEquals(await decideOptOut({ text: "Não, obrigado", waitingFlowReply: false, classify: sim.classify }), { optOut: true, via: "ia", ambiguous: true });
  assertEquals(sim.asked, ["Não, obrigado"]);
  const nao = classifier(false);
  assertEquals((await decideOptOut({ text: "chega", waitingFlowReply: false, classify: nao.classify })).optOut, false);
});

Deno.test("'não' com fluxo esperando resposta é resposta de fluxo: nem pergunta à IA", async () => {
  const c = classifier(true);
  assertEquals(await decideOptOut({ text: "não", waitingFlowReply: true, classify: c.classify }), { optOut: false, via: null, ambiguous: true });
  assertEquals(c.asked.length, 0);
});

Deno.test("IA falhou (null ou erro): não suprime", async () => {
  assertEquals((await decideOptOut({ text: "agora não", waitingFlowReply: false, classify: classifier(null).classify })).optOut, false);
  assertEquals((await decideOptOut({ text: "agora não", waitingFlowReply: false, classify: classifier("throw").classify })).optOut, false);
});

Deno.test("mensagem comum não é ambígua: nem pergunta à IA", async () => {
  const c = classifier(true);
  assertEquals(await decideOptOut({ text: "Pode me mandar a proposta?", waitingFlowReply: false, classify: c.classify }), { optOut: false, via: null, ambiguous: false });
  assertEquals(c.asked.length, 0);
});
