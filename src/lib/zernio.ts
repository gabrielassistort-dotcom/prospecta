import { supabase } from "@/integrations/supabase/client";

// WhatsApp oficial pela Zernio (parceira homologada da Meta): o que a tela de Instâncias precisa para falar com a
// function zernio-whatsapp e para ler a volta do cadastro incorporado da Meta. A chave da Zernio mora no cofre do
// servidor; aqui só passa o que o admin digitou agora.

export const ZERNIO_KEYS_URL = "https://zernio.com/dashboard/api-keys";
export const ZERNIO_PROFILES_URL = "https://zernio.com/dashboard/profiles";
export const ZERNIO_KEY_RE = /^sk_[A-Za-z0-9_-]{20,}$/;
export const PROFILE_ID_RE = /^[0-9a-f]{24}$/i;

export interface ZernioProfileView {
  id: string;
  name: string;
  is_default: boolean;
  account_count: number | null;
  /** Números de WhatsApp (ou ids de conta) que moram neste perfil. */
  whatsapp_numbers: string[];
}

export interface ZernioAccountView {
  account_id: string;
  profile_id: string | null;
  profile_name: string | null;
  username: string | null;
  display_name: string | null;
  needs_reconnection: boolean;
  /** Instância do Prospecta que já aponta para esta conta, se houver. */
  instance_id: string | null;
}

export interface ZernioOverview {
  ok: true;
  profiles: ZernioProfileView[];
  accounts: ZernioAccountView[];
  profile_id: string | null;
  /** Mais de um número na conta Zernio e nenhum perfil escolhido: a tela pede o Profile ID. */
  needs_profile: boolean;
  message?: string;
  account?: string | null;
}

export interface ZernioFail { ok: false; message: string; needs_profile?: boolean; key_missing?: boolean }

export type ZernioAction =
  | "save_key" | "remove_key" | "overview" | "set_profile" | "connect_url" | "register" | "status" | "disconnect" | "sync_templates";

// Chama a function e devolve o JSON mesmo quando o HTTP não é 2xx (o supabase-js esconde o corpo em error.context).
export async function zernioAction<T extends { ok: boolean } = { ok: boolean; message?: string }>(
  action: ZernioAction,
  payload: Record<string, unknown> = {},
): Promise<T | ZernioFail> {
  const { data, error } = await supabase.functions.invoke("zernio-whatsapp", { body: { action, ...payload } });
  if (!error) return (data ?? { ok: false, message: "A Zernio não respondeu. Tente de novo." }) as T | ZernioFail;
  const ctx = (error as { context?: Response }).context;
  const body = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) as ZernioFail | null : null;
  if (body && typeof body.message === "string") return { ...body, ok: false };
  return { ok: false, message: error.message || "A Zernio não respondeu. Tente de novo." };
}

// A volta do cadastro incorporado cai em /instances com ?connected=whatsapp&profileId&accountId&username, ou com
// ?error=<código>&platform=whatsapp (docs.zernio.com/platforms/whatsapp/connect).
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

export const CONNECT_PARAMS = ["connected", "profileId", "accountId", "username", "error", "platform", "error_message", "connect_token", "accountNotice", "is_user_fixable", "reason", "dashboard_url", "error_reason"];

export function parseConnectReturn(params: URLSearchParams): ConnectReturn | null {
  const error = params.get("error");
  if (error && params.get("platform") === "whatsapp") {
    const code = error.toLowerCase();
    const detail = params.get("error_message");
    return { ok: false, code, message: CONNECT_ERRORS[code] ?? `A conexão com a Meta falhou (${code})${detail ? `: ${detail.slice(0, 160)}` : "."}` };
  }
  if (params.get("connected") === "whatsapp") {
    const accountId = params.get("accountId") || "";
    if (!PROFILE_ID_RE.test(accountId)) return { ok: false, code: "missing_account", message: "A Zernio voltou sem o id do número. Clique em Atualizar status; se o número não aparecer, conecte de novo." };
    return { ok: true, accountId, profileId: params.get("profileId"), username: params.get("username") };
  }
  return null;
}

/** Endereço de volta do cadastro: a própria tela de Instâncias, no endereço em que o app está aberto. */
export const connectRedirectUrl = (): string => `${window.location.origin}/instances`;

const QUALITY: Record<string, string> = { GREEN: "alta", YELLOW: "média", RED: "baixa" };
export const qualityLabel = (q: unknown): string | null => (typeof q === "string" && q ? QUALITY[q] ?? q.toLowerCase() : null);
