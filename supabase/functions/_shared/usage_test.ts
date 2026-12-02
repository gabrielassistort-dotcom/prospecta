import { assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { AI_FALLBACK_CALL_USD, aiCallCost, ELEVENLABS_USD_PER_CHAR, logUsage, RESEND_USD_PER_EMAIL, roundUsd } from "./usage.ts";

Deno.test("custo de IA pelos tokens do gateway; sem usage, a média de uma chamada curta", () => {
  const c = aiCallCost({ prompt_tokens: 2000, completion_tokens: 500 });
  assertEquals(c.tokens, 2500);
  assertAlmostEquals(c.usd, (2000 * 0.5 + 500 * 3) / 1_000_000, 1e-12);
  assertEquals(aiCallCost(undefined), { tokens: 0, usd: AI_FALLBACK_CALL_USD });
});

Deno.test("preços por unidade: Resend por e-mail e ElevenLabs por caractere", () => {
  assertAlmostEquals(RESEND_USD_PER_EMAIL, 0.0004, 1e-12);
  assertEquals(roundUsd(1000 * ELEVENLABS_USD_PER_CHAR), 0.22);
});

Deno.test("logUsage grava o contato do custo e não derruba quem chama", async () => {
  const rows: Record<string, unknown>[] = [];
  const db = { from: () => ({ insert: async (r: Record<string, unknown>) => { rows.push(r); return { error: null }; } }) } as unknown as SupabaseClient;
  await logUsage(db, { provider: "resend", operation: "email_send", units: 1, est_usd: RESEND_USD_PER_EMAIL, contact_id: "x" });
  assertEquals(rows[0], { provider: "resend", operation: "email_send", search_id: null, units: 1, hits: 0, est_usd: 0.0004, contact_id: "x" });
  await logUsage(db, { provider: "evolution", operation: "whatsapp_text", units: 1, est_usd: 0 });
  assertEquals("contact_id" in rows[1], false);
  const broken = { from: () => ({ insert: () => { throw new Error("rede"); } }) } as unknown as SupabaseClient;
  await logUsage(broken, { provider: "evolution", operation: "message", units: 1, est_usd: 0 });
});

Deno.test("banco sem a coluna contact_id: grava de novo sem ela (o custo não se perde)", async () => {
  const rows: Record<string, unknown>[] = [];
  const db = { from: () => ({ insert: async (r: Record<string, unknown>) => {
    if ("contact_id" in r) return { error: { message: 'column "contact_id" of relation "provider_usage" does not exist' } };
    rows.push(r); return { error: null };
  } }) } as unknown as SupabaseClient;
  await logUsage(db, { provider: "lovable_ai", operation: "generate_opener", units: 10, est_usd: 0.001, contact_id: "c1" });
  assertEquals(rows.length, 1);
  assertEquals(rows[0].provider, "lovable_ai");
});
