// WhatsApp oficial (Cloud API da Meta): teste da conexão e sincronização dos modelos. Só administrador.
// Phone Number ID e WABA ficam em app_settings; o token permanente, no cofre (app_secrets.meta_access_token).
// O resultado do último teste vai para app_settings.meta_whatsapp_status, que o cartão de Integrações mostra.
// sync_templates copia os modelos da conta (WABA) para meta_templates: os que sumiram da Meta saem daqui também.
// Teste que passa registra o número em whatsapp_instances (provider_type 'official'): é por lá que a campanha o
// escolhe, com teto do dia, janela e opt-out iguais aos da Evolution. Teste que falha deixa o número desconectado.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { fetchTemplates, testMetaConnection } from "../_shared/meta_whatsapp.ts";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);
  if (!auth.isAdmin) return json({ ok: false, message: "Só administradores mudam integrações." }, 403);

  let body: { action?: unknown };
  try { body = (await req.json()) ?? {}; } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }
  if (body.action !== "test" && body.action !== "sync_templates") return json({ ok: false, message: "Ação desconhecida." }, 400);

  const [{ data: settings }, { data: tokenRow }] = await Promise.all([
    db.from("app_settings").select("key, value").in("key", ["meta_phone_number_id", "meta_waba_id"]),
    db.from("app_secrets").select("value").eq("key", "meta_access_token").maybeSingle(),
  ]);
  const byKey = new Map((settings ?? []).map((r: { key: string; value: string | null }) => [r.key, str(r.value)]));
  const token = str(tokenRow?.value);
  if (!token) return json({ ok: false, message: "Salve o token de acesso antes de testar." }, 400);

  if (body.action === "sync_templates") {
    const fetched = await fetchTemplates({ wabaId: byKey.get("meta_waba_id") ?? "", token });
    if (!fetched.ok) return json({ ok: false, message: fetched.message }, 400);
    const ids = fetched.rows.map((t) => t.meta_id);
    // Primeiro sai o que a Meta não tem mais (um modelo recriado com o mesmo nome e idioma ganha outro id).
    const stale = db.from("meta_templates").delete();
    const { error: delErr } = ids.length ? await stale.not("meta_id", "in", `(${ids.map((i) => `"${i}"`).join(",")})`) : await stale.neq("meta_id", "");
    if (delErr) return json({ ok: false, message: `Não deu para atualizar os modelos: ${delErr.message}` }, 500);
    if (fetched.rows.length) {
      const now = new Date().toISOString();
      const { error: upErr } = await db.from("meta_templates").upsert(fetched.rows.map((t) => ({ ...t, synced_at: now })), { onConflict: "meta_id" });
      if (upErr) return json({ ok: false, message: `Não deu para gravar os modelos: ${upErr.message}` }, 500);
    }
    const approved = fetched.rows.filter((t) => t.status === "APPROVED").length;
    const message = fetched.rows.length
      ? `${fetched.rows.length} modelo(s) sincronizado(s), ${approved} aprovado(s).`
      : "Nenhum modelo na conta. Crie e aprove os modelos no painel da Meta.";
    return json({ ok: true, message, total: fetched.rows.length, approved });
  }

  const result = await testMetaConnection({
    phoneNumberId: byKey.get("meta_phone_number_id") ?? "",
    wabaId: byKey.get("meta_waba_id") ?? "",
    token,
  });

  const status = result.ok
    ? { ok: true, message: result.message, ...result.account }
    : { ok: false, message: result.message, tested_at: new Date().toISOString() };
  const { error } = await db.from("app_settings").upsert(
    { key: "meta_whatsapp_status", value: JSON.stringify(status), updated_at: new Date().toISOString() },
    { onConflict: "key" },
  );
  if (error) console.error("[meta-whatsapp] falha ao gravar o status:", error.message);

  const phoneNumberId = byKey.get("meta_phone_number_id") ?? "";
  const { data: existing } = await db.from("whatsapp_instances").select("id").eq("provider_type", "official").limit(1).maybeSingle();
  if (result.ok) {
    const row = {
      name: result.account.verified_name ? `${result.account.verified_name} (oficial)` : "WhatsApp oficial",
      instance_name: `meta-${phoneNumberId}`,
      instance_id_external: phoneNumberId,
      phone_number: result.account.display_phone_number,
      provider_type: "official",
      status: "connected",
      is_active: true,
      metadata: { quality_rating: result.account.quality_rating },
      updated_at: new Date().toISOString(),
    };
    // Teto inicial = limite de número novo na Meta (250 conversas iniciadas por dia); sem o aquecimento da Evolution.
    const { error: instErr } = existing
      ? await db.from("whatsapp_instances").update(row).eq("id", existing.id)
      : await db.from("whatsapp_instances").insert({ ...row, daily_cap: 250, warmup_enabled: false });
    if (instErr) console.error("[meta-whatsapp] falha ao registrar o número:", instErr.message);
  } else if (existing) {
    await db.from("whatsapp_instances").update({ status: "disconnected", updated_at: new Date().toISOString() }).eq("id", existing.id);
  }

  return json({ ok: result.ok, message: result.message, status }, result.ok ? 200 : 400);
});
