// Verifica contatos antes de entregar (revisão 27/10/2026, B4): e-mail pelo domínio (MX, grátis, DNS da
// Cloudflare) e WhatsApp pela instância da Evolution, quando informada. Grava em custom_fields:
//   email_domain_check: { status: valido_dominio | sem_mx | invalido, email, at }
//   whatsapp_check:     { status: verificado | sem_whatsapp, number, jid, at }
// A ZeroBounce (paga) continua em _shared/email.ts (email_check) e também conta como verificado.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { CONTATO_DE_OUTRA_PESSOA, splitAccessibleContacts } from "../_shared/contact_access.ts";

const MAX_CONTACTS = 500;
const CHUNK = 50;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Checagem de domínio vale 30 dias; WhatsApp, 7.
const EMAIL_TTL_MS = 30 * 86_400_000;
const WA_TTL_MS = 7 * 86_400_000;

type EmailStatus = "valido_dominio" | "sem_mx" | "invalido";
interface Body { contact_ids?: unknown; instance_id?: unknown }
interface ContactRow { id: string; phone: string | null; custom_fields: Record<string, unknown> | null }
interface DohAnswer { Status?: number; Answer?: unknown[] }

const fresh = (at: unknown, ttl: number) => { const t = Date.parse(String(at || "")); return Number.isFinite(t) && Date.now() - t < ttl; };

