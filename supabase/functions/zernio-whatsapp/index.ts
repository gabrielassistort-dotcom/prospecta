// WhatsApp oficial pela Zernio: a chave da conta, o cadastro incorporado da Meta (Embedded Signup) aberto pela Zernio e
// o gerenciamento do número (status, desconectar, reconectar, modelos). Só administrador.
//
// Ações (POST { action, ... }):
// - save_key { api_key }: confere a chave em GET /v1/auth/verify e grava no cofre (app_secrets.zernio_api_key).
// - remove_key: apaga a chave. Os números ficam registrados, mas o envio para.
// - overview: perfis e números de WhatsApp da conta Zernio, o perfil escolhido e o que já está registrado aqui.
//   Com mais de um número na conta e sem perfil escolhido, a tela pede o Profile ID (needs_profile).
// - set_profile { profile_id }: grava app_settings.zernio_profile_id.
// - connect_url { redirect_url, profile_id?, instance_id? }: URL do cadastro incorporado (hosted pela Zernio) para
//   conectar um número no perfil, ou reconectar o número da instância. A volta cai em redirect_url (só o próprio app).
// - register { account_id, profile_id? }: depois da volta do cadastro (ou para um número já conectado na Zernio),
//   lê a conta, a saúde e os dados do número e grava em whatsapp_instances (provider_type 'zernio').
// - status { instance_id? }: confere a saúde na Zernio e atualiza o status de uma ou de todas as instâncias Zernio.
// - disconnect { instance_id }: DELETE /v1/accounts/{accountId} na Zernio; a instância fica desconectada e pode
//   ser reconectada pelo cadastro de novo.
// - sync_templates { instance_id }: copia os modelos aprovados do número para meta_templates (os da campanha).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { toTemplateRow } from "../_shared/meta_whatsapp.ts";
import {
  OBJECT_ID_RE, ZERNIO_BRAND_NAME, accountHealth, accountProfileId, connectUrl, createProfile, disconnectAccount, getAccount,
  instanceRowFromAccount, instanceStatusFromHealth, listProfiles, listTemplates, listWhatsAppAccounts, numberInfo,
  redirectAllowed, verifyKey, type InstanceStatus, type ZernioAccount, type ZernioProfile,
} from "../_shared/zernio.ts";

const KEY = "zernio_api_key";
const PROFILE_SETTING = "zernio_profile_id";
const STATUS_SETTING = "zernio_status";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

interface Body { action?: unknown; api_key?: unknown; profile_id?: unknown; redirect_url?: unknown; instance_id?: unknown; account_id?: unknown }

interface InstanceRow {
  id: string; name: string; instance_id_external: string | null; phone_number: string | null; status: string; is_active: boolean;
  is_default: boolean; metadata: Record<string, unknown> | null;
}

class Fail extends Error { constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) { super(message); } }

async function readKey(db: SupabaseClient): Promise<string> {
  const { data } = await db.from("app_secrets").select("value").eq("key", KEY).maybeSingle();
  return str(data?.value);
}

async function readSetting(db: SupabaseClient, key: string): Promise<string> {
  const { data } = await db.from("app_settings").select("value").eq("key", key).maybeSingle();
  return str(data?.value);
}

async function writeSetting(db: SupabaseClient, key: string, value: string): Promise<void> {
  const { error } = await db.from("app_settings").upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) console.error(`[zernio-whatsapp] falha ao gravar ${key}:`, error.message);
}

async function zernioInstances(db: SupabaseClient): Promise<InstanceRow[]> {
  const { data, error } = await db.from("whatsapp_instances")
    .select("id, name, instance_id_external, phone_number, status, is_active, is_default, metadata")
    .eq("provider_type", "zernio").order("created_at", { ascending: true });
  if (error) throw new Fail(`Erro ao ler as instâncias: ${error.message}`, 500);
  return (data ?? []) as InstanceRow[];
}

// ---- overview ----

