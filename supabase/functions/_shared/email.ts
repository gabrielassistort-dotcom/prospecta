// E-mail saudável: uma porta só para Compor, fila de reenvio e follow-up.
// Ordem de cada envio: conformidade (status, supressão) → e-mail pessoal no B2B → verificação (ZeroBounce)
// → teto diário → Resend com List-Unsubscribe e rodapé de saída → linha em conversation_messages.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BLOCK_LABEL, checkRecipient, releaseEmailSend, reserveEmailSend, type BlockReason } from "./compliance.ts";
import { normalizeOpenerVariant } from "./opener_variant.ts";
import { describeHttpError, fetchJson, getProviderKey, recordUsage } from "./providers/core.ts";
import { verifyEmail, type EmailVerdict } from "./providers/zerobounce.ts";
import { logUsage, RESEND_USD_PER_EMAIL } from "./usage.ts";

// ── Montagem (funções puras, testadas em email_test.ts) ──

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;

export function isValidEmail(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v.trim());
}

// E-mail do contato fica em custom_fields.email (às vezes em emails[]).
export function contactEmail(customFields: Record<string, unknown> | null | undefined): string | null {
  const cf = customFields || {};
  if (isValidEmail(cf.email)) return String(cf.email).trim().toLowerCase();
  if (Array.isArray(cf.emails)) {
    const hit = cf.emails.find(isValidEmail);
    if (hit) return String(hit).trim().toLowerCase();
  }
  return null;
}

