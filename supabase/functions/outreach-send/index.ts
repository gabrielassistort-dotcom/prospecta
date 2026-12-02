// Abordagem 1 a 1 pelo WhatsApp: confere números, envia uma mensagem ou um lote pequeno.
// Ações: resolve_contacts, send_single, send_bulk. Exige usuário logado.
// Cada envio vira uma linha em conversation_messages (source 'abordagem'), com status sent ou failed.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { isOfficialProvider } from "../_shared/whatsapp_provider.ts";
import { CONTATO_DE_OUTRA_PESSOA, splitAccessibleContacts } from "../_shared/contact_access.ts";
import { formatEvolutionError, randomDelayMs, resolveBestPhone, type EvolutionBody } from "./phone.ts";
// Quem pode receber e quanto o número ainda manda hoje é regra do banco, a mesma do disparo e do fluxo.
import {
  BLOCK_LABEL, RESERVATION_LABEL, checkRecipient, isNumberDeferReason, releaseInstanceSend, reserveInstanceSend, type Reservation,
} from "../_shared/compliance.ts";
import { normalizeOpenerVariant } from "../_shared/opener_variant.ts";
import { withinReplyWindow } from "../_shared/send_window.ts";
import { EVOLUTION_USD_PER_MESSAGE, logUsage } from "../_shared/usage.ts";

const MAX_PER_CALL = 50;
// Para antes do limite da edge function; o que sobrar volta em `pending` e a tela manda de novo.
// Cada envio pode levar o intervalo (até 8 s) mais 2 tentativas de 20 s: o último tem que caber antes de 150 s.
const TIME_BUDGET_MS = 90_000;
const SEND_TIMEOUT_MS = 20_000;
const ORIGINS = ["compor", "inbox", "fila"] as const;
type Origin = typeof ORIGINS[number];

// opener_variant: rótulo da abertura escolhida (A/B/C do generate-opener), gravado na mensagem para o funil.
interface ContactInput { contact_id?: string; text?: string; opener_variant?: string }

interface DbContact {
  id: string;
  name: string;
  phone: string | null;
  status: string | null;
  is_blacklisted: boolean | null;
  custom_fields: Record<string, unknown> | null;
  last_inbound_at: string | null;
  company: string | null;
  company_id: string | null;
}

interface Target {
  instanceId: string;
  instanceName: string;
  endpoint: string;
  apiKey: string;
}

interface SendResult {
  contact_id: string;
  success: boolean;
  skipped?: boolean;
  // Motivo do pulo (optout, suprimido, teto_diario, fora_da_janela...), para a tela e para parar o lote.
  reason?: string;
  message_id?: string | null;
  row_id?: string | null;
  resolved_phone?: string | null;
  error?: string | null;
}

interface OutreachBody {
  action?: unknown;
  contacts?: unknown;
  origin?: unknown;
  instance_id?: unknown;
  retry_message_id?: unknown;
  opener_variant?: unknown;
}

class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Instância escolhida na tela ou, sem escolha, a padrão / mais antiga que estiver conectada.
// O número oficial (Meta direto ou pela Zernio) não entra: a abordagem 1 a 1 é texto livre, que a Meta só aceita nas 24 h depois da resposta.
async function pickInstance(db: SupabaseClient, instanceId?: string): Promise<Target> {
  let q = db
    .from("whatsapp_instances")
    .select("id, name, instance_name, instance_id_external, provider_type, status, is_default, created_at")
    .eq("is_active", true);
  if (instanceId) q = q.eq("id", instanceId);
  else q = q.neq("provider_type", "official").neq("provider_type", "zernio");
  const { data, error } = await q.order("is_default", { ascending: false }).order("created_at", { ascending: true });
  if (error) throw new Error(`Erro ao ler instâncias: ${error.message}`);

  const rows = data || [];
  const inst = instanceId ? rows[0] : rows.find((r) => r.status === "connected");
  if (!inst) {
    throw new UserError(instanceId
      ? "Instância não encontrada ou desativada. Escolha outra em Instâncias."
      : "Nenhum WhatsApp conectado. Conecte um número em Instâncias.");
  }
  if (isOfficialProvider(inst.provider_type)) {
    throw new UserError("O número oficial envia só modelo aprovado, pelas campanhas. Para a abordagem 1 a 1, escolha um número da Evolution.");
  }
  if (inst.status !== "connected") {
    throw new UserError(`O WhatsApp "${inst.name || inst.instance_name}" não está conectado. Leia o QR Code em Instâncias.`);
  }

  const { data: secrets } = await db
    .from("whatsapp_instance_secrets")
    .select("api_url, api_key")
    .eq("instance_id", inst.id)
    .maybeSingle();
  if (!secrets?.api_url || !secrets?.api_key) {
    throw new UserError("Esta instância está sem endereço ou chave da Evolution. Refaça a conexão em Instâncias.");
  }

  // Mesma regra do send-evolution-message: na Evolution Cloud o caminho usa o id externo.
  const identifier = inst.provider_type === "evolution_cloud" && inst.instance_id_external
    ? inst.instance_id_external
    : inst.instance_name;
  const base = String(secrets.api_url).replace(/\/$/, "");
  return {
    instanceId: inst.id,
    instanceName: inst.name || inst.instance_name,
    endpoint: `${base}/message/sendText/${encodeURIComponent(identifier)}`,
    apiKey: secrets.api_key,
  };
}

