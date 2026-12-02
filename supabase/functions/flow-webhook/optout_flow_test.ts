// "SAIR" no meio do fluxo, com cadência ativa: o caminho do flow-webhook (grava a entrada → decideOptOut →
// handleOptOut) encerra o fluxo e a cadência; depois disso nem o followup-processor nem o flow-executor
// (as funções reais) mandam mais nada. Banco falso em memória (_shared/testing/fake_supabase.ts).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { OPT_OUT_CONFIRMATION } from "../_shared/compliance.ts";
import { FakeDb } from "../_shared/testing/fake_supabase.ts";
import { runExecution } from "../flow-executor/executor.ts";
import { runDue } from "../followup-processor/processor.ts";
import { decideOptOut, handleOptOut } from "./optout.ts";

const PHONE = "5548999990001";
const VARIANTS = [PHONE, "554899990001"];
const DAY = 86_400_000;

function world(replyClosesCadence: boolean) {
  let now = new Date("2026-11-10T13:00:00Z"); // terça, 10h em São Paulo
  const db = new FakeDb({ clock: () => now, replyClosesCadence });
  db.seed("contacts", [{ id: "c1", name: "Ana", phone: PHONE, status: "contatado", is_blacklisted: false, audience: "b2b", whatsapp_valid: true, tags: [], custom_fields: { email: "ana@acme.com.br" } }]);
  db.seed("whatsapp_instances", [{ id: "inst-1", instance_name: "vendas", is_active: true, status: "connected", is_default: true }]);
  // Cadência no meio: o próximo WhatsApp sai amanhã.
  db.seed("followup_sequences", [{
    id: "seq", status: "active", timezone: "America/Sao_Paulo", on_reply_behavior: "cancel", ttl_days: 30, max_attempts: 9,
    send_window: { days: [true, true, true, true, true, true, true], start: "08:00", end: "20:00" }, post_actions: {},
  }]);
  db.seed("followup_steps", [0, 1, 2].map((i) => ({ id: `s${i}`, sequence_id: "seq", position: i, channel: "whatsapp", content_type: "text", content: `Passo ${i}`, delay_value: 1, delay_unit: "days", delay_type: "fixed" })));
  db.seed("followup_enrollments", [{
    id: "e1", contact_id: "c1", sequence_id: "seq", status: "active", current_step: 1,
    enrolled_at: "2026-11-09T12:00:00Z", next_send_at: "2026-11-11T13:00:00Z", variables: {},
  }]);
  db.seed("sdr_tasks", [{ id: "t1", contact_id: "c1", enrollment_id: "e1", type: "call", status: "open" }]);
  // Fluxo da campanha parado esperando resposta, e outro do mesmo número rodando (destinatário de CSV, sem contact_id).
  db.seed("flow_nodes", [
    { id: "n0", flow_id: "f1", type: "trigger", config: {} },
    { id: "n1", flow_id: "f1", type: "message", config: { content: "Você usa planilha hoje?", wait_for_reply: true } },
    { id: "n2", flow_id: "f1", type: "message", config: { content: "Posso te mostrar uma alternativa?" } },
  ]);
  db.seed("flow_edges", [
    { flow_id: "f1", source_node_id: "n0", source_handle: null, target_node_id: "n1" },
    { flow_id: "f1", source_node_id: "n1", source_handle: null, target_node_id: "n2" },
  ]);
  db.seed("flow_executions", [
    {
      id: "x-wait", flow_id: "f1", contact_id: "c1", status: "waiting", current_node_id: "n1",
      variables: { phone: PHONE, contact_id: "c1", instance_id: "inst-1", flow_id: "f1", _waiting_for: "reply", _default_next: "n2" },
    },
    { id: "x-run", flow_id: "f1", status: "in_progress", current_node_id: "n1", variables: { phone: "554899990001", instance_id: "inst-1", flow_id: "f1" } },
  ]);
  return { db, setNow: (d: Date) => { now = d; }, now: () => now };
}