interface Overview {
  ok: true;
  profiles: Array<{ id: string; name: string; is_default: boolean; account_count: number | null; whatsapp_numbers: string[] }>;
  accounts: Array<{ account_id: string; profile_id: string | null; profile_name: string | null; username: string | null; display_name: string | null; needs_reconnection: boolean; instance_id: string | null }>;
  profile_id: string | null;
  needs_profile: boolean;
  instances: InstanceRow[];
}

async function overview(db: SupabaseClient, apiKey: string): Promise<Overview> {
  const [profilesRes, accountsRes, chosen, instances] = await Promise.all([
    listProfiles(apiKey), listWhatsAppAccounts(apiKey), readSetting(db, PROFILE_SETTING), zernioInstances(db),
  ]);
  if (!profilesRes.ok) throw new Fail(profilesRes.message, 502);
  if (!accountsRes.ok) throw new Fail(accountsRes.message, 502);
  const byProfile = new Map(profilesRes.profiles.map((p) => [p._id, p]));
  const byAccount = new Map(instances.filter((i) => i.is_active && i.instance_id_external).map((i) => [i.instance_id_external as string, i.id]));

  const profileId: string | null = chosen && byProfile.has(chosen) ? chosen : null;
  if (chosen && !profileId) await writeSetting(db, PROFILE_SETTING, ""); // o perfil escolhido não existe mais na Zernio

  const accounts = accountsRes.accounts.map((a) => {
    const pid = accountProfileId(a);
    return {
      account_id: a._id, profile_id: pid, profile_name: pid ? byProfile.get(pid)?.name ?? null : null,
      username: a.username ?? null, display_name: a.displayName ?? null, needs_reconnection: a.needsReconnection === true,
      instance_id: byAccount.get(a._id) ?? null,
    };
  });
  const profiles = profilesRes.profiles.map((p) => ({
    id: p._id, name: p.name, is_default: p.isDefault === true, account_count: typeof p.accountCount === "number" ? p.accountCount : null,
    whatsapp_numbers: accounts.filter((a) => a.profile_id === p._id).map((a) => a.username ?? a.account_id),
  }));
  // Mais de um número na conta Zernio e nenhum perfil escolhido: a tela pede o Profile ID para não confundir os números.
  const needsProfile = accounts.length > 1 && !profileId;
  return { ok: true, profiles, accounts, profile_id: profileId, needs_profile: needsProfile, instances };
}

// Perfil para conectar um número novo: o escolhido; senão, com um só número ou nenhum na conta, um perfil sem
// WhatsApp (ou um novo). Com vários números e nada escolhido, pede o Profile ID.
async function resolveProfile(db: SupabaseClient, apiKey: string, requested: string, ov: Overview): Promise<string> {
  if (requested) {
    if (!OBJECT_ID_RE.test(requested)) throw new Fail("O Profile ID da Zernio tem 24 caracteres (letras a-f e números). Copie em Dashboard › Profiles.");
    if (!ov.profiles.some((p) => p.id === requested)) throw new Fail("Esse Profile ID não existe na conta Zernio dessa chave. Confira em Dashboard › Profiles.", 404);
    await writeSetting(db, PROFILE_SETTING, requested);
    return requested;
  }
  if (ov.profile_id) return ov.profile_id;
  if (ov.needs_profile) throw new Fail("A conta Zernio tem mais de um número de WhatsApp. Informe o Profile ID do perfil que vai usar aqui.", 409, { needs_profile: true });
  const free = ov.profiles.find((p) => p.whatsapp_numbers.length === 0 && p.is_default) ?? ov.profiles.find((p) => p.whatsapp_numbers.length === 0);
  if (free) return free.id;
  const created = await createProfile(apiKey, ZERNIO_BRAND_NAME);
  if (!created.ok) throw new Fail(created.message, 502);
  return created.profile._id;
}

// ---- register ----

