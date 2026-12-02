// WhatsApp oficial (Cloud API da Meta). Por enquanto só a conexão: conferir token, número e conta (WABA).
// O envio de campanhas por aqui é a próxima etapa; até lá as campanhas seguem pela Evolution.
export const GRAPH_VERSION = "v21.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export interface MetaConfig { phoneNumberId: string; wabaId: string; token: string }

export interface MetaAccount {
  display_phone_number: string | null;
  verified_name: string | null;
  quality_rating: string | null;
  tested_at: string;
}

export type MetaTestResult = { ok: true; message: string; account: MetaAccount } | { ok: false; message: string };

const ID_RE = /^\d{6,25}$/;

export function validateMetaConfig(c: Partial<MetaConfig>): string | null {
  if (!c.phoneNumberId || !ID_RE.test(c.phoneNumberId)) return "O Phone Number ID tem só números (copie em WhatsApp › Configuração da API, no painel da Meta).";
  if (!c.wabaId || !ID_RE.test(c.wabaId)) return "O ID da conta do WhatsApp Business (WABA) tem só números.";
  if (!c.token || c.token.length < 20) return "O token de acesso parece incompleto.";
  return null;
}

// Erro da Graph API → frase em português. Códigos: https://developers.facebook.com/docs/graph-api/guides/error-handling
export function metaErrorMessage(status: number, body: unknown): string {
  const err = (body as { error?: { code?: number; error_subcode?: number; message?: string } } | null)?.error;
  const code = err?.code;
  if (code === 190) return "Token inválido ou expirado. Gere um token permanente de usuário do sistema no Gerenciador de Negócios.";
  if (code === 10 || code === 200 || status === 403) return "O token não tem permissão para este número. Dê ao usuário do sistema as permissões whatsapp_business_management e whatsapp_business_messaging.";
  if (code === 100 || status === 404) return "A Meta não encontrou esse ID. Confira o Phone Number ID e o ID da conta (WABA).";
  if (code === 4 || code === 80007) return "Limite de chamadas da Meta atingido. Tente de novo em alguns minutos.";
  return `A Meta recusou (HTTP ${status}${err?.message ? `: ${err.message.slice(0, 120)}` : ""}).`;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

async function graphGet(fetchFn: FetchFn, path: string, token: string): Promise<{ ok: boolean; status: number; body: unknown }> {
  try {
    const resp = await fetchFn(`${GRAPH}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await resp.json().catch(() => null);
    return { ok: resp.ok, status: resp.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

// Confere o número e se ele pertence à conta informada. Não envia mensagem nenhuma.
export async function testMetaConnection(c: MetaConfig, fetchFn: FetchFn = fetch): Promise<MetaTestResult> {
  const invalid = validateMetaConfig(c);
  if (invalid) return { ok: false, message: invalid };

  const phone = await graphGet(fetchFn, `${c.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`, c.token);
  if (phone.status === 0) return { ok: false, message: "Não deu para falar com a Meta. Tente de novo." };
  if (!phone.ok) return { ok: false, message: metaErrorMessage(phone.status, phone.body) };

  const list = await graphGet(fetchFn, `${c.wabaId}/phone_numbers?fields=id&limit=100`, c.token);
  if (list.status === 0) return { ok: false, message: "Não deu para falar com a Meta. Tente de novo." };
  if (!list.ok) return { ok: false, message: metaErrorMessage(list.status, list.body) };
  const ids = ((list.body as { data?: { id?: string }[] } | null)?.data ?? []).map((p) => String(p.id));
  if (!ids.includes(c.phoneNumberId)) return { ok: false, message: "Esse número não pertence à conta (WABA) informada." };

  const p = phone.body as { display_phone_number?: string; verified_name?: string; quality_rating?: string } | null;
  const account: MetaAccount = {
    display_phone_number: p?.display_phone_number ?? null,
    verified_name: p?.verified_name ?? null,
    quality_rating: p?.quality_rating ?? null,
    tested_at: new Date().toISOString(),
  };
  return { ok: true, message: `Conectado: ${account.display_phone_number ?? "número"}${account.verified_name ? ` (${account.verified_name})` : ""}.`, account };
}

// ---- Etapa 2: modelos de mensagem da conta (WABA) ----

export interface MetaTemplateRow {
  meta_id: string;
  name: string;
  language: string;
  category: string | null;
  status: string;
  rejected_reason: string | null;
  components: unknown[];
  body_text: string | null;
  variable_count: number;
}

interface RawTemplate {
  id?: unknown; name?: unknown; language?: unknown; category?: unknown; status?: unknown;
  rejected_reason?: unknown; components?: unknown;
}

// Maior {{n}} do corpo: quantas variáveis a campanha precisa preencher (nome, empresa...).
export function countVariables(text: string | null): number {
  if (!text) return 0;
  let max = 0;
  for (const m of text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

export function toTemplateRow(t: RawTemplate): MetaTemplateRow | null {
  // Id da Meta é numérico; qualquer outra coisa é descartada (ele entra num filtro do banco na sincronização).
  if (typeof t.id !== "string" || !/^\d+$/.test(t.id) || typeof t.name !== "string" || typeof t.language !== "string") return null;
  const components = Array.isArray(t.components) ? t.components : [];
  const body = components.find((c) => (c as { type?: string })?.type === "BODY") as { text?: unknown } | undefined;
  const bodyText = typeof body?.text === "string" ? body.text : null;
  const rejected = typeof t.rejected_reason === "string" && t.rejected_reason !== "NONE" ? t.rejected_reason : null;
  return {
    meta_id: t.id,
    name: t.name,
    language: t.language,
    category: typeof t.category === "string" ? t.category : null,
    status: typeof t.status === "string" ? t.status : "UNKNOWN",
    rejected_reason: rejected,
    components,
    body_text: bodyText,
    variable_count: countVariables(bodyText),
  };
}

const MAX_PAGES = 20;

// Todos os modelos da conta, seguindo a paginação da Graph (100 por página, até 2.000).
export async function fetchTemplates(c: Pick<MetaConfig, "wabaId" | "token">, fetchFn: FetchFn = fetch): Promise<{ ok: true; rows: MetaTemplateRow[] } | { ok: false; message: string }> {
  if (!c.wabaId || !ID_RE.test(c.wabaId)) return { ok: false, message: "Salve o ID da conta (WABA) antes de sincronizar." };
  const rows: MetaTemplateRow[] = [];
  let url: string | null = `${GRAPH}/${c.wabaId}/message_templates?fields=id,name,language,category,status,rejected_reason,components&limit=100`;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    let resp: Response;
    try { resp = await fetchFn(url, { headers: { Authorization: `Bearer ${c.token}` } }); } catch { return { ok: false, message: "Não deu para falar com a Meta. Tente de novo." }; }
    const body = await resp.json().catch(() => null) as { data?: RawTemplate[]; paging?: { next?: string } } | null;
    if (!resp.ok) return { ok: false, message: metaErrorMessage(resp.status, body) };
    for (const t of body?.data ?? []) {
      const row = toTemplateRow(t);
      if (row) rows.push(row);
    }
    // Só segue o "next" se ele apontar para a própria Graph API (nunca para outro host com o token).
    const next = body?.paging?.next;
    url = typeof next === "string" && next.startsWith("https://graph.facebook.com/") ? next : null;
  }
  return { ok: true, rows };
}

// ---- Etapa 3: envio pelo número oficial ----

// Variáveis que a campanha pode pôr em cada {{n}} do modelo (as mesmas do texto da Evolution).
export const META_PARAM_KEYS = ["nome", "empresa", "cidade", "cargo", "gatilho", "resumo_empresa"] as const;
export type MetaParamKey = (typeof META_PARAM_KEYS)[number];

export interface MetaTemplateSend { name: string; language: string; params: string[] }

// Valores das variáveis na ordem do modelo ({{1}}, {{2}}...). A Meta recusa parâmetro vazio:
// devolve o nome da primeira variável que faltou para o chamador pular a pessoa com o motivo.
export function templateParams(keys: readonly string[], vars: Record<string, string>): { ok: true; params: string[] } | { ok: false; missing: string } {
  const params: string[] = [];
  for (const key of keys) {
    // A Meta não aceita quebra de linha, tab nem 4+ espaços seguidos dentro de parâmetro.
    const v = (vars[key] ?? "").replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim();
    if (!v) return { ok: false, missing: key };
    params.push(v);
  }
  return { ok: true, params };
}

export function templatePayload(to: string, t: MetaTemplateSend): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: t.name,
      language: { code: t.language },
      ...(t.params.length ? { components: [{ type: "body", parameters: t.params.map((text) => ({ type: "text", text })) }] } : {}),
    },
  };
}

export function textPayload(to: string, body: string): Record<string, unknown> {
  return { messaging_product: "whatsapp", to, type: "text", text: { body, preview_url: false } };
}

// Erros de envio da Cloud API que viram motivo em português. Códigos: developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
export function metaSendErrorMessage(status: number, body: unknown): string {
  const code = (body as { error?: { code?: number } } | null)?.error?.code;
  if (code === 131047) return "Fora da janela de 24 h: fora dela o número oficial só envia modelo aprovado.";
  if (code === 131026) return "A Meta não conseguiu entregar: o número pode não ter WhatsApp.";
  if (code === 131048 || code === 131056) return "A Meta limitou o envio deste número (muitas mensagens ou bloqueios). Espere e reduza o ritmo.";
  if (code === 131049) return "A Meta segurou a mensagem para proteger a experiência do destinatário (muitos envios de marketing para ele).";
  if (code === 130472) return "O destinatário está num teste da Meta e não recebe marketing agora.";
  if (code === 132000) return "O número de variáveis não bate com o modelo.";
  if (code === 132001) return "O modelo não existe ou não está aprovado neste idioma. Sincronize os modelos.";
  if (code === 132015 || code === 132016) return "O modelo está pausado ou desativado pela Meta por baixa qualidade.";
  if (code === 131031) return "A conta do WhatsApp Business está bloqueada pela Meta.";
  return metaErrorMessage(status, body);
}

export type MetaSendResult = { ok: true; messageId: string | null } | { ok: false; message: string; code: number | null };

export async function sendMetaMessage(
  c: { phoneNumberId: string; token: string },
  payload: Record<string, unknown>,
  fetchFn: FetchFn = fetch,
): Promise<MetaSendResult> {
  let resp: Response;
  try {
    resp = await fetchFn(`${GRAPH}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, message: "Não deu para falar com a Meta. Tente de novo.", code: null };
  }
  const body = await resp.json().catch(() => null) as { messages?: { id?: string }[]; error?: { code?: number } } | null;
  if (!resp.ok) return { ok: false, message: metaSendErrorMessage(resp.status, body), code: body?.error?.code ?? null };
  return { ok: true, messageId: body?.messages?.[0]?.id ?? null };
}

// Texto que fica na conversa: o corpo do modelo com as variáveis no lugar de {{n}}.
export function renderTemplateBody(body: string | null, params: readonly string[]): string {
  if (!body) return "";
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => params[Number(n) - 1] ?? m);
}
