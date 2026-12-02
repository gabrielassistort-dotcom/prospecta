// Abordagem 1 a 1 por e-mail, via Resend. Ações: send_single, send_bulk. Exige usuário logado.
// Toda a regra de envio (supressão, e-mail pessoal no B2B, verificação, teto diário, List-Unsubscribe)
// fica em _shared/email.ts, a mesma porta do follow-up. Barrado volta skipped com o motivo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { CONTATO_DE_OUTRA_PESSOA, splitAccessibleContacts } from "../_shared/contact_access.ts";
import {
  EMAIL_CONTACT_COLUMNS,
  EmailSetupError,
  loadSender,
  sendEmailToContact,
  type Audience,
  type EmailContact,
  type EmailSendResult,
  type Sender,
} from "../_shared/email.ts";
import { normalizeOpenerVariant } from "../_shared/opener_variant.ts";

const MAX_PER_CALL = 50;
// Cada contato pode levar verificação (25 s) + Resend (25 s): o último precisa caber antes de 150 s.
const TIME_BUDGET_MS = 80_000;
// O Resend aceita 2 chamadas por segundo no plano padrão.
const GAP_MS = 600;
const ORIGINS = ["compor", "inbox", "fila"] as const;
type Origin = typeof ORIGINS[number];

class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

async function loadContacts(db: SupabaseClient, ids: string[]): Promise<Map<string, EmailContact>> {
  if (!ids.length) return new Map();
  const { data, error } = await db.from("contacts").select(EMAIL_CONTACT_COLUMNS).in("id", ids);
  if (error) throw new Error(`Erro ao carregar contatos: ${error.message}`);
  return new Map((data || []).map((c) => [c.id, c as EmailContact]));
}

interface SendCtx { db: SupabaseClient; sender: Sender; userId: string; origin: Origin; audience: Audience | null }

interface EmailInput { contact_id?: string; text?: string; opener_variant?: string }

interface EmailBody {
  action?: unknown;
  contacts?: unknown;
  origin?: unknown;
  subject?: unknown;
  audience?: unknown;
  retry_message_id?: unknown;
  opener_variant?: unknown;
}

interface RetryRow { id: string; contact_id: string; content: string; metadata: Record<string, unknown> | null }

function sendToContact(
  ctx: SendCtx, contact: EmailContact, text: string, subject: string, retryRowId?: string, openerVariant?: string | null,
): Promise<EmailSendResult> {
  return sendEmailToContact(ctx.db, ctx.sender, contact, {
    text, subject, source: "abordagem", origin: ctx.origin, userId: ctx.userId, audience: ctx.audience, retryRowId, openerVariant,
  });
}

async function getSender(db: SupabaseClient): Promise<Sender> {
  try {
    return await loadSender(db);
  } catch (e) {
    if (e instanceof EmailSetupError) throw new UserError(e.message);
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ error: auth.message }, auth.status);

  let body: EmailBody;
  try {
    const parsed = await req.json();
    body = parsed && typeof parsed === "object" ? parsed as EmailBody : {};
  } catch { return json({ error: "Corpo inválido." }, 400); }

  try {
    const action = body.action;
    const inputs: EmailInput[] = Array.isArray(body.contacts) ? body.contacts : [];
    const origin: Origin = (ORIGINS as readonly unknown[]).includes(body.origin) ? body.origin as Origin : "compor";
    const subject = String(body.subject || "").trim();
    const audience: Audience | null = body.audience === "b2b" || body.audience === "b2c" ? body.audience : null;
    // Variante da abertura (A/B/C do generate-opener): por contato ou uma só para o envio.
    const defaultVariant = normalizeOpenerVariant(body.opener_variant);
    const variantOf = (input: EmailInput | undefined) => normalizeOpenerVariant(input?.opener_variant) ?? defaultVariant;

    if (inputs.length > MAX_PER_CALL) {
      return json({ error: `Máximo de ${MAX_PER_CALL} contatos por envio. Divida em partes menores.` }, 400);
    }
    const ids = [...new Set(inputs.map((c) => c?.contact_id).filter((v): v is string => typeof v === "string" && !!v))];

    if (action === "send_single") {
      const retryId = typeof body.retry_message_id === "string" ? body.retry_message_id : undefined;
      let retryRow: RetryRow | null = null;
      if (retryId) {
        const { data } = await db
          .from("conversation_messages")
          .select("id, contact_id, content, direction, channel, status, metadata")
          .eq("id", retryId)
          .maybeSingle();
        if (!data || data.direction !== "outbound" || data.channel !== "email") {
          return json({ error: "Mensagem para reenvio não encontrada." }, 404);
        }
        if (data.status !== "failed") return json({ error: "Esta mensagem já foi enviada." }, 409);
        retryRow = data;
      }

      const contactId = retryRow?.contact_id || ids[0];
      // No reenvio vale o texto editado na tela; sem ele, o texto que tinha falhado.
      const text = String(inputs[0]?.text || retryRow?.content || "").trim();
      if (!contactId || !text) return json({ error: "Informe o contato e o texto da mensagem." }, 400);
      if ((await splitAccessibleContacts(db, auth, [contactId])).denied.length) return json({ error: CONTATO_DE_OUTRA_PESSOA }, 403);
      const contact = (await loadContacts(db, [contactId])).get(contactId);
      if (!contact) return json({ error: "Contato não encontrado." }, 404);

      const sender = await getSender(db);
      const subj = retryRow ? String(retryRow.metadata?.subject || subject) : subject;
      const result = await sendToContact(
        { db, sender, userId: auth.userId, origin: retryRow ? "fila" : origin, audience }, contact, text, subj, retryRow?.id, variantOf(inputs[0]),
      );
      return json(result);
    }

    if (action === "send_bulk") {
      if (!ids.length) return json({ error: "Escolha pelo menos um contato." }, 400);
      const sender = await getSender(db);
      // Lead de outra pessoa do time fica pulado com o motivo; os demais seguem.
      const { allowed, denied } = await splitAccessibleContacts(db, auth, ids);
      const contacts = await loadContacts(db, allowed);
      const textById = new Map(inputs.map((c) => [c.contact_id, String(c.text ?? "").trim()]));
      const inputById = new Map(inputs.map((c) => [c.contact_id, c]));
      const ctx: SendCtx = { db, sender, userId: auth.userId, origin, audience };

      const started = Date.now();
      const results: EmailSendResult[] = [];
      const pending: string[] = [];
      for (const id of denied) results.push({ contact_id: id, success: false, skipped: true, error: CONTATO_DE_OUTRA_PESSOA });
      for (const id of allowed) {
        if (Date.now() - started > TIME_BUDGET_MS) { pending.push(id); continue; }
        const contact = contacts.get(id);
        const text = textById.get(id) || "";
        if (!contact) { results.push({ contact_id: id, success: false, skipped: true, error: "Contato não encontrado." }); continue; }
        if (!text) { results.push({ contact_id: id, success: false, skipped: true, error: "Mensagem vazia." }); continue; }
        if (results.some((r) => !r.skipped)) await new Promise((r) => setTimeout(r, GAP_MS));
        results.push(await sendToContact(ctx, contact, text, subject, undefined, variantOf(inputById.get(id))));
      }

      return json({
        sent: results.filter((r) => r.success).length,
        failed: results.filter((r) => !r.success && !r.skipped).length,
        skipped: results.filter((r) => r.skipped).length,
        total: ids.length,
        pending,
        results,
      });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, e.status);
    console.error("[email-send] erro:", e);
    return json({ error: e instanceof Error ? e.message : "Erro inesperado." }, 500);
  }
});