async function sendText(target: Target, phone: string, text: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
    try {
      const resp = await fetch(target.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: target.apiKey },
        body: JSON.stringify({ number: phone, text }),
        signal: ctrl.signal,
      });
      const raw = await resp.text();
      let data: EvolutionBody | null = null;
      try { data = raw ? JSON.parse(raw) as EvolutionBody : null; } catch { data = { message: raw.slice(0, 200) }; }
      if (!resp.ok) return { ok: false, messageId: null, error: formatEvolutionError(data, phone, resp.status) };
      return { ok: true, messageId: data?.key?.id || data?.messageId || data?.id || null, error: null };
    } catch (e) {
      // Só repete erro de rede; resposta da Evolution não se repete para não mandar duas vezes.
      if (attempt === 1) {
        const aborted = e instanceof DOMException && e.name === "AbortError";
        return { ok: false, messageId: null, error: aborted ? "A Evolution demorou demais para responder." : `Falha de rede: ${String(e).slice(0, 150)}` };
      }
      await sleep(1000);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, messageId: null, error: "Falha desconhecida no envio." };
}

async function loadContacts(db: SupabaseClient, ids: string[]): Promise<Map<string, DbContact>> {
  if (!ids.length) return new Map();
  const { data, error } = await db
    .from("contacts")
    .select("id, name, phone, status, is_blacklisted, custom_fields, last_inbound_at, company, company_id")
    .in("id", ids);
  if (error) throw new Error(`Erro ao carregar contatos: ${error.message}`);
  return new Map((data || []).map((c) => [c.id, c as DbContact]));
}

interface SendCtx {
  db: SupabaseClient;
  target: Target;
  userId: string;
  origin: Origin;
}

