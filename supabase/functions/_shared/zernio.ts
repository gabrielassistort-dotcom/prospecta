// WhatsApp oficial pela Zernio (parceira homologada da Meta). A API da Zernio fala com a Cloud API da Meta por nós:
// o número entra pelo cadastro incorporado (Embedded Signup) da Meta aberto pela Zernio, e o envio sai pela caixa de
// entrada da Zernio (inbox). Referência: https://docs.zernio.com e https://zernio.com/openapi.json.
//
// Vocabulário da Zernio: "profile" é a pasta que agrupa contas (um número de WhatsApp por perfil); "account" é a conta
// conectada (o número), referenciada por accountId (_id, 24 hex). Aqui o accountId fica em
// whatsapp_instances.instance_id_external e o profile em metadata.zernio_profile_id.
export const ZERNIO_API = "https://zernio.com/api/v1";
export const ZERNIO_TIMEOUT_MS = 20_000;
export const ZERNIO_KEYS_URL = "https://zernio.com/dashboard/api-keys";
export const ZERNIO_BRAND_NAME = "Prospecta AI";

// Chave da conta: sk_ + 64 hex, mostrada uma vez no painel. Aceita variações de tamanho para não travar uma chave
// nova da Zernio; o que vale mesmo é GET /v1/auth/verify.
export const ZERNIO_KEY_RE = /^sk_[A-Za-z0-9_-]{20,}$/;
export const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface ZernioResponse<T = unknown> { ok: boolean; status: number; body: T | null }

export interface ZernioErrorBody {
  error?: string; type?: string; code?: string; param?: string; details?: unknown; platform?: string;
  platformError?: unknown; docUrl?: string; message?: string;
}

export async function zernioFetch<T = unknown>(
  apiKey: string,
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  fetchFn: FetchFn = fetch,
): Promise<ZernioResponse<T>> {
  const { timeoutMs, ...rest } = init;
  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, Accept: "application/json", ...(rest.headers as Record<string, string> | undefined) };
  if (rest.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  let resp: Response;
  try {
    resp = await fetchFn(`${ZERNIO_API}${path}`, { ...rest, headers, signal: rest.signal ?? AbortSignal.timeout(timeoutMs ?? ZERNIO_TIMEOUT_MS) });
  } catch {
    return { ok: false, status: 0, body: null };
  }
  const text = await resp.text();
  let body: T | null = null;
  try { body = text ? JSON.parse(text) as T : null; } catch { body = null; }
  return { ok: resp.ok, status: resp.status, body };
}

const errOf = (body: unknown): ZernioErrorBody => (body && typeof body === "object" ? body as ZernioErrorBody : {});

// Erro da Zernio → frase em português com o próximo passo. Os códigos vêm de docs.zernio.com/guides/error-handling.
export function zernioErrorMessage(status: number, body: unknown): string {
  const e = errOf(body);
  const code = String(e.code ?? "").toLowerCase();
  if (status === 0) return "Não deu para falar com a Zernio. Confira a internet e tente de novo.";
  if (status === 401 || code === "missing_credentials" || code === "invalid_credentials") {
    return `A Zernio não aceitou a chave. Confira a chave (sk_...) em ${ZERNIO_KEYS_URL} e salve de novo.`;
  }
  if (status === 402 || code === "payment_required" || code === "workspace_billing_required") {
    return "A conta Zernio está sem cartão ou saldo. Regularize o pagamento no painel da Zernio e tente de novo.";
  }
  if (code === "one_whatsapp_per_profile") return "Esse perfil da Zernio já tem um número de WhatsApp. Cada perfil aceita um número: escolha outro perfil ou crie um novo.";
  if (code === "whatsapp_number_already_connected") return "Esse número já está conectado em outro perfil da Zernio. Desconecte lá antes de conectar aqui.";
  if (code === "whatsapp_number_pinned_to_profile") return "Esse número foi comprado na Zernio para outro perfil e só conecta por ele.";
  if (code === "template_required") return "Fora da janela de 24 h: pelo número oficial só sai modelo aprovado pela Meta.";
  if (code === "account_not_found" || status === 404) return "A Zernio não encontrou esse número. Atualize o status ou conecte o número de novo.";
  if (status === 403) return "A chave da Zernio não tem permissão para isso. Confira o plano e os add-ons (Inbox) no painel da Zernio.";
  if (status === 429 || code === "rate_limited") return "Limite de chamadas da Zernio atingido. Espere um minuto e tente de novo.";
  if (status === 503 || code === "temporarily_unavailable") return "A Zernio está indisponível agora. Tente de novo em instantes.";
  if (status === 502 || e.type === "platform_error") {
    const meta = (e.platformError as { message?: string } | undefined)?.message;
    return `A Meta recusou pela Zernio${meta ? `: ${String(meta).slice(0, 160)}` : ""}.`;
  }
  const detail = e.error || e.message;
  return `A Zernio recusou (HTTP ${status}${detail ? `: ${String(detail).slice(0, 160)}` : ""}).`;
}

