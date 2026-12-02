// Motor do fluxo (runExecution REAL) contra o banco falso: contato em opt-out ou na supressão não recebe nada,
// a Evolution não é chamada e a execução é cancelada.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { FakeDb, type Row } from "../_shared/testing/fake_supabase.ts";
import { runExecution } from "./executor.ts";

const PHONE = "5548999990001";

function flowDb(opts: { contact?: Row | null; suppression?: Row[]; nodes?: Row[]; withContactId?: boolean }) {
  const db = new FakeDb({ clock: () => new Date("2026-11-10T13:00:00Z") });
  if (opts.contact !== null) {
    db.seed("contacts", [{ id: "c1", name: "Ana", phone: PHONE, status: "novo", is_blacklisted: false, custom_fields: {}, ...(opts.contact ?? {}) }]);
  }
  db.seed("suppression_list", opts.suppression ?? []);
  db.seed("whatsapp_instances", [{ id: "inst-1", is_active: true, status: "connected", is_default: true }]);
  const nodes = opts.nodes ?? [
    { id: "n0", type: "trigger", config: {} },
    // Texto sem {{variável}}: hoje o spintax come a chave interna e {{nome}} sai como "{nome}" (issue #10).
    { id: "n1", type: "message", config: { content: "Oi Ana, tudo bem?" } },
    { id: "n2", type: "message", config: { content: "Segunda mensagem." } },
  ];
  db.seed("flow_nodes", nodes.map((n) => ({ flow_id: "f1", ...n })));
  db.seed("flow_edges", nodes.slice(1).map((n, i) => ({ flow_id: "f1", source_node_id: nodes[i].id, source_handle: null, target_node_id: n.id })));
  const withContact = opts.withContactId !== false;
  db.seed("flow_executions", [{
    id: "x1", flow_id: "f1", status: "in_progress", current_node_id: "n0", ...(withContact ? { contact_id: "c1" } : {}),
    variables: { phone: PHONE, instance_id: "inst-1", flow_id: "f1", nome: "Ana", ...(withContact ? { contact_id: "c1" } : {}) },
  }]);
  return db;
}

async function run(db: FakeDb): Promise<Row> {
  return await (await runExecution(db.client, "x1")).json();
}

const CASES: Array<{ name: string; contact?: Row | null; suppression?: Row[]; withContactId?: boolean; reason: string }> = [
  { name: "contato com status optout", contact: { status: "optout" }, reason: "optout" },
  { name: "contato bloqueado depois do pedido de saída", contact: { status: "optout", is_blacklisted: true }, reason: "bloqueado" },
  { name: "telefone do contato na suppression_list (sem o 9º dígito)", suppression: [{ phone: "554899990001", reason: "optout" }], reason: "suprimido" },
  // Destinatário de campanha sem contato (CSV): o executor não tem quem conferir; a porta de envio barra pelo número.
  { name: "número na suppression_list sem contato (CSV)", contact: null, withContactId: false, suppression: [{ phone: PHONE, reason: "optout" }], reason: "suprimido" },
];

for (const c of CASES) {
  Deno.test(`fluxo não envia a quem saiu (${c.name}): Evolution não é chamada e a execução é cancelada`, async () => {
    const db = flowDb(c);
    const out = await run(db);
    assertEquals(out.cancelled, true);
    assertEquals(out.reason, c.reason);
    assertEquals(db.evolution.length, 0);
    assertEquals(db.rows("conversation_messages").length, 0);
    const x = db.get("flow_executions", "x1")!;
    assertEquals(x.status, "cancelled");
    assertEquals(x.current_node_id, "n1"); // parou no primeiro nó de envio
    assertEquals((x.variables as Row)._cancel_reason, c.reason);
    assert(db.rows("flow_execution_logs").some((l) => l.action === "send_blocked" && l.node_id === "n1"));
    assert(!db.rows("flow_execution_logs").some((l) => l.action === "message_sent"));
  });
}

Deno.test("fluxo: nó de IA com envio não gasta a chamada da IA nem envia para contato em opt-out", async () => {
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (() => { fetched++; return Promise.reject(new Error("não devia chamar")); }) as typeof fetch;
  try {
    const db = flowDb({
      contact: { status: "optout" },
      nodes: [{ id: "n0", type: "trigger", config: {} }, { id: "n1", type: "ai", config: { output_mode: "send", system_prompt: "Responda." } }],
    });
    const out = await run(db);
    assertEquals(out.cancelled, true);
    assertEquals(fetched, 0);
    assertEquals(db.evolution.length, 0);
    assertEquals(db.get("flow_executions", "x1")!.status, "cancelled");
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("controle: contato liberado recebe os dois nós de mensagem e o fluxo conclui", async () => {
  const db = flowDb({});
  const out = await run(db);
  assertEquals(out.completed, true);
  assertEquals(db.evolution.map((e) => e.content), ["Oi Ana, tudo bem?", "Segunda mensagem."]);
  assertEquals(db.evolution.every((e) => e.contact_id === "c1"), true);
  assertEquals(db.rows("conversation_messages").length, 2);
  assertEquals(db.get("flow_executions", "x1")!.status, "completed");
});

Deno.test("execução já cancelada (pedido de saída antes): o executor não envia nada", async () => {
  const db = flowDb({});
  db.get("flow_executions", "x1")!.status = "cancelled";
  const out = await run(db);
  assertEquals(out.skipped, true);
  assertEquals(out.reason, "already_finished");
  assertEquals(db.evolution.length, 0);
});