// Envia para um contato e grava o resultado. Com retryRowId, atualiza a linha que tinha falhado.
async function sendToContact(ctx: SendCtx, contact: DbContact, text: string, retryRowId?: string, openerVariant?: string | null): Promise<SendResult> {
  const resolved = resolveBestPhone(contact);
  // Opt-out, perdido, bloqueado, telefone geral da empresa ou na supressão: não sai nada.
  // Sem celular segue o caminho de antes (linha com falha "sem número", para corrigir na Fila).
  const check = await checkRecipient(ctx.db, contact, "whatsapp", { phone: resolved.phone ?? "" });
  if (!check.ok && check.reason !== "sem_destino") {
    const reason = check.reason ?? "suprimido";
    return { contact_id: contact.id, success: false, skipped: true, reason, error: `${BLOCK_LABEL[reason]} Nada foi enviado.` };
  }

  // Resposta pela Caixa de entrada a quem escreveu nas últimas 24 h pode sair fora do horário; o teto vale sempre.
  const ignoreWindow = ctx.origin === "inbox" && withinReplyWindow(contact.last_inbound_at);
  let reservation: Reservation | null = null;
  if (resolved.phone) {
    reservation = await reserveInstanceSend(ctx.db, ctx.target.instanceId, ignoreWindow);
    if (!reservation.allowed) {
      const reason = reservation.reason ?? "teto_diario";
      return { contact_id: contact.id, success: false, skipped: true, reason, error: RESERVATION_LABEL[reason] };
    }
  }

  const result = resolved.phone
    ? await sendText(ctx.target, resolved.phone, text)
    : { ok: false, messageId: null, error: "O contato não tem número de celular válido." };
  // Não saiu: devolve a vaga do teto do dia.
  if (reservation && !result.ok) await releaseInstanceSend(ctx.db, ctx.target.instanceId);
  if (result.ok) await logUsage(ctx.db, { provider: "evolution", operation: "whatsapp_text", units: 1, hits: 1, est_usd: EVOLUTION_USD_PER_MESSAGE, contact_id: contact.id });

  const row = {
    contact_id: contact.id,
    direction: "outbound",
    channel: "whatsapp",
    content: text,
    source: "abordagem",
    instance_id: ctx.target.instanceId,
    message_id: result.messageId,
    status: result.ok ? "sent" : "failed",
    error_message: result.error,
    metadata: {
      resolved_phone: resolved.phone,
      phone_source: resolved.source,
      instance_name: ctx.target.instanceName,
      origin: ctx.origin,
      sent_by: ctx.userId,
      ...(openerVariant ? { opener_variant: openerVariant } : {}),
      ...(retryRowId ? { retried_at: new Date().toISOString() } : {}),
    },
  };

  let rowId: string | null = null;
  if (retryRowId) {
    // Reenvio mantém a origem da linha (fluxo, disparo ou abordagem).
    const { source: _source, ...retryPatch } = row;
    const { error } = await ctx.db.from("conversation_messages").update(retryPatch).eq("id", retryRowId);
    if (error) console.error("[outreach-send] falha ao atualizar a linha do reenvio:", error.message);
    rowId = retryRowId;
  } else {
    const { data, error } = await ctx.db.from("conversation_messages").insert(row).select("id").single();
    if (error) console.error("[outreach-send] falha ao gravar a mensagem:", error.message);
    rowId = data?.id ?? null;
  }

  // A linha nova move o lead pelo trigger do banco (contatado, first_outbound_at). O reenvio só ATUALIZA a
  // linha que tinha falhado e o trigger não roda: aí sobe de "novo" para "contatado" aqui.
  if (retryRowId && result.ok) {
    const now = new Date().toISOString();
    await ctx.db.from("contacts").update({ last_outbound_at: now }).eq("id", contact.id);
    if (!contact.status || contact.status === "novo") {
      await ctx.db.from("contacts").update({ status: "contatado" }).eq("id", contact.id);
    }
    await ctx.db.from("contacts").update({ first_outbound_at: now }).eq("id", contact.id).is("first_outbound_at", null);
  }

  return {
    contact_id: contact.id,
    success: result.ok,
    message_id: result.messageId,
    row_id: rowId,
    resolved_phone: resolved.phone,
    error: result.error,
  };
}

