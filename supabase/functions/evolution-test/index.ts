// Testa a Evolution API pelo servidor: a chave salva fica no cofre (app_secrets) e nunca vai ao navegador.
// Só admin. Aceita uma chave digitada (para testar antes de salvar) ou usa a salva.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { isPrivateHost } from "./host.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const db = serviceClient();
  const gate = await requireUser(req, db);
  if (!gate.ok) return json({ ok: false, message: gate.message }, gate.status);
  if (!gate.isAdmin) return json({ ok: false, message: "Só administradores testam a Evolution." }, 403);

  let body: { api_url?: string; api_key?: string } = {};
  try { body = await req.json(); } catch { /* corpo vazio: usa o que está salvo */ }

  const norm = (u: string) => u.trim().replace(/\/+$/, "").toLowerCase();
  const { data: savedUrlRow } = await db.from("app_settings").select("value").eq("key", "evolution_api_url").maybeSingle();
  const savedUrl = (savedUrlRow?.value || "").trim();
  const url = (body.api_url || "").trim() || savedUrl;
  if (!/^https?:\/\//i.test(url)) return json({ ok: false, message: "Informe a URL da Evolution (http ou https)." }, 400);
  if (isPrivateHost(url)) return json({ ok: false, message: "Endereço interno não é aceito. Use a URL pública da Evolution." }, 400);

  let key = (body.api_key || "").trim();
  if (!key) {
    // A chave salva só vai para a URL salva: não dá para mandá-la a um servidor qualquer.
    if (norm(url) !== norm(savedUrl)) {
      return json({ ok: false, message: "Para testar outra URL, digite a chave junto. A chave salva só é usada com a URL salva." }, 400);
    }
    const { data } = await db.from("app_secrets").select("value").eq("key", "evolution_api_key").maybeSingle();
    key = data?.value || "";
  }
  if (!key) return json({ ok: false, message: "Nenhuma chave da Evolution salva." }, 400);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/instance/fetchInstances`, { headers: { apikey: key }, signal: ctrl.signal });
    if (!res.ok) {
      // O corpo da resposta não volta para a tela (não vira canal de leitura de outro servidor).
      const msg = res.status === 401 || res.status === 403 ? "Chave recusada pela Evolution." : `Evolution respondeu HTTP ${res.status}.`;
      return json({ ok: false, message: msg });
    }
    const data = await res.json().catch(() => []);
    const count = Array.isArray(data) ? data.length : 0;
    return json({ ok: true, message: `Conexão OK · ${count} instância(s) encontrada(s).`, instances: count });
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return json({ ok: false, message: aborted ? "A Evolution não respondeu em 15 segundos." : "Não consegui falar com a Evolution nessa URL." });
  } finally {
    clearTimeout(timer);
  }
});