// ---- Conta e perfis ----

export interface ZernioVerify { valid?: boolean; userId?: string; name?: string | null; email?: string | null; authType?: string }

export async function verifyKey(apiKey: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; info: ZernioVerify } | { ok: false; message: string }> {
  if (!ZERNIO_KEY_RE.test(apiKey)) return { ok: false, message: "A chave da Zernio começa com sk_ e é gerada em Dashboard › API keys. Copie a chave inteira." };
  const r = await zernioFetch<ZernioVerify>(apiKey, "/auth/verify", {}, fetchFn);
  if (!r.ok || !r.body?.valid) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  return { ok: true, info: r.body };
}

export interface ZernioProfile {
  _id: string; name: string; description?: string | null; isDefault?: boolean; accountCount?: number; externalId?: string | null; createdAt?: string;
}

export async function listProfiles(apiKey: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; profiles: ZernioProfile[] } | { ok: false; message: string }> {
  const r = await zernioFetch<{ profiles?: ZernioProfile[] }>(apiKey, "/profiles?limit=200", {}, fetchFn);
  if (!r.ok) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  return { ok: true, profiles: (r.body?.profiles ?? []).filter((p) => p && typeof p._id === "string") };
}

export async function createProfile(apiKey: string, name: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; profile: ZernioProfile } | { ok: false; message: string }> {
  const r = await zernioFetch<{ profile?: ZernioProfile }>(apiKey, "/profiles", { method: "POST", body: JSON.stringify({ name }) }, fetchFn);
  if (!r.ok || !r.body?.profile?._id) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  return { ok: true, profile: r.body.profile };
}

// Conta conectada (o número). metadata traz os campos do WhatsApp (qualityRating, verifiedName, phoneNumberId...).
export interface ZernioAccount {
  _id: string;
  platform: string;
  profileId?: string | { _id?: string; name?: string } | null;
  username?: string;
  displayName?: string;
  isActive?: boolean;
  enabled?: boolean;
  needsReconnection?: boolean;
  platformUserId?: string;
  metadata?: Record<string, unknown> | null;
}

export const accountProfileId = (a: ZernioAccount): string | null => {
  const p = a.profileId;
  if (typeof p === "string") return p;
  if (p && typeof p === "object" && typeof p._id === "string") return p._id;
  return null;
};

export async function listWhatsAppAccounts(apiKey: string, profileId?: string | null, fetchFn: FetchFn = fetch): Promise<{ ok: true; accounts: ZernioAccount[] } | { ok: false; message: string }> {
  const q = new URLSearchParams({ platform: "whatsapp", excludeHidden: "true" });
  if (profileId) q.set("profileId", profileId);
  const r = await zernioFetch<{ accounts?: ZernioAccount[] }>(apiKey, `/accounts?${q}`, {}, fetchFn);
  if (!r.ok) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  const accounts = (r.body?.accounts ?? []).filter((a) => a && typeof a._id === "string" && a.platform === "whatsapp" && a.enabled !== false);
  return { ok: true, accounts };
}

export async function getAccount(apiKey: string, accountId: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; account: ZernioAccount } | { ok: false; message: string; status: number }> {
  const r = await zernioFetch<ZernioAccount & { account?: ZernioAccount }>(apiKey, `/accounts/${encodeURIComponent(accountId)}`, {}, fetchFn);
  const account = r.body?.account ?? r.body;
  if (!r.ok || !account || typeof account._id !== "string") return { ok: false, message: zernioErrorMessage(r.status, r.body), status: r.status };
  return { ok: true, account };
}

// ---- Status do número ----

export interface ZernioHealth {
  accountId?: string;
  status?: "healthy" | "warning" | "error" | string;
  needsReconnection?: boolean;
  disconnectReason?: string | null;
  disconnectionType?: string | null;
  issues?: unknown[];
  platformConnection?: {
    status?: "connected" | "disconnected" | "unknown" | string;
    checkedAt?: string;
    phoneStatus?: string | null;
    metaError?: { code?: number; subcode?: number; message?: string } | null;
    canSendMessage?: string | null;
    messagingBlockers?: unknown[] | null;
  } | null;
  messagingRestriction?: { code?: number; message?: string; pausedUntil?: string | null } | null;
}

