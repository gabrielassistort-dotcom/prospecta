// Webhook da Nina (público, sem JWT): destino do Webhook de saída da Nina, que avisa quando o lead avança na conversa.
// A origem é provada pelo ?token= da URL, conferido contra app_secrets.nina_reply_webhook_token. O endereço completo
// aparece para o admin em Configurações › Nina Zernio, para colar na Nina. Formato do corpo: ver apply.ts.
import { json, serviceClient } from "../_shared/auth.ts";
import { NINA_REPLY_TOKEN_KEY, isValidWebhookToken } from "../_shared/webhook_token.ts";
import { applyNinaReplies } from "./apply.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
  const db = serviceClient();
  const token = new URL(req.url).searchParams.get("token");
  if (!(await isValidWebhookToken(db, token, NINA_REPLY_TOKEN_KEY))) return json({ ok: false, error: "Token inválido." }, 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Corpo não é JSON." }, 400);
  }
  try {
    const result = await applyNinaReplies(db, body);
    if (!result.received) return json({ ok: false, error: "Nenhum lead no corpo. Use o Webhook de saída da Nina ou envie id (prospecta-...), contact_id ou phone." }, 400);
    console.log(`[nina-reply-webhook] ${result.received} avisos, ${result.matched} contatos, ${result.sentToFlow} enviados ao Flow CRM`);
    return json({ ok: true, ...result });
  } catch (e) {
    console.error("[nina-reply-webhook]", e instanceof Error ? e.message : String(e));
    return json({ ok: false, error: "Falha ao gravar." }, 500);
  }
});
