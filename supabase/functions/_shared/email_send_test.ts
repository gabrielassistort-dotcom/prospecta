// Porta de e-mail ponta a ponta com banco e Resend falsos: teto por remetente e B2B frio com e-mail pessoal.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sendEmailToContact, type EmailContact, type Sender } from "./email.ts";
import { apolloEmail } from "./providers/apollo.ts";

interface Recorded { rpc: Array<[string, Record<string, unknown> | undefined]>; inserts: Array<[string, Record<string, unknown>]> }

function fakeDb(reserve: Record<string, unknown> = { allowed: true }) {
  const rec: Recorded = { rpc: [], inserts: [] };
  const chain = (table: string): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "order", "limit", "update"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: null, error: null });
    q.single = async () => ({ data: { id: "row-1" }, error: null });
    q.insert = (row: Record<string, unknown>) => {
      rec.inserts.push([table, row]);
      return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "row-1" }, error: null }) }) });
    };
    return q;
  };
  const db = {
    from: (table: string) => chain(table),
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      rec.rpc.push([fn, args]);
      if (fn === "reserve_email_send") return { data: reserve, error: null };
      return { data: false, error: null };
    },
  } as unknown as SupabaseClient;
  return { db, rec };
}

const sender: Sender = { key: "k", fromEmail: "vendas@acme.com.br", fromName: "Ana", replyTo: null, requireVerification: true };
const now = new Date().toISOString();
const contact = (cf: Record<string, unknown>, extra: Partial<EmailContact> = {}): EmailContact => ({
  id: "c1", status: "novo", is_blacklisted: false,
  custom_fields: { ...cf, email_check: { verdict: "valid", at: now, email: String(cf.email) } }, ...extra,
});
const input = { text: "Oi", subject: "Olá", source: "abordagem" as const, origin: "compor", userId: "u1" };

function stubResend(status = 200) {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(status === 200 ? { id: "e1" } : { message: "x" }), { status })) as typeof fetch;
  return () => { globalThis.fetch = original; };
}

Deno.test("reserva e devolve a vaga pelo remetente (teto por caixa)", async () => {
  const restore = stubResend(500);
  try {
    const { db, rec } = fakeDb();
    const out = await sendEmailToContact(db, sender, contact({ email: "joao@cliente.com.br" }), { ...input, openerVariant: "b" });
    assertEquals(out.success, false);
    assertEquals(rec.rpc.find(([fn]) => fn === "reserve_email_send")?.[1], { p_sender: "vendas@acme.com.br" });
    assertEquals(rec.rpc.find(([fn]) => fn === "release_email_send")?.[1], { p_sender: "vendas@acme.com.br" });
    const msg = rec.inserts.find(([t]) => t === "conversation_messages")?.[1];
    assertEquals((msg?.metadata as Record<string, unknown>).opener_variant, "B");
  } finally { restore(); }
});

Deno.test("teto da caixa batido: pulado, sem chamar o Resend", async () => {
  const { db } = fakeDb({ allowed: false, reason: "teto_diario", sender: "vendas@acme.com.br" });
  const out = await sendEmailToContact(db, sender, contact({ email: "joao@cliente.com.br" }), input);
  assertEquals(out.skipped, true);
  assertEquals(out.reason, "teto_diario");
});

Deno.test("B2B frio com e-mail pessoal do Apollo é barrado; quem já respondeu não", async () => {
  const apollo = apolloEmail({ personal_emails: ["joao@gmail.com"] });
  assertEquals(apollo, { email: "joao@gmail.com", email_type: "personal" });
  const cf = { email: apollo.email, email_type: apollo.email_type, audience: "b2b" };

  const cold = fakeDb();
  const out = await sendEmailToContact(cold.db, sender, contact(cf), input);
  assertEquals(out.reason, "email_pessoal_b2b");
  assertEquals(cold.rec.rpc.some(([fn]) => fn === "reserve_email_send"), false);

  // Público pela coluna do contato (contacts.audience), sem company_id.
  const byColumn = fakeDb();
  assertEquals((await sendEmailToContact(byColumn.db, sender, contact({ email: apollo.email, email_type: "personal" }, { audience: "b2b" }), input)).reason, "email_pessoal_b2b");

  const restore = stubResend();
  try {
    const warm = fakeDb();
    const replied = await sendEmailToContact(warm.db, sender, contact(cf, { first_reply_at: now }), input);
    assertEquals(replied.success, true);
  } finally { restore(); }
});