export async function accountHealth(apiKey: string, accountId: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; health: ZernioHealth } | { ok: false; message: string; status: number }> {
  const r = await zernioFetch<ZernioHealth>(apiKey, `/accounts/${encodeURIComponent(accountId)}/health`, {}, fetchFn);
  if (!r.ok || !r.body) return { ok: false, message: zernioErrorMessage(r.status, r.body), status: r.status };
  return { ok: true, health: r.body };
}

export interface ZernioNumberInfo {
  phone?: {
    display_phone_number?: string; verified_name?: string; name_status?: string; quality_rating?: string;
    messaging_limit_tier?: string; status?: string; platform_type?: string; is_official_business_account?: boolean;
  } | null;
  waba?: { name?: string; business_verification_status?: string; timezone_id?: string } | null;
}

export async function numberInfo(apiKey: string, accountId: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; info: ZernioNumberInfo } | { ok: false; message: string; status: number; body: unknown }> {
  const r = await zernioFetch<ZernioNumberInfo>(apiKey, `/whatsapp/number-info?accountId=${encodeURIComponent(accountId)}`, {}, fetchFn);
  if (!r.ok || !r.body) return { ok: false, message: zernioErrorMessage(r.status, r.body), status: r.status, body: r.body };
  return { ok: true, info: r.body };
}

export type InstanceStatus = "connected" | "connecting" | "disconnected";

// Status da instância a partir da saúde da conta. A conexão com a Meta (platformConnection) é o que decide; sem ela,
// vale o resumo da Zernio (error ou pedido de reconexão = desconectado).
export function instanceStatusFromHealth(h: ZernioHealth | null | undefined): InstanceStatus {
  if (!h) return "disconnected";
  const pc = h.platformConnection?.status;
  if (pc === "connected") return "connected";
  if (pc === "disconnected") return "disconnected";
  if (h.needsReconnection || h.status === "error") return "disconnected";
  return "connected";
}

// Erro 100/33 da Meta no number-info: o canal morreu até reconectar (docs: platforms/whatsapp/phone-numbers).
export function numberInfoSaysDead(status: number, body: unknown): boolean {
  if (status !== 400) return false;
  const pe = (errOf(body).platformError ?? (body as { error?: unknown })?.error) as { code?: number; error_subcode?: number; subcode?: number } | string | undefined;
  if (!pe || typeof pe !== "object") return false;
  return pe.code === 100 && (pe.error_subcode === 33 || pe.subcode === 33);
}

// ---- Cadastro incorporado da Meta (Embedded Signup) via Zernio ----

export interface ConnectOptions {
  profileId: string;
  redirectUrl: string;
  /** Reconectar o mesmo número (accountId da Zernio) em vez de criar outro. */
  reconnectAccountId?: string | null;
  brandName?: string;
}

// Monta a URL de conexão. signup=hosted: página da Zernio que abre o popup da Meta (cadastro incorporado) já com
// a marca e o idioma; onboarding=api: Cloud API pura (sem coexistência com o app WhatsApp Business).
export function connectQuery(o: ConnectOptions): string {
  const q = new URLSearchParams({
    profileId: o.profileId,
    redirect_url: o.redirectUrl,
    onboarding: "api",
    signup: "hosted",
    language: "pt-BR",
    brandName: (o.brandName || ZERNIO_BRAND_NAME).slice(0, 60),
  });
  if (o.reconnectAccountId) q.set("reconnectAccountId", o.reconnectAccountId);
  return q.toString();
}

