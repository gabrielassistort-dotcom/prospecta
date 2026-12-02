// Envia contatos da lista para o Flow CRM da suíte (revisão 27/10/2026, conexão essencial).
// O núcleo (contrato, payload, envio na resposta do lead) mora em _shared/flowcrm.ts.
// Quem está suprimido, em opt-out ou perdido não vai. Resultado por contato em custom_fields.flowcrm.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { onlyAccessibleContacts, splitAccessibleContacts } from "../_shared/contact_access.ts";
import {
  CONCURRENCY, MAX_CONTACTS, SKIP_STATUS, flowCrmPayload, isVerified, loadFlowConfig, post, str,
  type Body, type ContactRow, type Outcome,
} from "../_shared/flowcrm.ts";

export { flowCrmPayload, isVerified } from "../_shared/flowcrm.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);

  let body: Body;
  try { body = (await req.json()) as Body; } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }

  const cfg = await loadFlowConfig(db);
  if (!cfg) {
    return json({ ok: false, message: "Configure a URL e o token do Flow CRM em Configurações › Integrações › Flow CRM." }, 400);
  }
  const { url, token } = cfg;

  if (body.action === "test") {
    if (!auth.isAdmin) return json({ ok: false, message: "Só administradores testam integrações." }, 403);
    const r = await post(url, token, {
      action: "contact.upsert",
      data: { name: "Teste Prospecta AI", phone: "", email: "teste@prospecta.local", tags: ["teste-prospecta"], source: "prospecta" },
    });
    return json({ ok: r.ok, message: r.ok ? "O Flow CRM recebeu o contato de teste (tag teste-prospecta)." : `Flow CRM respondeu ${r.status || "sem conexão"}: ${r.text || "sem detalhe"}` }, r.ok ? 200 : 400);
  }

  const ids = Array.isArray(body.contact_ids) ? body.contact_ids.filter((v): v is string => typeof v === "string") : [];
  const listId = typeof body.list_id === "string" && body.list_id ? body.list_id : null;
  if (!ids.length && !listId) return json({ ok: false, message: "Informe os contatos ou a lista." }, 400);
  const verifiedOnly = body.verified_only === true;

  let q = db.from("contacts").select("id, name, phone, company, status, audience, is_blacklisted, list_id, custom_fields").limit(MAX_CONTACTS);
  // Quem não é admin só entrega os próprios leads e os sem dono (a service role não passa pela RLS).
  const { allowed, denied } = await splitAccessibleContacts(db, auth, ids);
  q = ids.length ? q.in("id", allowed) : onlyAccessibleContacts(q.eq("list_id", listId!), auth);
  const { data, error } = await q;
  if (error) return json({ ok: false, message: `Não li os contatos: ${error.message}` }, 500);
  const contacts = (data || []) as ContactRow[];

  const listIds = [...new Set(contacts.map((c) => c.list_id).filter((v): v is string => !!v))];
  const listNames = new Map<string, string>();
  if (listIds.length) {
    const { data: lists } = await db.from("contact_lists").select("id, name").in("id", listIds);
    for (const l of (lists || []) as { id: string; name: string }[]) listNames.set(l.id, l.name);
  }

  const outcomes: Outcome[] = denied.map((id) => ({ id, name: "Lead de outra pessoa", result: "pulado" as const, detail: "de outra pessoa do time" }));
  const queue: ContactRow[] = [];
  for (const c of contacts) {
    const name = str(c.name) || "Sem nome";
    if (c.is_blacklisted || SKIP_STATUS.has(String(c.status || ""))) { outcomes.push({ id: c.id, name, result: "pulado", detail: "opt-out, perdido ou bloqueado" }); continue; }
    if (verifiedOnly && !isVerified(c.custom_fields)) { outcomes.push({ id: c.id, name, result: "pulado", detail: "não verificado" }); continue; }
    const { data: sup } = await db.rpc("is_suppressed", { p_phone: c.phone || "", p_email: str(c.custom_fields?.email) || null });
    if (sup === true) { outcomes.push({ id: c.id, name, result: "pulado", detail: "na lista de supressão" }); continue; }
    queue.push(c);
  }

  const now = new Date().toISOString();
  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const batch = queue.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map(async (c) => {
      const name = str(c.name) || "Sem nome";
      const r = await post(url, token, flowCrmPayload(c, listNames.get(c.list_id || "") || ""));
      const cf = c.custom_fields || {};
      const mark = r.ok
        ? { ...cf, flowcrm: { delivered_at: now, error: null } }
        : { ...cf, flowcrm: { ...(cf.flowcrm as object || {}), error: `${r.status}: ${r.text}`.slice(0, 200), failed_at: now } };
      await db.from("contacts").update({ custom_fields: mark }).eq("id", c.id);
      outcomes.push(r.ok ? { id: c.id, name, result: "enviado" } : { id: c.id, name, result: "erro", detail: `${r.status || "sem conexão"} ${r.text}`.trim() });
    }));
  }

  const sent = outcomes.filter((o) => o.result === "enviado").length;
  const errors = outcomes.filter((o) => o.result === "erro").length;
  const skipped = outcomes.filter((o) => o.result === "pulado").length;
  return json({ ok: true, sent, errors, skipped, outcomes });
});
