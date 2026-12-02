import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

// Origem do app para o CORS. Depois de publicar, grave APP_ORIGIN nos segredos das functions
// (ex.: https://prospecta.suaempresa.com.br). Sem a variável, aceita qualquer origem: é o que o preview
// do Lovable e o localhost precisam. Só o navegador obedece ao CORS; a porta de verdade é requireUser.
const ALLOWED_ORIGIN = (Deno.env.get("APP_ORIGIN") || "").trim() || "*";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  ...(ALLOWED_ORIGIN !== "*" ? { Vary: "Origin" } : {}),
};

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

export type AuthResult =
  | { ok: true; userId: string; isAdmin: boolean }
  | { ok: false; status: number; message: string };

// Confere o JWT do usuário (não só a anon key) e o papel em user_roles.
export async function requireUser(req: Request, admin: SupabaseClient): Promise<AuthResult> {
  const header = req.headers.get("Authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, status: 401, message: "Faça login para continuar." };

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return { ok: false, status: 401, message: "Sessão inválida. Entre de novo." };

  // Sem papel = sem acesso (convite não aceito ou acesso removido em Usuários). É a mesma regra do is_member() da RLS.
  const { data: roles, error: rolesError } = await admin.from("user_roles").select("role").eq("user_id", data.user.id);
  if (rolesError) return { ok: false, status: 500, message: "Não deu para conferir seu acesso. Tente de novo." };
  if (!roles?.length) return { ok: false, status: 403, message: "Seu acesso depende de convite do administrador." };
  return { ok: true, userId: data.user.id, isAdmin: roles.some((r) => r.role === "admin") };
}

// Para funções que gastam crédito: aceita usuário logado ou a própria plataforma
// (encadeamento entre funções com a service role, ou o pg_cron com a cron_function_key do Vault).
// A anon key sozinha não passa.
export async function requireUserOrService(req: Request, admin: SupabaseClient): Promise<AuthResult> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (token && serviceKey && token === serviceKey) return { ok: true, userId: "service", isAdmin: true };
  if (await isCronKey(token, admin)) return { ok: true, userId: "service", isAdmin: true };
  return await requireUser(req, admin);
}

// No Lovable Cloud a service role não sai do servidor, então o cron não a tem. Ele assina com uma chave
// gerada no próprio banco (Vault, cron_function_key), conferida pela RPC cron_key_valid (só service_role).
// JWT de usuário tem três partes; a chave do cron é hex, então o JWT nem chega a consultar o banco.
export async function isCronKey(token: string, admin: SupabaseClient): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  const { data, error } = await admin.rpc("cron_key_valid", { p_token: token });
  return !error && data === true;
}