// Reenvio a partir da Fila: a mensagem e o contato vêm da linha que falhou.
async function loadRetryRow(db: SupabaseClient, id: string) {
  const { data } = await db
    .from("conversation_messages")
    .select("id, contact_id, content, direction, channel, status")
    .eq("id", id)
    .maybeSingle();
  if (!data || data.direction !== "outbound" || data.channel !== "whatsapp") {
    throw new UserError("Mensagem para reenvio não encontrada.", 404);
  }
  if (data.status !== "failed") throw new UserError("Esta mensagem já foi enviada.", 409);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ error: auth.message }, auth.status);

  let body: OutreachBody;
  try {
    const parsed = await req.json();
    body = parsed && typeof parsed === "object" ? parsed as OutreachBody : {};
  } catch { return json({ error: "Corpo inválido." }, 400); }

  try {
    const action = body.action;
    const inputs: ContactInput[] = Array.isArray(body.contacts) ? body.contacts : [];
    const origin: Origin = (ORIGINS as readonly unknown[]).includes(body.origin) ? body.origin as Origin : "compor";
    const instanceId = typeof body.instance_id === "string" && body.instance_id ? body.instance_id : undefined;
    // Variante da abertura: por contato (lote) ou uma só para o envio inteiro.
    const defaultVariant = normalizeOpenerVariant(body.opener_variant);
    const variantOf = (input: ContactInput | undefined) => normalizeOpenerVariant(input?.opener_variant) ?? defaultVariant;

    if (inputs.length > MAX_PER_CALL) {
      return json({ error: `Máximo de ${MAX_PER_CALL} contatos por envio. Divida em partes menores.` }, 400);
    }
    const ids = [...new Set(inputs.map((c) => c?.contact_id).filter((v): v is string => typeof v === "string" && !!v))];

    if (action === "resolve_contacts") {
      const { allowed, denied } = await splitAccessibleContacts(db, auth, ids);
      const contacts = await loadContacts(db, allowed);
      return json({
        results: ids.map((id) => {
          if (denied.includes(id)) return { contact_id: id, resolved_phone: null, error: CONTATO_DE_OUTRA_PESSOA };
          const c = contacts.get(id);
          if (!c) return { contact_id: id, resolved_phone: null, error: "Contato não encontrado." };
          const r = resolveBestPhone(c);
          return {
            contact_id: id,
            resolved_phone: r.phone,
            phone_source: r.source,
            candidates: r.candidates,
            is_blacklisted: !!c.is_blacklisted,
          };
        }),
      });
    }

    if (action === "send_single") {
      const retryId = typeof body.retry_message_id === "string" ? body.retry_message_id : undefined;
      const retryRow = retryId ? await loadRetryRow(db, retryId) : null;
      const contactId = retryRow?.contact_id || ids[0];
      // No reenvio vale o texto editado na tela; sem ele, o texto que tinha falhado.
      const text = String(inputs[0]?.text || retryRow?.content || "").trim();
      if (!contactId || !text) return json({ error: "Informe o contato e o texto da mensagem." }, 400);
      if ((await splitAccessibleContacts(db, auth, [contactId])).denied.length) return json({ error: CONTATO_DE_OUTRA_PESSOA }, 403);

      const contact = (await loadContacts(db, [contactId])).get(contactId);
      if (!contact) return json({ error: "Contato não encontrado." }, 404);

      const target = await pickInstance(db, instanceId);
      const result = await sendToContact({ db, target, userId: auth.userId, origin: retryRow ? "fila" : origin }, contact, text, retryRow?.id, variantOf(inputs[0]));
      return json({ ...result, instance_id: target.instanceId });
    }

    if (action === "send_bulk") {
      if (!ids.length) return json({ error: "Escolha pelo menos um contato." }, 400);
      const target = await pickInstance(db, instanceId);
      // Lead de outra pessoa do time fica pulado com o motivo; os demais seguem.
      const { allowed, denied } = await splitAccessibleContacts(db, auth, ids);
      const contacts = await loadContacts(db, allowed);
      const textById = new Map(inputs.map((c) => [c.contact_id, String(c.text ?? "").trim()]));
      const inputById = new Map(inputs.map((c) => [c.contact_id, c]));
      const ctx: SendCtx = { db, target, userId: auth.userId, origin };

      const started = Date.now();
      const results: SendResult[] = [];
      const pending: string[] = [];
      let sentSomething = false;
      // Teto do dia, número pausado ou fora da janela vale para o lote inteiro: os seguintes nem tentam
      // (ficam pulados com o motivo, não cancelados: a tela manda de novo depois).
      let stopped: SendResult | null = null;

      for (const id of denied) results.push({ contact_id: id, success: false, skipped: true, error: CONTATO_DE_OUTRA_PESSOA });
      for (const id of allowed) {
        if (stopped) { results.push({ contact_id: id, success: false, skipped: true, reason: stopped.reason, error: stopped.error }); continue; }
        if (Date.now() - started > TIME_BUDGET_MS) { pending.push(id); continue; }
        const contact = contacts.get(id);
        const text = textById.get(id) || "";
        if (!contact) { results.push({ contact_id: id, success: false, skipped: true, error: "Contato não encontrado." }); continue; }
        if (!text) { results.push({ contact_id: id, success: false, skipped: true, error: "Mensagem vazia." }); continue; }

        // Pausa entre mensagens (não antes da primeira) para o número não ser bloqueado.
        if (sentSomething) await sleep(randomDelayMs());
        const r = await sendToContact(ctx, contact, text, undefined, variantOf(inputById.get(id)));
        results.push(r);
        if (!r.skipped) sentSomething = true;
        if (isNumberDeferReason(r.reason)) stopped = r;
      }

      return json({
        sent: results.filter((r) => r.success).length,
        failed: results.filter((r) => !r.success && !r.skipped).length,
        skipped: results.filter((r) => r.skipped).length,
        total: ids.length,
        pending,
        instance_id: target.instanceId,
        results,
      });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, e.status);
    console.error("[outreach-send] erro:", e);
    return json({ error: e instanceof Error ? e.message : "Erro inesperado." }, 500);
  }
});