async function register(db: SupabaseClient, apiKey: string, accountId: string, profileHint: string | null): Promise<{ instance: InstanceRow; status: InstanceStatus }> {
  const acc = await getAccount(apiKey, accountId);
  if (!acc.ok) throw new Fail(acc.message, acc.status === 404 ? 404 : 502);
  if (acc.account.platform !== "whatsapp") throw new Fail("Essa conta da Zernio não é um número de WhatsApp.");
  const [health, info] = await Promise.all([accountHealth(apiKey, accountId), numberInfo(apiKey, accountId)]);
  const status: InstanceStatus = health.ok ? instanceStatusFromHealth(health.health) : (acc.account.needsReconnection ? "disconnected" : "connected");
  const now = new Date().toISOString();
  const row = instanceRowFromAccount({ account: acc.account, info: info.ok ? info.info : null, profileId: profileHint || accountProfileId(acc.account), status, now });

  const { data: existing } = await db.from("whatsapp_instances").select("id, metadata, is_default")
    .eq("provider_type", "zernio").eq("instance_id_external", accountId).limit(1).maybeSingle();
  if (existing) {
    const merged = { ...((existing.metadata as Record<string, unknown>) ?? {}), ...row.metadata, disconnected_at: null };
    const { data, error } = await db.from("whatsapp_instances").update({ ...row, metadata: merged }).eq("id", existing.id)
      .select("id, name, instance_id_external, phone_number, status, is_active, is_default, metadata").single();
    if (error) throw new Fail(`Não deu para atualizar a instância: ${error.message}`, 500);
    return { instance: data as InstanceRow, status };
  }
  // Primeiro número do workspace vira o padrão. Teto inicial = limite de número novo na Meta (250 conversas/dia);
  // o aquecimento é coisa da Evolution.
  const { count } = await db.from("whatsapp_instances").select("id", { count: "exact", head: true }).eq("is_active", true);
  const { data, error } = await db.from("whatsapp_instances")
    .insert({ ...row, is_default: !count, daily_cap: 250, warmup_enabled: false })
    .select("id, name, instance_id_external, phone_number, status, is_active, is_default, metadata").single();
  if (error) throw new Fail(`Não deu para registrar a instância: ${error.message}`, 500);
  return { instance: data as InstanceRow, status };
}

// ---- status ----

async function refreshStatus(db: SupabaseClient, apiKey: string, inst: InstanceRow): Promise<{ id: string; status: InstanceStatus | "error"; message?: string }> {
  if (!inst.instance_id_external) return { id: inst.id, status: "error", message: "Instância sem id da conta Zernio. Remova e conecte de novo." };
  const health = await accountHealth(apiKey, inst.instance_id_external);
  const now = new Date().toISOString();
  if (!health.ok) {
    if (health.status === 404) {
      await db.from("whatsapp_instances").update({ status: "disconnected", updated_at: now, metadata: { ...(inst.metadata ?? {}), checked_at: now, disconnect_reason: "A conta não existe mais na Zernio." } }).eq("id", inst.id);
      return { id: inst.id, status: "disconnected", message: "O número não está mais na Zernio. Conecte de novo." };
    }
    return { id: inst.id, status: "error", message: health.message };
  }
  const status = instanceStatusFromHealth(health.health);
  const info = status === "connected" ? await numberInfo(apiKey, inst.instance_id_external) : null;
  const phone = info?.ok ? info.info.phone : null;
  const metadata = {
    ...(inst.metadata ?? {}),
    checked_at: now,
    disconnect_reason: status === "connected" ? null : (health.health.disconnectReason ?? health.health.platformConnection?.metaError?.message ?? null),
    ...(phone ? { quality_rating: phone.quality_rating ?? null, messaging_limit_tier: phone.messaging_limit_tier ?? null, name_status: phone.name_status ?? null, verified_name: phone.verified_name ?? null } : {}),
  };
  const { error } = await db.from("whatsapp_instances").update({ status, metadata, updated_at: now }).eq("id", inst.id);
  if (error) return { id: inst.id, status: "error", message: error.message };
  return { id: inst.id, status };
}