export async function connectUrl(apiKey: string, o: ConnectOptions, fetchFn: FetchFn = fetch): Promise<{ ok: true; authUrl: string } | { ok: false; message: string }> {
  const r = await zernioFetch<{ authUrl?: string }>(apiKey, `/connect/whatsapp?${connectQuery(o)}`, {}, fetchFn);
  const authUrl = r.body?.authUrl;
  if (!r.ok || typeof authUrl !== "string" || !/^https:\/\//.test(authUrl)) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  return { ok: true, authUrl };
}

// A volta do cadastro cai no app com ?connected=whatsapp&profileId&accountId&username, ou ?error=<code>&platform=whatsapp.
export type ConnectReturn =
  | { ok: true; accountId: string; profileId: string | null; username: string | null }
  | { ok: false; code: string; message: string };

export const CONNECT_ERRORS: Record<string, string> = {
  connection_cancelled: "O cadastro na Meta foi cancelado antes de terminar. Clique em Conectar para tentar de novo.",
  session_expired: "O cadastro demorou mais de 60 minutos e expirou. Clique em Conectar para começar de novo.",
  one_whatsapp_per_profile: "Esse perfil da Zernio já tem um número de WhatsApp. Cada perfil aceita um número: escolha outro perfil ou crie um novo.",
  whatsapp_number_already_connected: "Esse número já está conectado em outro perfil da Zernio. Desconecte lá antes de conectar aqui.",
  whatsapp_number_pinned_to_profile: "Esse número foi comprado na Zernio para outro perfil e só conecta por ele.",
  payment_required: "A conta Zernio está sem cartão ou saldo. Regularize o pagamento no painel da Zernio e tente de novo.",
  number_mismatch: "O número escolhido na Meta não é o número que o app esperava reconectar.",
  whatsapp_error: "A Meta devolveu um erro no cadastro. Tente de novo; se continuar, confira a conta no Gerenciador de Negócios.",
};

export function parseConnectReturn(params: URLSearchParams): ConnectReturn | null {
  const error = params.get("error");
  if (error && params.get("platform") === "whatsapp") {
    const code = error.toLowerCase();
    const detail = params.get("error_message");
    return { ok: false, code, message: CONNECT_ERRORS[code] ?? `A conexão com a Meta falhou (${code})${detail ? `: ${detail.slice(0, 160)}` : "."}` };
  }
  if (params.get("connected") === "whatsapp") {
    const accountId = params.get("accountId") || "";
    if (!OBJECT_ID_RE.test(accountId)) return { ok: false, code: "missing_account", message: "A Zernio voltou sem o id do número. Clique em Atualizar status; se o número não aparecer, conecte de novo." };
    return { ok: true, accountId, profileId: params.get("profileId"), username: params.get("username") };
  }
  return null;
}

// A volta do cadastro só pode cair no próprio app: https (ou http em localhost) e uma origem conhecida.
export function redirectAllowed(redirectUrl: string, allowedOrigins: readonly string[]): boolean {
  let u: URL;
  try { u = new URL(redirectUrl); } catch { return false; }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return false;
  return allowedOrigins.some((o) => { try { return new URL(o).origin === u.origin; } catch { return false; } });
}

// ---- Desconectar ----

export async function disconnectAccount(apiKey: string, accountId: string, fetchFn: FetchFn = fetch): Promise<{ ok: true } | { ok: false; message: string; status: number }> {
  const r = await zernioFetch(apiKey, `/accounts/${encodeURIComponent(accountId)}`, { method: "DELETE" }, fetchFn);
  if (r.ok || r.status === 404) return { ok: true }; // já não existe lá: para nós é desconectado
  return { ok: false, message: zernioErrorMessage(r.status, r.body), status: r.status };
}

// ---- Modelos ----

export interface ZernioTemplate { id?: string; name?: string; status?: string; category?: string; language?: string; components?: unknown[] }

export async function listTemplates(apiKey: string, accountId: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; templates: ZernioTemplate[] } | { ok: false; message: string }> {
  const r = await zernioFetch<{ templates?: ZernioTemplate[] }>(apiKey, `/whatsapp/templates?accountId=${encodeURIComponent(accountId)}`, {}, fetchFn);
  if (!r.ok) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  return { ok: true, templates: r.body?.templates ?? [] };
}

// ---- Envio ----

export interface ZernioSendOk { messageId: string | null; conversationId: string | null }
export type ZernioSendResult = { ok: true; data: ZernioSendOk } | { ok: false; message: string; status: number; code: string | null };

type SendBody = { success?: boolean; data?: { messageId?: string; conversationId?: string } };

function sendResult(r: ZernioResponse<SendBody>): ZernioSendResult {
  if (!r.ok) return { ok: false, message: zernioErrorMessage(r.status, r.body), status: r.status, code: errOf(r.body).code ?? null };
  return { ok: true, data: { messageId: r.body?.data?.messageId ?? null, conversationId: r.body?.data?.conversationId ?? null } };
}

export interface TemplateSend { name: string; language: string; params: string[] }

// Modelo aprovado para um número (abre a conversa ou continua a que existe). participantId: dígitos com DDI.
export async function sendTemplate(apiKey: string, accountId: string, to: string, t: TemplateSend, idempotencyKey?: string, fetchFn: FetchFn = fetch): Promise<ZernioSendResult> {
  const body = { accountId, participantId: to, templateName: t.name, templateLanguage: t.language, templateParams: t.params };
  const headers: Record<string, string> = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {};
  return sendResult(await zernioFetch<SendBody>(apiKey, "/inbox/conversations", { method: "POST", headers, body: JSON.stringify(body) }, fetchFn));
}

export interface ZernioConversation { id: string; accountId?: string; participantId?: string; whatsappUsername?: string; status?: string; updatedAt?: string }

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

// Mesmo telefone: igual, ou número brasileiro com e sem o 9º dígito (55 + DDD + 8 ou 9 dígitos).
export function samePhone(a: string, b: string): boolean {
  const x = digits(a), y = digits(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (!x.startsWith("55") || !y.startsWith("55")) return false;
  return x.slice(2, 4) === y.slice(2, 4) && x.slice(-8) === y.slice(-8) && Math.abs(x.length - y.length) <= 1;
}

// Conversa aberta com esse telefone (a pessoa já escreveu ou já recebeu modelo). Texto livre só vai por ela.
export async function findConversation(apiKey: string, accountId: string, to: string, fetchFn: FetchFn = fetch): Promise<{ ok: true; conversation: ZernioConversation | null } | { ok: false; message: string }> {
  const q = new URLSearchParams({ query: to, accountId, platform: "whatsapp", limit: "20" });
  const r = await zernioFetch<{ data?: Array<{ conversation?: ZernioConversation } | ZernioConversation> }>(apiKey, `/inbox/conversations/search?${q}`, {}, fetchFn);
  if (!r.ok) return { ok: false, message: zernioErrorMessage(r.status, r.body) };
  for (const item of r.body?.data ?? []) {
    const c = (item as { conversation?: ZernioConversation }).conversation ?? (item as ZernioConversation);
    if (!c || typeof c.id !== "string") continue;
    if (c.accountId && c.accountId !== accountId) continue;
    if (samePhone(c.participantId ?? "", to) || samePhone(c.whatsappUsername ?? "", to)) return { ok: true, conversation: c };
  }
  return { ok: true, conversation: null };
}

export type MediaKind = "image" | "video" | "audio" | "file";

export interface FreeformSend { message?: string; attachmentUrl?: string; attachmentType?: MediaKind; attachmentName?: string }

// Texto ou mídia dentro da janela de 24 h, na conversa existente.
export async function sendInConversation(apiKey: string, accountId: string, conversationId: string, m: FreeformSend, idempotencyKey?: string, fetchFn: FetchFn = fetch): Promise<ZernioSendResult> {
  const body: Record<string, unknown> = { accountId, linkPreview: false };
  if (m.message) body.message = m.message;
  if (m.attachmentUrl) { body.attachmentUrl = m.attachmentUrl; body.attachmentType = m.attachmentType ?? "file"; if (m.attachmentName) body.attachmentName = m.attachmentName; }
  const headers: Record<string, string> = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {};
  return sendResult(await zernioFetch<SendBody>(apiKey, `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, { method: "POST", headers, body: JSON.stringify(body) }, fetchFn));
}

// message_type do app → tipo de anexo da Zernio.
export function mediaKind(messageType: string): MediaKind {
  if (messageType === "image" || messageType === "video" || messageType === "audio") return messageType;
  return "file";
}

// ---- Linha de whatsapp_instances a partir da conta ----

export interface InstanceRowInput {
  account: ZernioAccount;
  info?: ZernioNumberInfo | null;
  profileId: string | null;
  status: InstanceStatus;
  now: string;
}

export function instanceRowFromAccount({ account, info, profileId, status, now }: InstanceRowInput) {
  const md = (account.metadata ?? {}) as Record<string, unknown>;
  const phone = info?.phone ?? null;
  const displayPhone = phone?.display_phone_number || account.username || (md.displayPhoneNumber as string | undefined) || null;
  const verifiedName = phone?.verified_name || (md.verifiedName as string | undefined) || account.displayName || null;
  return {
    name: verifiedName ? `${verifiedName} (oficial)` : "WhatsApp oficial (Zernio)",
    instance_name: `zernio-${account._id}`,
    instance_id_external: account._id,
    phone_number: displayPhone ? String(displayPhone).replace(/[^\d+]/g, "") : null,
    provider_type: "zernio",
    status,
    is_active: true,
    qr_code: null,
    metadata: {
      zernio_profile_id: profileId ?? accountProfileId(account),
      verified_name: verifiedName,
      quality_rating: phone?.quality_rating ?? (md.qualityRating as string | undefined) ?? null,
      messaging_limit_tier: phone?.messaging_limit_tier ?? null,
      name_status: phone?.name_status ?? null,
      waba_name: info?.waba?.name ?? (md.wabaName as string | undefined) ?? null,
      phone_number_id: (md.phoneNumberId as string | undefined) ?? null,
      waba_id: (md.wabaId as string | undefined) ?? null,
      checked_at: now,
    },
    updated_at: now,
  };
}
