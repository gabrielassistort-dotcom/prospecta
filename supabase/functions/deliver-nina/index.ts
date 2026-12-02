// Envia contatos da lista para a Nina (Nina Zernio), que faz o primeiro contato pelo WhatsApp oficial.
// O núcleo (contrato, filtros, gravação do resultado) mora em _shared/nina.ts; o aquecimento automático das listas,
// em _shared/nina_auto.ts. Aqui: o botão da lista, o teste da conexão e a ação "auto" (aquecer agora).
// Quem está suprimido, em opt-out, perdido ou sem telefone não vai. Resultado por contato em custom_fields.nina.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import {
  MAX_CONTACTS, errorText, loadNinaConfig, post, sendToNina, summarize, type Body, type ContactRow,
} from "../_shared/nina.ts";
import { autoWarm, listOrigins } from "../_shared/nina_auto.ts";
import { ninaReplyWebhookUrl } from "../_shared/webhook_token.ts";

export { hasWhatsApp, ninaLead, ninaLeadId, readResults, type ContactRow, type NinaStatus } from "../_shared/nina.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);

  let body: Body;
  try { body = (await req.json()) as Body; } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }

  // Endereço que a Nina chama quando o lead responde. Só admin vê: a URL leva o token.
  if (body.action === "reply_webhook_url") {
    if (!auth.isAdmin) return json({ ok: false, message: "Só administradores veem o endereço do webhook." }, 403);
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    if (!supabaseUrl) return json({ ok: false, message: "Endereço do servidor indisponível." }, 500);
    try {
      return json({ ok: true, url: await ninaReplyWebhookUrl(db, supabaseUrl) });
    } catch (e) {
      return json({ ok: false, message: e instanceof Error ? e.message : "Não consegui criar o endereço." }, 500);
    }
  }

  const cfg = await loadNinaConfig(db);
  if (!cfg) {
    return json({ ok: false, message: "Configure a URL e a chave da Nina em Configurações › Nina Zernio." }, 400);
  }
  const { url, token } = cfg;

  // Teste sem efeito: lista vazia. A Nina confere a chave e o recurso antes de olhar o corpo, então
  // "Nenhum lead no corpo" (400) prova que os dois estão certos, sem cadastrar ninguém nem mandar mensagem.
  if (body.action === "test") {
    if (!auth.isAdmin) return json({ ok: false, message: "Só administradores testam integrações." }, 403);
    const r = await post(url, token, []);
    const detail = errorText(r);
    if (r.status === 400 && /nenhum lead/i.test(detail)) return json({ ok: true, message: "A Nina aceitou a chave e a entrada de leads está ligada." });
    if (r.status === 401) return json({ ok: false, message: "A Nina recusou a chave. Confira a chave de entrada (nina_...)." }, 400);
    if (r.status === 403) return json({ ok: false, message: `A Nina respondeu: ${detail}` }, 400);
    if (r.status === 404) return json({ ok: false, message: "Endereço não encontrado. A URL deve ser a da função lead-inbound da Nina." }, 400);
    return json({ ok: false, message: `A Nina respondeu ${r.status || "sem conexão"}: ${detail}` }, 400);
  }

  // Aquecer agora: mesma rotina do automático, para a lista dada ou para todas as listas marcadas.
  if (body.action === "auto") {
    const only = typeof body.list_id === "string" && body.list_id ? [body.list_id] : undefined;
    const result = await autoWarm(db, { listIds: only });
    return json({ ok: true, ...result });
  }

  const ids = Array.isArray(body.contact_ids) ? body.contact_ids.filter((v): v is string => typeof v === "string") : [];
  const listId = typeof body.list_id === "string" && body.list_id ? body.list_id : null;
  if (!ids.length && !listId) return json({ ok: false, message: "Informe os contatos ou a lista." }, 400);
  const whatsappOnly = body.whatsapp_only === true;

  let q = db.from("contacts")
    .select("id, name, phone, company, city, status, audience, is_blacklisted, whatsapp_valid, list_id, custom_fields")
    .limit(MAX_CONTACTS);
  q = ids.length ? q.in("id", ids) : q.eq("list_id", listId!);
  const { data, error } = await q;
  if (error) return json({ ok: false, message: `Não li os contatos: ${error.message}` }, 500);
  const contacts = (data || []) as ContactRow[];

  const listIds = [...new Set(contacts.map((c) => c.list_id).filter((v): v is string => !!v))];
  const listNames = new Map<string, string>();
  if (listIds.length) {
    const { data: lists } = await db.from("contact_lists").select("id, name").in("id", listIds);
    for (const l of (lists || []) as { id: string; name: string }[]) listNames.set(l.id, l.name);
  }

  // Texto de origem por contato: o do modelo de aquecimento da lista (ou da pasta dela); sem modelo, o padrão.
  const origins = await listOrigins(db, listIds);
  const outcomes = await sendToNina(db, cfg, contacts, {
    whatsappOnly, listNames, originFor: (c) => origins.get(c.list_id || ""),
  });
  return json({ ok: true, ...summarize(outcomes), outcomes });
});