// "Ana <ana@x.com>" ou "ana@x.com" → "ana@x.com".
export function parseAddress(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  const v = (m ? m[1] : s).trim().toLowerCase();
  return isValidEmail(v) ? v : null;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Texto simples vira HTML com quebra de linha; o texto puro vai junto para quem não lê HTML.
export function textToHtml(text: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${
    escapeHtml(text).replace(/\r?\n/g, "<br>")
  }</div>`;
}

// Nome do remetente sem aspas e sem quebra de linha (evita cabeçalho quebrado).
export function formatFrom(fromEmail: string, fromName?: string | null): string {
  const name = String(fromName || "").replace(/["<>\r\n]/g, "").trim();
  return name ? `${name} <${fromEmail}>` : fromEmail;
}

export function unsubscribeUrl(supabaseUrl: string, token: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/unsubscribe?t=${encodeURIComponent(token)}`;
}

// RFC 2369 + RFC 8058: o Gmail e o Yahoo exigem os dois para remetente em volume.
export function buildUnsubscribeHeaders(url: string, mailto?: string | null): Record<string, string> {
  const parts = [];
  if (mailto && isValidEmail(mailto)) parts.push(`<mailto:${mailto.trim()}?subject=unsubscribe>`);
  parts.push(`<${url}>`);
  return {
    "List-Unsubscribe": parts.join(", "),
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export const FOOTER_TEXT = "Não quer mais receber nossos e-mails? Saia com um clique:";

export interface ResendPayload {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  reply_to?: string;
  headers?: Record<string, string>;
}

export function buildResendPayload(input: {
  fromEmail: string;
  fromName?: string | null;
  to: string;
  subject?: string | null;
  text: string;
  replyTo?: string | null;
  unsubscribeUrl?: string | null;
  /** Cabeçalhos extras (Message-ID, In-Reply-To, References). */
  extraHeaders?: Record<string, string> | null;
}): ResendPayload {
  const subject = String(input.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200) || "Olá";
  const url = input.unsubscribeUrl || "";
  const text = url ? `${input.text}\n\n--\n${FOOTER_TEXT} ${url}` : input.text;
  const html = url
    ? `${textToHtml(input.text)}<p style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#666;margin-top:24px">${
      escapeHtml(FOOTER_TEXT)
    } <a href="${escapeHtml(url)}" style="color:#666">sair da lista</a></p>`
    : textToHtml(input.text);
  const payload: ResendPayload = { from: formatFrom(input.fromEmail, input.fromName), to: [input.to], subject, html, text };
  const replyTo = input.replyTo && isValidEmail(input.replyTo) ? input.replyTo : null;
  if (replyTo) payload.reply_to = replyTo;
  const headers = { ...(input.extraHeaders || {}), ...(url ? buildUnsubscribeHeaders(url, replyTo || input.fromEmail) : {}) };
  if (Object.keys(headers).length) payload.headers = headers;
  return payload;
}

// ── Fio da conversa (follow-up "Re:") ──

export function isReplySubject(subject: string | null | undefined): boolean {
  return /^\s*(re|res|resp)\s*:/i.test(String(subject || ""));
}

// Message-ID nosso (RFC 5322), no domínio do remetente: é ele que o próximo "Re:" cita.
export function newMessageId(fromEmail: string, uuid: string = crypto.randomUUID()): string {
  const domain = (fromEmail.split("@")[1] || "mail.invalid").replace(/[^a-z0-9.-]/gi, "").toLowerCase() || "mail.invalid";
  return `<${uuid}@${domain}>`;
}

// "Re:" de um e-mail anterior: In-Reply-To e References apontam para o Message-ID dele, para cair no mesmo fio.
export function threadHeaders(subject: string | null | undefined, previousMessageId: string | null | undefined): Record<string, string> {
  const prev = String(previousMessageId || "").trim();
  if (!isReplySubject(subject) || !/^<[^<>\s]+@[^<>\s]+>$/.test(prev)) return {};
  return { "In-Reply-To": prev, References: prev };
}

export type Audience = "b2b" | "b2c";

// No B2B o e-mail pessoal (gmail etc. vindo do Apollo) não recebe abordagem FRIA. Lê custom_fields.email_type,
// que a fonte grava ('work' | 'personal'); sem o campo: desconhecido, segue. Quem já respondeu não é frio.
export function personalEmailBlocked(
  cf: Record<string, unknown> | null | undefined, audience: Audience | null, firstReplyAt?: string | null,
): boolean {
  if (firstReplyAt) return false;
  return audience === "b2b" && String(cf?.email_type || "").trim().toLowerCase() === "personal";
}

export interface EmailCheckCache { verdict: EmailVerdict; at: string; email?: string }

// Cache vale para o mesmo endereço por 90 dias.
export const EMAIL_CHECK_TTL_DAYS = 90;
export function cachedVerdict(cf: Record<string, unknown> | null | undefined, email: string, now = new Date()): EmailVerdict | null {
  const c = cf?.email_check as EmailCheckCache | undefined;
  if (!c?.verdict || !c.at) return null;
  if (c.email && c.email.toLowerCase() !== email.toLowerCase()) return null;
  const age = now.getTime() - new Date(c.at).getTime();
  if (!(age >= 0 && age < EMAIL_CHECK_TTL_DAYS * 86_400_000)) return null;
  return c.verdict;
}

// ── Envio ──

const RESEND_TEST_FROM = "onboarding@resend.dev";

export interface Sender {
  key: string;
  fromEmail: string;
  fromName: string;
  replyTo: string | null;
  /** app_settings.email_require_verification (padrão 'on'): e-mail frio só sai verificado. Ausente conta como ligado. */
  requireVerification?: boolean;
}

// Setting novo, sem linha no banco por padrão: ausente ou vazio vale 'on'. Só 'off' desliga.
export const EMAIL_REQUIRE_VERIFICATION_KEY = "email_require_verification";
export function requireVerificationFrom(value: unknown): boolean {
  return String(value ?? "").trim().toLowerCase() !== "off";
}

export class EmailSetupError extends Error {}

export async function loadSender(db: SupabaseClient): Promise<Sender> {
  const key = await getProviderKey(db, "resend");
  if (!key) throw new EmailSetupError("O Resend não está conectado. Conecte em Configurações → Integrações.");
  const { data } = await db.from("app_settings").select("key, value").in("key", ["resend_from_email", "resend_from_name", "resend_reply_to", EMAIL_REQUIRE_VERIFICATION_KEY]);
  const map = new Map((data || []).map((r: { key: string; value: unknown }) => [r.key, String(r.value || "").trim()]));
  // Sem remetente próprio sai pelo endereço de teste do Resend, que só entrega para o dono da conta.
  const saved = map.get("resend_from_email") || "";
  const fromEmail = isValidEmail(saved) ? saved : RESEND_TEST_FROM;
  const reply = map.get("resend_reply_to") || "";
  return {
    key, fromEmail, fromName: map.get("resend_from_name") || "", replyTo: isValidEmail(reply) ? reply : null,
    requireVerification: requireVerificationFrom(map.get(EMAIL_REQUIRE_VERIFICATION_KEY)),
  };
}

export interface EmailContact {
  id: string;
  status: string | null;
  is_blacklisted: boolean | null;
  phone?: string | null;
  custom_fields: Record<string, unknown> | null;
  unsubscribe_token?: string | null;
  /** Nome da empresa: confere a lista de exclusão. */
  company?: string | null;
  company_id?: string | null;
  lead_company_id?: string | null;
  /** Já respondeu alguma vez: e-mail para ele não é frio. */
  first_reply_at?: string | null;
  /** Público gravado no contato (contacts.audience): 'b2b' | 'b2c'. */
  audience?: string | null;
}

export const EMAIL_CONTACT_COLUMNS = "id, status, is_blacklisted, phone, custom_fields, unsubscribe_token, company, company_id, lead_company_id, first_reply_at, audience";

export type EmailSkipReason =
  | BlockReason
  | "email_pessoal_b2b"
  | "email_invalido"
  | "sem_verificacao"
  | "teto_diario";

export const EMAIL_SKIP_LABEL: Record<EmailSkipReason, string> = {
  ...BLOCK_LABEL,
  sem_destino: "O contato não tem e-mail válido.",
  email_pessoal_b2b: "E-mail pessoal: no B2B só vai para o e-mail da empresa.",
  email_invalido: "A verificação reprovou este e-mail (risco de bounce).",
  sem_verificacao: "E-mail frio sem verificação: conecte o ZeroBounce em Configurações › Integrações ou desligue a exigência de verificação em Configurações.",
  teto_diario: "O teto diário de e-mails chegou ao limite. Os envios seguem amanhã.",
};

// Barrado pela pessoa (sai de toda cadência) x barrado pelo endereço ou pelo dia (só este envio).
// Empresa na lista de exclusão ou inativa na Receita também é da pessoa: a cadência inteira para.
export const PERSON_BLOCKS: EmailSkipReason[] = ["suprimido", "optout", "perdido", "bloqueado", "contato_empresa", "excluido", "empresa_inativa"];

export interface EmailSendResult {
  contact_id: string;
  success: boolean;
  skipped?: boolean;
  reason?: EmailSkipReason;
  email_id?: string | null;
  row_id?: string | null;
  email_to?: string | null;
  verified?: boolean;
  error?: string | null;
}

export interface EmailSendInput {
  text: string;
  subject: string;
  /** conversation_messages.source: 'abordagem' (Compor/inbox/fila) ou 'followup'. */
  source: "abordagem" | "followup";
  sourceId?: string | null;
  origin: string;
  userId: string;
  audience?: Audience | null;
  retryRowId?: string;
  /** Variante da abertura escolhida (A/B/C do generate-opener): vai em metadata.opener_variant. */
  openerVariant?: string | null;
}

const asAudience = (v: unknown): Audience | null => {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "b2b" || s === "b2c" ? s : null;
};

// Quem chama pode forçar; senão vale o público gravado (contacts.audience, depois o da busca em custom_fields)
// e, sem ele, contato ligado a empresa é B2B.
export function inferAudience(contact: EmailContact, explicit?: Audience | null): Audience | null {
  return asAudience(explicit) ?? asAudience(contact.audience) ?? asAudience(contact.custom_fields?.audience) ??
    (contact.company_id || contact.lead_company_id ? "b2b" : null);
}

// ZeroBounce só quando conectado; resultado fica em custom_fields.email_check para não pagar de novo.
async function verifyIfConnected(db: SupabaseClient, contact: EmailContact, email: string): Promise<{ verdict: EmailVerdict | null; verified: boolean }> {
  const cached = cachedVerdict(contact.custom_fields, email);
  if (cached) return { verdict: cached, verified: true };
  const { data: conn } = await db.from("provider_connections").select("enabled, status").eq("provider", "zerobounce").maybeSingle();
  if (!conn?.enabled || conn.status !== "connected") return { verdict: null, verified: false };
  const key = await getProviderKey(db, "zerobounce");
  if (!key) return { verdict: null, verified: false };
  const check = await verifyEmail(key, email);
  await recordUsage(db, { provider: "zerobounce", operation: "email_check", contact_id: contact.id, units: 1, hits: check.sendable ? 1 : 0, price_key: "zerobounce:check" });
  const cache: EmailCheckCache = { verdict: check.verdict, at: new Date().toISOString(), email };
  const { error } = await db.from("contacts")
    .update({ custom_fields: { ...(contact.custom_fields || {}), email_check: cache } })
    .eq("id", contact.id);
  if (error) console.error("[email] falha ao gravar a verificação:", error.message);
  return { verdict: check.verdict, verified: true };
}

// E-mail frio (o contato nunca respondeu) com a exigência ligada precisa de verificação.
export function mustVerify(sender: Pick<Sender, "requireVerification">, contact: Pick<EmailContact, "first_reply_at">): boolean {
  return sender.requireVerification !== false && !contact.first_reply_at;
}

// Veredito "valid" gravado antes para o mesmo endereço, mesmo com o cache de 90 dias vencido.
export function previouslyValid(cf: Record<string, unknown> | null | undefined, email: string): boolean {
  const c = cf?.email_check as EmailCheckCache | undefined;
  if (c?.verdict !== "valid") return false;
  return !c.email || c.email.toLowerCase() === email.toLowerCase();
}

// Message-ID do último e-mail que saiu para o contato (gravado em metadata.message_id_header).
async function lastSentMessageId(db: SupabaseClient, contactId: string): Promise<string | null> {
  const { data, error } = await db.from("conversation_messages").select("metadata")
    .eq("contact_id", contactId).eq("channel", "email").eq("direction", "outbound").eq("status", "sent")
    .order("created_at", { ascending: false }).limit(5);
  if (error) {
    console.warn("[email] falha ao buscar o e-mail anterior:", error.message);
    return null;
  }
  for (const r of data || []) {
    const id = (r.metadata as Record<string, unknown> | null)?.message_id_header;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

function skipped(contactId: string, reason: EmailSkipReason, to: string | null = null): EmailSendResult {
  return { contact_id: contactId, success: false, skipped: true, reason, email_to: to, error: EMAIL_SKIP_LABEL[reason] };
}

export async function sendEmailToContact(db: SupabaseClient, sender: Sender, contact: EmailContact, input: EmailSendInput): Promise<EmailSendResult> {
  const to = contactEmail(contact.custom_fields);
  const check = await checkRecipient(db, contact, "email", { email: to ?? "" });
  if (!check.ok) return skipped(contact.id, check.reason || "bloqueado", to);
  if (!to) return skipped(contact.id, "sem_destino");
  if (personalEmailBlocked(contact.custom_fields, inferAudience(contact, input.audience), contact.first_reply_at)) {
    return skipped(contact.id, "email_pessoal_b2b", to);
  }

  let verification: { verdict: EmailVerdict | null; verified: boolean };
  try {
    verification = await verifyIfConnected(db, contact, to);
  } catch (e) {
    // Verificador fora do ar não pode virar envio às cegas para lista fria: volta para a próxima rodada.
    return { contact_id: contact.id, success: false, email_to: to, error: `Verificação de e-mail falhou: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (verification.verified && verification.verdict !== "valid") return skipped(contact.id, "email_invalido", to);
  if (!verification.verified && mustVerify(sender, contact)) {
    // Já verificado como válido antes (cache vencido e ZeroBounce desconectado) ainda passa.
    if (previouslyValid(contact.custom_fields, to)) verification = { verdict: "valid", verified: true };
    else return skipped(contact.id, "sem_verificacao", to);
  }

  // Teto por caixa (remetente) e, dentro dele, o global do dia.
  const reservation = await reserveEmailSend(db, sender.fromEmail);
  if (!reservation.allowed) return skipped(contact.id, "teto_diario", to);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const unsub = contact.unsubscribe_token && supabaseUrl ? unsubscribeUrl(supabaseUrl, contact.unsubscribe_token) : null;
  const text = input.text.replace(/\{\{\s*link_saida\s*\}\}/gi, unsub || "");

  let ok = false;
  let emailId: string | null = null;
  let error: string | null = null;
  const messageIdHeader = newMessageId(sender.fromEmail);
  try {
    const previous = isReplySubject(input.subject) ? await lastSentMessageId(db, contact.id) : null;
    const payload = buildResendPayload({
      fromEmail: sender.fromEmail, fromName: sender.fromName, to, subject: input.subject, text, replyTo: sender.replyTo, unsubscribeUrl: unsub,
      extraHeaders: { "Message-ID": messageIdHeader, ...threadHeaders(input.subject, previous) },
    });
    const { status, body } = await fetchJson("resend", "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${sender.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    ok = status >= 200 && status < 300 && !!body?.id;
    emailId = body?.id ?? null;
    if (!ok) error = describeHttpError("Resend", status, body);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  if (ok) await logUsage(db, { provider: "resend", operation: "email_send", units: 1, hits: 1, est_usd: RESEND_USD_PER_EMAIL, contact_id: contact.id });
  // O provedor não aceitou: a vaga do teto do dia volta.
  if (!ok) await releaseEmailSend(db, sender.fromEmail);
  const openerVariant = normalizeOpenerVariant(input.openerVariant);

  const row = {
    contact_id: contact.id,
    direction: "outbound",
    channel: "email",
    content: text,
    source: input.source,
    source_id: input.sourceId ?? null,
    instance_id: null,
    message_id: emailId,
    status: ok ? "sent" : "failed",
    error_message: error,
    metadata: {
      email_to: to,
      subject: input.subject,
      from: sender.fromEmail,
      origin: input.origin,
      sent_by: input.userId,
      email_verified: verification.verified,
      ...(openerVariant ? { opener_variant: openerVariant } : {}),
      // Message-ID que mandamos ao Resend: o próximo "Re:" cita este valor em In-Reply-To/References.
      ...(ok ? { message_id_header: messageIdHeader } : {}),
      ...(verification.verified ? {} : { email_check: "nao_verificado" }),
      ...(input.retryRowId ? { retried_at: new Date().toISOString() } : {}),
    },
  };

  let rowId: string | null = null;
  if (input.retryRowId) {
    // Reenvio mantém a origem da linha (fluxo, disparo ou abordagem).
    const { source: _source, source_id: _sid, ...retryPatch } = row;
    const { error: upErr } = await db.from("conversation_messages").update(retryPatch).eq("id", input.retryRowId);
    if (upErr) console.error("[email] falha ao atualizar a linha do reenvio:", upErr.message);
    rowId = input.retryRowId;
    // O trigger só roda no INSERT: o reenvio que deu certo move o lead aqui (mesma regra do outreach-send).
    if (ok) {
      const now = new Date().toISOString();
      await db.from("contacts").update({ last_outbound_at: now }).eq("id", contact.id);
      await db.from("contacts").update({ status: "contatado" }).eq("id", contact.id).eq("status", "novo");
      await db.from("contacts").update({ first_outbound_at: now }).eq("id", contact.id).is("first_outbound_at", null);
    }
  } else {
    const { data, error: insErr } = await db.from("conversation_messages").insert(row).select("id").single();
    if (insErr) console.error("[email] falha ao gravar a mensagem:", insErr.message);
    rowId = data?.id ?? null;
  }

  return { contact_id: contact.id, success: ok, email_id: emailId, row_id: rowId, email_to: to, verified: verification.verified, error };
}

// Aviso interno para o time (alerta de resposta): mesmo Resend e remetente, sem rodapé de descadastro,
// sem conferência de contato e sem linha em conversation_messages (não é conversa com lead).
export async function sendInternalEmail(
  db: SupabaseClient,
  sender: Sender,
  input: { to: string; subject: string; text: string; operation?: string },
): Promise<{ ok: boolean; id: string | null; error: string | null }> {
  if (!isValidEmail(input.to)) return { ok: false, id: null, error: "Destinatário sem e-mail válido." };
  try {
    const payload = buildResendPayload({
      fromEmail: sender.fromEmail, fromName: sender.fromName, to: input.to.trim(), subject: input.subject, text: input.text,
      replyTo: sender.replyTo,
    });
    const { status, body } = await fetchJson("resend", "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${sender.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const ok = status >= 200 && status < 300 && !!body?.id;
    if (ok) await logUsage(db, { provider: "resend", operation: input.operation || "internal_email", units: 1, hits: 1, est_usd: RESEND_USD_PER_EMAIL });
    return { ok, id: body?.id ?? null, error: ok ? null : describeHttpError("Resend", status, body) };
  } catch (e) {
    return { ok: false, id: null, error: e instanceof Error ? e.message : String(e) };
  }
}