for (const viaTrigger of [true, false]) {
  Deno.test(`"SAIR" no meio do fluxo encerra o fluxo e a cadência e nada mais é enviado${viaTrigger ? "" : " (sem o trigger de resposta: suppress_contact cancela)"}`, async () => {
    const w = world(viaTrigger);
    const db = w.db;

    // 1. flow-webhook grava a entrada (o trigger do banco roda aqui).
    db.insertRow("conversation_messages", { contact_id: "c1", direction: "inbound", channel: "whatsapp", content: "SAIR", source: "webhook" });

    // 2. Mesmo com fluxo esperando resposta de pergunta, "SAIR" é saída pela regra (sem gastar IA).
    let classified = 0;
    const decision = await decideOptOut({ text: "SAIR", waitingFlowReply: true, classify: () => { classified++; return Promise.resolve(false); } });
    assertEquals(decision, { optOut: true, via: "regra", ambiguous: false });
    assertEquals(classified, 0);

    // 3. Confirma uma vez e tira o contato de tudo.
    const out = await handleOptOut(db.client, { contactId: "c1", phone: PHONE, phoneVariants: VARIANTS, instanceId: "inst-1", text: "SAIR" });
    assertEquals(out.confirmed, true);
    assertEquals(out.suppressed, true);
    assertEquals(db.evolution.map((e) => e.content), [OPT_OUT_CONFIRMATION]);

    const contact = db.get("contacts", "c1")!;
    assertEquals(contact.status, "optout");
    assertEquals(contact.is_blacklisted, true);
    assert(db.rows("suppression_list").some((s) => s.phone === PHONE && s.reason === "optout"));
    assertEquals(db.get("followup_enrollments", "e1")!.status, viaTrigger ? "replied" : "cancelled");
    assertEquals(db.get("flow_executions", "x-wait")!.status, "cancelled");
    assertEquals(db.get("flow_executions", "x-run")!.status, "cancelled"); // pego pelo telefone (variables->>phone)
    assertEquals(db.get("sdr_tasks", "t1")!.status, "skipped");

    // 4. Uma semana de cron do follow-up e o executor retomando os dois fluxos: nada sai.
    for (let d = 1; d <= 7; d++) {
      w.setNow(new Date(w.now().getTime() + DAY));
      await runDue(db.client, { clock: w.now, pauseMs: 0 });
    }
    for (const id of ["x-wait", "x-run"]) {
      const res = await (await runExecution(db.client, id)).json();
      assertEquals(res.reason, "already_finished");
    }
    assertEquals(db.evolution.length, 1); // só a confirmação
    assertEquals(db.rows("conversation_messages").filter((m) => m.direction === "outbound" && m.source !== "optout").length, 0);
  });
}

Deno.test("mesmo se a execução escapar do cancelamento, o executor barra o envio a quem saiu", async () => {
  const w = world(true);
  const db = w.db;
  await handleOptOut(db.client, { contactId: "c1", phone: PHONE, phoneVariants: VARIANTS, instanceId: "inst-1", text: "SAIR" });
  // Execução retomada à força (ex.: corrida com o flow-webhook): o nó de envio ainda confere o contato.
  Object.assign(db.get("flow_executions", "x-wait")!, { status: "in_progress", current_node_id: "n2" });
  const res = await (await runExecution(db.client, "x-wait")).json();
  assertEquals(res.cancelled, true);
  assertEquals(res.reason, "bloqueado");
  assertEquals(db.evolution.map((e) => e.content), [OPT_OUT_CONFIRMATION]);
});

Deno.test("controle: sem o SAIR, a mesma cadência e o mesmo fluxo seguem enviando", async () => {
  const w = world(true);
  const db = w.db;
  w.setNow(new Date(w.now().getTime() + DAY));
  await runDue(db.client, { clock: w.now, pauseMs: 0 });
  Object.assign(db.get("flow_executions", "x-wait")!, { status: "in_progress", current_node_id: "n2" });
  await runExecution(db.client, "x-wait");
  assertEquals(db.evolution.map((e) => e.content), ["Passo 1", "Posso te mostrar uma alternativa?"]);
});
