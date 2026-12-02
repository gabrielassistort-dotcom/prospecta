// Webhook do Apollo (público, sem JWT): recebe o celular pedido no bulk_match da busca (reveal_phone_number).
// A origem é provada pelo ?token= da URL, conferido contra app_secrets.apollo_webhook_token, o mesmo valor que
// a busca colocou no webhook_url. Docs: docs.apollo.io/docs/retrieve-mobile-phone-numbers-for-contacts
import { json, serviceClient } from "../_shared/auth.ts";
import { APOLLO_WEBHOOK_TOKEN_KEY, isValidWebhookToken } from "../_shared/webhook_token.ts";
import { applyApolloPhones } from "./apply.ts";
import { autoWarm } from "../_shared/nina_auto.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
  const db = serviceClient();
  const token = new URL(req.url).searchParams.get("token");
  if (!(await isValidWebhookToken(db, token, APOLLO_WEBHOOK_TOKEN_KEY))) return json({ ok: false, error: "Token inválido." }, 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Corpo não é JSON." }, 400);
  }
  try {
    const { listIds, ...result } = await applyApolloPhones(db, body);
    // Celular novo em lista marcada para aquecer com a Nina: o primeiro contato sai agora.
    if (listIds.length) await autoWarm(db, { listIds });
    console.log(`[apollo-phone-webhook] ${result.received} recebidos, ${result.found} com número, ${result.notFound} sem contato`);
    return json({ ok: true, ...result });
  } catch (e) {
    console.error("[apollo-phone-webhook]", e instanceof Error ? e.message : String(e));
    // 500 faz o Apollo tentar de novo; a gravação é idempotente.
    return json({ ok: false, error: "Falha ao gravar." }, 500);
  }
});