// ---- handler ----

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);
  if (!auth.isAdmin) return json({ ok: false, message: "Só administradores gerenciam o WhatsApp oficial." }, 403);

  let body: Body;
  try { body = (await req.json()) ?? {}; } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }
  const action = str(body.action);

  try {
    if (action === "save_key") {
      const apiKey = str(body.api_key);
      const verified = await verifyKey(apiKey);
      if (!verified.ok) {
        await writeSetting(db, STATUS_SETTING, JSON.stringify({ ok: false, message: verified.message, tested_at: new Date().toISOString() }));
        throw new Fail(verified.message);
      }
      const { error } = await db.from("app_secrets").upsert({ key: KEY, value: apiKey, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) throw new Fail(`Não deu para guardar a chave: ${error.message}`, 500);
      const ov = await overview(db, apiKey);
      const account = verified.info.name || verified.info.email || null;
      await writeSetting(db, STATUS_SETTING, JSON.stringify({ ok: true, account, numbers: ov.accounts.length, tested_at: new Date().toISOString() }));
      return json({ ...ov, message: `Chave da Zernio reconhecida${account ? ` (${account})` : ""}.`, account });
    }

    if (action === "remove_key") {
      await db.from("app_secrets").delete().eq("key", KEY);
      await writeSetting(db, STATUS_SETTING, "");
      return json({ ok: true, message: "Chave da Zernio removida. Os números registrados param de enviar até salvar outra chave." });
    }

    const apiKey = await readKey(db);
    if (!apiKey) throw new Fail("Salve a chave da Zernio antes de continuar.", 412, { key_missing: true });

    if (action === "overview") return json(await overview(db, apiKey));

    if (action === "set_profile") {
      const ov = await overview(db, apiKey);
      const profileId = await resolveProfile(db, apiKey, str(body.profile_id), ov);
      return json({ ok: true, profile_id: profileId, message: "Perfil da Zernio escolhido." });
    }

    if (action === "connect_url") {
      const redirectUrl = str(body.redirect_url);
      const appUrl = await readSetting(db, "app_url");
      const allowed = [appUrl, (Deno.env.get("APP_ORIGIN") || "").trim(), req.headers.get("Origin") || ""].filter(Boolean);
      if (!redirectAllowed(redirectUrl, allowed)) throw new Fail("O endereço de volta precisa ser o do próprio app (https). Abra a tela de Instâncias pelo endereço do app e tente de novo.");

      const ov = await overview(db, apiKey);
      let profileId: string;
      let reconnectAccountId: string | null = null;
      const instanceId = str(body.instance_id);
      if (instanceId) {
        // Reconectar: o mesmo número, no perfil onde ele mora.
        const inst = ov.instances.find((i) => i.id === instanceId);
        if (!inst?.instance_id_external) throw new Fail("Instância da Zernio não encontrada.", 404);
        reconnectAccountId = inst.instance_id_external;
        const fromAccount = ov.accounts.find((a) => a.account_id === reconnectAccountId)?.profile_id;
        profileId = fromAccount ?? str(inst.metadata?.zernio_profile_id) ?? "";
        if (!profileId) profileId = await resolveProfile(db, apiKey, str(body.profile_id), ov);
        // A conta já sumiu da Zernio: não há o que "reconectar"; conecta como número novo nesse perfil.
        if (!fromAccount) reconnectAccountId = null;
      } else {
        profileId = await resolveProfile(db, apiKey, str(body.profile_id), ov);
      }
      const url = await connectUrl(apiKey, { profileId, redirectUrl, reconnectAccountId });
      if (!url.ok) throw new Fail(url.message, 502);
      return json({ ok: true, auth_url: url.authUrl, profile_id: profileId, reconnect: !!reconnectAccountId });
    }

    if (action === "register") {
      const accountId = str(body.account_id);
      if (!OBJECT_ID_RE.test(accountId)) throw new Fail("Id da conta Zernio inválido.");
      const profileHint = str(body.profile_id);
      const { instance, status } = await register(db, apiKey, accountId, OBJECT_ID_RE.test(profileHint) ? profileHint : null);
      const message = status === "connected"
        ? `WhatsApp oficial conectado: ${instance.phone_number ?? instance.name}.`
        : `Número registrado, mas a Meta ainda não o dá como conectado. Clique em Atualizar status em instantes.`;
      return json({ ok: true, instance, status, message });
    }

    if (action === "status") {
      const instanceId = str(body.instance_id);
      const all = await zernioInstances(db);
      const targets = (instanceId ? all.filter((i) => i.id === instanceId) : all.filter((i) => i.is_active));
      if (instanceId && !targets.length) throw new Fail("Instância da Zernio não encontrada.", 404);
      const results = [];
      for (const inst of targets) results.push(await refreshStatus(db, apiKey, inst));
      const first = results[0];
      const message = !first ? "Nenhum número da Zernio registrado." : first.status === "connected" ? "Número conectado na Meta." : first.status === "disconnected" ? `Número desconectado${first.message ? `: ${first.message}` : "."}` : first.message ?? "Não deu para conferir.";
      return json({ ok: results.every((r) => r.status !== "error"), results, message });
    }

    if (action === "disconnect") {
      const instanceId = str(body.instance_id);
      const inst = (await zernioInstances(db)).find((i) => i.id === instanceId);
      if (!inst?.instance_id_external) throw new Fail("Instância da Zernio não encontrada.", 404);
      const r = await disconnectAccount(apiKey, inst.instance_id_external);
      if (!r.ok) throw new Fail(r.message, 502);
      const now = new Date().toISOString();
      const { error } = await db.from("whatsapp_instances")
        .update({ status: "disconnected", updated_at: now, metadata: { ...(inst.metadata ?? {}), disconnected_at: now, disconnect_reason: "Desconectado pelo app." } })
        .eq("id", inst.id);
      if (error) throw new Fail(`Desconectou na Zernio, mas não deu para gravar aqui: ${error.message}`, 500);
      return json({ ok: true, message: `${inst.phone_number ?? inst.name} desconectado da Zernio. Para voltar a enviar, clique em Reconectar.` });
    }

    if (action === "sync_templates") {
      const instanceId = str(body.instance_id);
      const inst = (await zernioInstances(db)).find((i) => i.id === instanceId);
      if (!inst?.instance_id_external) throw new Fail("Instância da Zernio não encontrada.", 404);
      const listed = await listTemplates(apiKey, inst.instance_id_external);
      if (!listed.ok) throw new Fail(listed.message, 502);
      const rows = listed.templates.map((t) => toTemplateRow({ ...t, id: t.id != null ? String(t.id) : undefined })).filter((r) => r !== null);
      if (rows.length) {
        const now = new Date().toISOString();
        const { error } = await db.from("meta_templates").upsert(rows.map((t) => ({ ...t, synced_at: now })), { onConflict: "meta_id" });
        if (error) throw new Fail(`Não deu para gravar os modelos: ${error.message}`, 500);
      }
      const approved = rows.filter((t) => t.status === "APPROVED").length;
      return json({ ok: true, total: rows.length, approved, message: rows.length ? `${rows.length} modelo(s) sincronizado(s), ${approved} aprovado(s).` : "Nenhum modelo nesse número. Crie e aprove os modelos no painel da Zernio ou da Meta." });
    }

    throw new Fail("Ação desconhecida.");
  } catch (e) {
    if (e instanceof Fail) return json({ ok: false, message: e.message, ...e.extra }, e.status);
    console.error("[zernio-whatsapp] erro:", e);
    return json({ ok: false, message: "O servidor não concluiu agora. Tente de novo em instantes." }, 500);
  }
});

// Para o teste de tipos: as formas que a tela recebe.
export type { Overview, ZernioAccount, ZernioProfile };