export async function mxStatus(domain: string, fetcher: typeof fetch = fetch): Promise<EmailStatus> {
  try {
    const resp = await fetcher(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`, { headers: { Accept: "application/dns-json" } });
    if (!resp.ok) return "sem_mx";
    const data = (await resp.json()) as DohAnswer;
    if (data.Status === 3) return "invalido"; // NXDOMAIN
    return Array.isArray(data.Answer) && data.Answer.length > 0 ? "valido_dominio" : "sem_mx";
  } catch {
    return "sem_mx";
  }
}

// Variações do número brasileiro: com e sem o 9º dígito.
export function phoneVariants(raw: string): string[] {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  if (d.length < 10 || d.length > 11) return [];
  if (d.length === 11) return [`55${d}`, `55${d.slice(0, 2)}${d.slice(3)}`];
  return [`55${d.slice(0, 2)}9${d.slice(2)}`, `55${d}`];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);

  let body: Body;
  try { body = (await req.json()) as Body; } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }
  const ids = Array.isArray(body.contact_ids) ? body.contact_ids.filter((v): v is string => typeof v === "string").slice(0, MAX_CONTACTS) : [];
  if (!ids.length) return json({ ok: false, message: "Selecione ao menos um contato." }, 400);
  const instanceId = typeof body.instance_id === "string" && body.instance_id ? body.instance_id : null;

  // Lead de outra pessoa do time fica de fora (a service role não passa pela RLS).
  const { allowed, denied } = await splitAccessibleContacts(db, auth, ids);
  if (!allowed.length) return json({ ok: false, message: CONTATO_DE_OUTRA_PESSOA }, 403);

  const { data, error } = await db.from("contacts").select("id, phone, custom_fields").in("id", allowed);
  if (error) return json({ ok: false, message: `Não li os contatos: ${error.message}` }, 500);
  const contacts = (data || []) as ContactRow[];
  const now = new Date().toISOString();
  const patches = new Map<string, Record<string, unknown>>();
  const summary = { email_ok: 0, email_bad: 0, email_skipped: 0, wa_ok: 0, wa_bad: 0, wa_skipped: 0 };

  // ── E-mail: domínio com MX ──
  const mxCache = new Map<string, EmailStatus>();
  for (const c of contacts) {
    const cf = c.custom_fields || {};
    const email = String(cf.email || "").trim().toLowerCase();
    if (!email) { summary.email_skipped++; continue; }
    const prev = cf.email_domain_check as { email?: unknown; at?: unknown } | undefined;
    if (prev?.email === email && fresh(prev.at, EMAIL_TTL_MS)) { summary.email_skipped++; continue; }
    let status: EmailStatus;
    if (!EMAIL_RE.test(email)) status = "invalido";
    else {
      const domain = email.split("@")[1];
      status = mxCache.get(domain) ?? await mxStatus(domain);
      mxCache.set(domain, status);
    }
    if (status === "valido_dominio") summary.email_ok++; else summary.email_bad++;
    patches.set(c.id, { ...(patches.get(c.id) || {}), email_domain_check: { status, email, at: now } });
  }

  // ── WhatsApp: só com instância informada e conectada ──
  if (instanceId) {
    const { data: inst } = await db.from("whatsapp_instances").select("instance_name, status").eq("id", instanceId).maybeSingle();
    const { data: secrets } = await db.from("whatsapp_instance_secrets").select("api_url, api_key").eq("instance_id", instanceId).maybeSingle();
    if (!inst || !secrets) return json({ ok: false, message: "Instância não encontrada." }, 404);

    const entries: { id: string; variants: string[] }[] = [];
    for (const c of contacts) {
      const cf = c.custom_fields || {};
      const prev = cf.whatsapp_check as { at?: unknown } | undefined;
      if (!c.phone) { summary.wa_skipped++; continue; }
      if (prev && fresh(prev.at, WA_TTL_MS)) { summary.wa_skipped++; continue; }
      const variants = phoneVariants(c.phone);
      if (!variants.length) { summary.wa_skipped++; continue; }
      entries.push({ id: c.id, variants });
    }
    const all = [...new Set(entries.flatMap((e) => e.variants))];
    const found = new Map<string, { exists: boolean; jid: string | null }>();
    for (let i = 0; i < all.length; i += CHUNK) {
      const chunk = all.slice(i, i + CHUNK);
      try {
        const resp = await fetch(`${secrets.api_url}/chat/whatsappNumbers/${inst.instance_name}`, {
          method: "POST", headers: { apikey: secrets.api_key, "Content-Type": "application/json" }, body: JSON.stringify({ numbers: chunk }),
        });
        if (!resp.ok) { console.warn(`[contact-verify] Evolution ${resp.status}`); continue; }
        const arr = await resp.json();
        const list = Array.isArray(arr) ? arr : [];
        for (let j = 0; j < chunk.length && j < list.length; j++) {
          const r = list[j] as { exists?: boolean; numberExists?: boolean; jid?: string | null } | null;
          found.set(chunk[j], { exists: !!(r?.exists ?? r?.numberExists), jid: r?.jid || null });
        }
      } catch (e) {
        console.warn("[contact-verify] Evolution:", e instanceof Error ? e.message : e);
      }
      if (i + CHUNK < all.length) await new Promise((r) => setTimeout(r, 500));
    }
    for (const e of entries) {
      const hit = e.variants.map((v) => ({ v, r: found.get(v) })).find((x) => x.r?.exists);
      // Sem resposta da Evolution para nenhuma variação: não grava nada (não é "sem WhatsApp", é "não deu para ver").
      if (!hit && !e.variants.some((v) => found.has(v))) { summary.wa_skipped++; continue; }
      const check = hit
        ? { status: "verificado", number: hit.v, jid: hit.r?.jid || null, at: now }
        : { status: "sem_whatsapp", number: e.variants[0], jid: null, at: now };
      if (hit) summary.wa_ok++; else summary.wa_bad++;
      patches.set(e.id, { ...(patches.get(e.id) || {}), whatsapp_check: check });
    }
  }

  // Grava: custom_fields é jsonb inteiro, então o patch vai por cima do que já existe.
  let saved = 0;
  for (const c of contacts) {
    const patch = patches.get(c.id);
    if (!patch) continue;
    const { error: upErr } = await db.from("contacts")
      .update({ custom_fields: { ...(c.custom_fields || {}), ...patch }, updated_at: now })
      .eq("id", c.id);
    if (upErr) console.warn("[contact-verify] contato", c.id, upErr.message); else saved++;
  }

  return json({
    ok: true, saved, summary, whatsapp_checked: !!instanceId, blocked: denied.length,
    ...(denied.length ? { message: `${denied.length} lead(s) de outra pessoa do time ficaram de fora.` } : {}),
  });
});
