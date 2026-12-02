// Segredos dos webhooks que entram por URL com ?token=: Evolution (flow-webhook) e Apollo (apollo-phone-webhook).
// Sem isso, qualquer POST forjado suprimia contatos, fazia a plataforma enviar mensagem ou gravava telefone falso.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const KEY = "evolution_webhook_token";
export const APOLLO_WEBHOOK_TOKEN_KEY = "apollo_webhook_token";
export const NINA_REPLY_TOKEN_KEY = "nina_reply_webhook_token";

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Lê o token do cofre; cria na primeira vez (duas criações simultâneas: vale a que gravou primeiro).
export async function getOrCreateWebhookToken(db: SupabaseClient, key: string = KEY): Promise<string> {
  const read = async () => (await db.from("app_secrets").select("value").eq("key", key).maybeSingle()).data?.value as string | undefined;
  const existing = await read();
  if (existing) return existing;
  await db.from("app_secrets").upsert({ key, value: randomToken() }, { onConflict: "key", ignoreDuplicates: true });
  const created = await read();
  if (!created) throw new Error("Não consegui criar o token do webhook.");
  return created;
}

export async function flowWebhookUrl(db: SupabaseClient, supabaseUrl: string): Promise<string> {
  return `${supabaseUrl}/functions/v1/flow-webhook?token=${await getOrCreateWebhookToken(db)}`;
}

// Comparação em tempo constante.
export function sameToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isValidWebhookToken(db: SupabaseClient, provided: string | null, key: string = KEY): Promise<boolean> {
  if (!provided) return false;
  const { data } = await db.from("app_secrets").select("value").eq("key", key).maybeSingle();
  return sameToken(String(data?.value || ""), provided);
}

// URL que vai no bulk_match do Apollo (webhook_url): o Apollo manda o celular para cá minutos depois.
export async function apolloPhoneWebhookUrl(db: SupabaseClient, supabaseUrl: string): Promise<string> {
  const token = await getOrCreateWebhookToken(db, APOLLO_WEBHOOK_TOKEN_KEY);
  return `${supabaseUrl}/functions/v1/apollo-phone-webhook?token=${token}`;
}

// Endereço que a Nina chama quando o lead responde (nina-reply-webhook), com o token na URL.
export async function ninaReplyWebhookUrl(db: SupabaseClient, supabaseUrl: string): Promise<string> {
  return `${supabaseUrl}/functions/v1/nina-reply-webhook?token=${await getOrCreateWebhookToken(db, NINA_REPLY_TOKEN_KEY)}`;
}
