// Conecta, testa, liga/desliga e ordena os provedores de prospecção.
// Só administrador. A chave entra aqui e vai para provider_secrets; nunca volta ao navegador.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { PROVIDER_IDS, type ProviderId, getProviderKey } from "../_shared/providers/core.ts";
import { testProvider } from "../_shared/providers/registry.ts";

const PHONE_PROVIDERS: ProviderId[] = ["crustdata", "lusha", "pdl"];
interface ConnectBody { action?: unknown; order?: unknown; provider?: unknown; api_key?: unknown; enabled?: unknown }

const isProvider = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDER_IDS as string[]).includes(v);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);
  if (!auth.isAdmin) return json({ ok: false, message: "Só administradores mudam integrações." }, 403);

  let body: ConnectBody;
  try {
    const parsed = await req.json();
    body = parsed && typeof parsed === "object" ? parsed as ConnectBody : {};
  } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }
  const action = body.action;

  const select = "provider, enabled, status, key_hint, account_info, phone_priority, last_tested_at, last_error";
  const finish = async (provider: ProviderId, ok: boolean, message: string, status = 200) => {
    const { data } = await db.from("provider_connections").select(select).eq("provider", provider).maybeSingle();
    // Sem a linha do provedor (remix sem os dados das migrations) nada ficou gravado: não responde sucesso.
    if (!data) return json({ ok: false, message: "A integração não foi gravada. Tente conectar de novo; se continuar, avise o suporte." }, 500);
    return json({ ok, message, connection: data }, status);
  };

  // Testa a chave e grava o resultado. Não muda `enabled` quando a chave falha.
  const runTest = async (provider: ProviderId, key: string, enableOnSuccess: boolean) => {
    const result = await testProvider(provider, key);
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: result.ok ? "connected" : "error",
      last_tested_at: now,
      last_error: result.ok ? null : result.message,
      account_info: result.account || {},
      updated_by: auth.userId,
      updated_at: now,
    };
    if (result.ok && enableOnSuccess) patch.enabled = true;
    // Chave que parou de funcionar sai da cascata; o interruptor não fica "ligado" sem efeito.
    if (!result.ok) patch.enabled = false;
    await db.from("provider_connections").update(patch).eq("provider", provider);
    return result;
  };

  try {
    if (action === "priority") {
      const order: ProviderId[] = Array.isArray(body.order) ? body.order.filter(isProvider) : [];
      if (!order.length) return json({ ok: false, message: "Ordem vazia." }, 400);
      // Renumera todos os provedores de telefone: os da tela na ordem pedida, os demais depois,
      // mantendo a ordem que já tinham. Evita prioridade repetida quando um desligado volta.
      const { data: all } = await db.from("provider_connections").select("provider, phone_priority").in("provider", PHONE_PROVIDERS);
      const rest = ((all || []) as Array<{ provider: ProviderId; phone_priority: number | null }>)
        .filter((c) => !order.includes(c.provider))
        .sort((a, b) => (a.phone_priority ?? 99) - (b.phone_priority ?? 99))
        .map((c) => c.provider);
      const full = [...order.filter((p) => PHONE_PROVIDERS.includes(p)), ...rest];
      for (let i = 0; i < full.length; i++) {
        await db.from("provider_connections").update({ phone_priority: i + 1, updated_at: new Date().toISOString() }).eq("provider", full[i]);
      }
      return json({ ok: true, message: "Ordem da cascata salva." });
    }

    const provider = body.provider;
    if (!isProvider(provider)) return json({ ok: false, message: "Provedor desconhecido." }, 400);

    if (action === "save") {
      const key = typeof body.api_key === "string" ? body.api_key.trim() : "";
      if (key.length < 8 || key.length > 500) return json({ ok: false, message: "A chave parece incompleta." }, 400);
      const result = await testProvider(provider, key);
      if (!result.ok) {
        // Chave nova recusada: não substitui a que já funcionava.
        return json({ ok: false, message: result.message }, 400);
      }
      const now = new Date().toISOString();
      // A linha do provedor vem das migrations; num remix ela pode faltar. Cria antes da chave (a chave
      // referencia a linha) e confere cada gravação: "conectado" só volta quando a fonte ficou ligada.
      const { error: rowErr } = await db.from("provider_connections").upsert({ provider }, { onConflict: "provider", ignoreDuplicates: true });
      if (rowErr) throw rowErr;
      const { error: secretErr } = await db.from("provider_secrets").upsert({ provider, api_key: key, updated_at: now });
      if (secretErr) throw secretErr;
      const { data: ligado, error: connErr } = await db.from("provider_connections").update({
        status: "connected", enabled: true, key_hint: key.slice(-4), last_tested_at: now, last_error: null,
        account_info: result.account || {}, updated_by: auth.userId, updated_at: now,
      }).eq("provider", provider).select("provider");
      if (connErr) throw connErr;
      if (!ligado?.length) throw new Error(`provider_connections sem a linha de ${provider}`);
      return await finish(provider, true, result.message);
    }

    if (action === "test") {
      const key = await getProviderKey(db, provider);
      if (!key) return await finish(provider, false, "Nenhuma chave salva para este provedor.", 400);
      const result = await runTest(provider, key, false);
      return await finish(provider, result.ok, result.message, result.ok ? 200 : 400);
    }

    if (action === "toggle") {
      const enabled = body.enabled === true;
      const { data: conn } = await db.from("provider_connections").select("status").eq("provider", provider).single();
      if (enabled && conn?.status !== "connected") return await finish(provider, false, "Conecte e teste a chave antes de ligar.", 400);
      await db.from("provider_connections").update({ enabled, updated_by: auth.userId, updated_at: new Date().toISOString() }).eq("provider", provider);
      return await finish(provider, true, enabled ? "Provedor ligado." : "Provedor desligado.");
    }

    if (action === "remove") {
      await db.from("provider_secrets").delete().eq("provider", provider);
      await db.from("provider_connections").update({
        enabled: false, status: "not_configured", key_hint: null, account_info: {}, last_error: null,
        last_tested_at: null, updated_by: auth.userId, updated_at: new Date().toISOString(),
      }).eq("provider", provider);
      return await finish(provider, true, "Chave removida.");
    }

    return json({ ok: false, message: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error("[provider-connect]", action, e instanceof Error ? e.message : e);
    return json({ ok: false, message: "Erro interno ao salvar a integração. Tente de novo." }, 500);
  }
});
