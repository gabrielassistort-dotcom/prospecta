// Descadastro do e-mail (público, sem JWT). O link do rodapé e o List-Unsubscribe trazem ?t=<unsubscribe_token>.
// GET mostra a confirmação (antivírus de e-mail corporativo abre links sozinho; GET não pode descadastrar).
// POST descadastra: o botão da página e o one-click do RFC 8058 (corpo "List-Unsubscribe=One-Click").
// O descadastro é suppress_contact(..., 'optout', 'email-unsubscribe'): sai de e-mail, WhatsApp, cadência e tarefa.
import { corsHeaders, serviceClient } from "../_shared/auth.ts";
import { suppressContact } from "../_shared/compliance.ts";
import { unsubscribePage, type UnsubscribeState } from "./page.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function html(state: UnsubscribeState, status = 200, token = ""): Response {
  return new Response(unsubscribePage(state, token), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

const CORS = corsHeaders;

function jsonState(state: UnsubscribeState, status = 200): Response {
  return new Response(JSON.stringify({ state }), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function readAppUrl(): Promise<string | null> {
  try {
    const { data } = await serviceClient().from("app_settings").select("value").eq("key", "app_url").maybeSingle();
    const v = (data?.value || "").trim().replace(/\/+$/, "");
    return /^https:\/\//.test(v) ? v : null;
  } catch {
    return null;
  }
}

async function readPost(req: Request): Promise<{ token: string; oneClick: boolean }> {
  const url = new URL(req.url);
  let token = url.searchParams.get("t") || "";
  let oneClick = false;
  const raw = await req.text().catch(() => "");
  if (raw) {
    const form = new URLSearchParams(raw);
    oneClick = form.get("List-Unsubscribe") === "One-Click";
    token = token || form.get("t") || "";
  }
  return { token: token.trim(), oneClick };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  if (req.method === "GET") {
    const token = (url.searchParams.get("t") || "").trim();
    if (!UUID_RE.test(token)) return html("invalid", 400);
    // O domínio padrão das functions serve HTML como texto puro: abre a página do próprio app, quando conhecida.
    const appUrl = await readAppUrl();
    if (appUrl) return Response.redirect(`${appUrl}/descadastro?t=${token}`, 302);
    return html("confirm", 200, token);
  }
  if (req.method !== "POST") return new Response("Use GET ou POST.", { status: 405 });

  const { token, oneClick } = await readPost(req);
  // A página do app (/descadastro) pede resposta em JSON.
  const asJson = url.searchParams.get("format") === "json";
  if (!UUID_RE.test(token)) return asJson ? jsonState("invalid", 400) : oneClick ? new Response("invalid", { status: 400 }) : html("invalid", 400);

  try {
    const db = serviceClient();
    const { data: contact, error } = await db.from("contacts").select("id").eq("unsubscribe_token", token).maybeSingle();
    if (error) throw new Error(error.message);
    if (!contact) return asJson ? jsonState("invalid", 404) : oneClick ? new Response("invalid", { status: 404 }) : html("invalid", 404);
    await suppressContact(db, contact.id, "optout", "email-unsubscribe", oneClick ? "one-click" : "página de descadastro");
    return asJson ? jsonState("done") : oneClick ? new Response("ok", { status: 200 }) : html("done");
  } catch (e) {
    console.error("[unsubscribe] erro:", e);
    return asJson ? jsonState("error", 500) : oneClick ? new Response("error", { status: 500 }) : html("error", 500);
  }
});
