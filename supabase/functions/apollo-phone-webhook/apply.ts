// Grava no contato o celular que o Apollo entregou pelo webhook (pedido no bulk_match da busca).
// O contato é achado por custom_fields.apollo_id. Regras:
// - contato sem telefone: o celular vira contacts.phone (phone_source = apollo);
// - contato que já tem telefone: nada é sobrescrito, o número do Apollo fica só em custom_fields.apollo_phone;
// - número que já é de outro contato (índice único idx_contacts_phone): fica em custom_fields, status "duplicado";
// - o Apollo pode repetir a entrega: a mesma resposta não grava de novo nem conta crédito duas vezes.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { APOLLO_PHONE_CREDITS, parseApolloPhoneWebhook } from "../_shared/providers/apollo.ts";
import { recordUsage } from "../_shared/providers/core.ts";

export type ApolloPhoneStatus = "achado" | "sem_numero" | "duplicado" | "ja_tinha";

export interface ApplyResult { received: number; updated: number; found: number; notFound: number; listIds: string[] }

interface ContactRow { id: string; phone: string | null; list_id: string | null; custom_fields: Record<string, unknown> | null }

export async function applyApolloPhones(db: SupabaseClient, body: unknown, now = new Date()): Promise<ApplyResult> {
  const { people, credits } = parseApolloPhoneWebhook(body);
  const out: ApplyResult = { received: people.length, updated: 0, found: 0, notFound: 0, listIds: [] };
  // Listas de quem ganhou telefone agora: o index manda para o aquecimento da Nina.
  const lists = new Set<string>();
  let newlyFound = 0;
  let processed = 0;
  let searchId: string | null = null;
  let contactId: string | null = null;

  for (const p of people) {
    const { data, error } = await db.from("contacts").select("id, phone, list_id, custom_fields")
      .eq("custom_fields->>apollo_id", p.id).limit(5);
    if (error) { console.error("[apollo-phone-webhook] leitura:", error.message); continue; }
    const rows = (data || []) as ContactRow[];
    if (!rows.length) { out.notFound++; continue; }

    for (const c of rows) {
      const cf = c.custom_fields || {};
      const prev = cf.apollo_phone as { status?: string; phone?: string | null } | undefined;
      // Entrega repetida: a mesma resposta já foi gravada.
      if (prev && prev.status !== "pendente" && (prev.phone ?? null) === p.phone) continue;
      processed++;

      const hasPhone = !!String(c.phone || "").trim();
      let status: ApolloPhoneStatus = !p.phone ? "sem_numero" : hasPhone ? "ja_tinha" : "achado";
      const record = (s: ApolloPhoneStatus) => ({
        status: s, phone: p.phone, numbers: p.numbers, apollo_status: p.status || null, received_at: now.toISOString(),
      });

      if (status === "achado") {
        const { error: upErr } = await db.from("contacts").update({
          phone: p.phone,
          custom_fields: { ...cf, apollo_phone: record("achado"), phone_source: "apollo" },
          updated_at: now.toISOString(),
        }).eq("id", c.id);
        if (!upErr) {
          out.updated++;
          out.found++;
          newlyFound++;
          if (c.list_id) lists.add(c.list_id);
          searchId ??= typeof cf.source_search_id === "string" ? cf.source_search_id : null;
          contactId = rows.length === 1 && people.length === 1 ? c.id : null;
          continue;
        }
        // 23505: o número já é de outro contato. Outro erro: registra e segue com o número só em custom_fields.
        if (upErr.code !== "23505") console.error("[apollo-phone-webhook] gravar telefone:", upErr.message);
        status = "duplicado";
      }

      const { error: cfErr } = await db.from("contacts").update({
        custom_fields: { ...cf, apollo_phone: record(status) }, updated_at: now.toISOString(),
      }).eq("id", c.id);
      if (cfErr) { console.error("[apollo-phone-webhook] gravar resultado:", cfErr.message); continue; }
      out.updated++;
      if (p.phone) { out.found++; newlyFound++; }
    }
  }

  // Gasto real: o credits_consumed da entrega; sem ele, 8 créditos por celular devolvido. Só conta entrega nova.
  if (processed > 0) {
    const units = credits ?? newlyFound * APOLLO_PHONE_CREDITS;
    if (units > 0) {
      await recordUsage(db, {
        provider: "apollo", operation: "phone_reveal", search_id: searchId, contact_id: contactId,
        units, hits: newlyFound, price_key: "apollo:credit",
      });
    }
  }
  out.listIds = [...lists];
  return out;
}
