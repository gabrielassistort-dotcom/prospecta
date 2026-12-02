// reply-alerts: avisa por e-mail o dono do lead que respondeu e está sem retorno há mais de reply_alert_minutes.
// Sem dono, avisa todos os admins. Grava contacts.reply_notified_at para não repetir o aviso da mesma resposta.
// Cron a cada 5 min (docs/UNIFICACAO.md § Agendamentos). verify_jwt=false no config.toml; quem passa é só a
// própria plataforma (Bearer com a service role, o mesmo segredo cron_function_key das outras crons).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { EmailSetupError, loadSender, sendInternalEmail, type Sender } from "../_shared/email.ts";
import {
  type AlertContact, type AlertLead, alertMinutes, buildAlertEmail, LOOKBACK_DAYS, needsReplyAlert, snippet,
} from "./alerts.ts";

// Limites por execução (a function morre perto de 150 s; o que sobrar vai na próxima rodada de 5 min).
const MAX_CONTACTS_PER_RUN = 100;
const SCAN_PAGE = 500;
const MAX_SCAN = 3000;
const TIME_BUDGET_MS = 60_000;
// O Resend aceita 2 chamadas por segundo no plano padrão.
const GAP_MS = 600;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const db = serviceClient();
  const gate = await requireUserOrService(req, db);
  if (!gate.ok) return json({ success: false, error: gate.message }, gate.status);
  if (gate.userId !== "service") return json({ success: false, error: "Só a plataforma (cron) chama esta function." }, 403);

  try {
    const started = Date.now();
    const now = new Date();
    const settings = await loadSettings(db);
    const minutes = alertMinutes(settings.get("reply_alert_minutes"));

    const due = await findDueContacts(db, now, minutes);
    if (!due.length) return json({ success: true, due: 0, notified: 0 });

    let sender: Sender;
    try {
      sender = await loadSender(db);
    } catch (e) {
      if (e instanceof EmailSetupError) return json({ success: false, skipped: true, reason: "sem_resend", error: e.message, due: due.length });
      throw e;
    }

    const snippets = await lastInboundSnippets(db, due.map((c) => c.id));
    const recipientsByContact = await resolveRecipients(db, due);

    // Agrupa por destinatário: cada pessoa recebe um e-mail só com os leads dela.
    const leadsByEmail = new Map<string, AlertLead[]>();
    const noRecipient: string[] = [];
    for (const c of due) {
      const emails = recipientsByContact.get(c.id) || [];
      if (!emails.length) { noRecipient.push(c.id); continue; }
      const lead: AlertLead = {
        id: c.id, name: String(c.name || ""), company: String(c.company || ""), snippet: snippets.get(c.id) || snippet(""),
        waitingMinutes: Math.max(0, Math.round((now.getTime() - Date.parse(String(c.last_inbound_at))) / 60_000)),
      };
      for (const e of emails) leadsByEmail.set(e, [...(leadsByEmail.get(e) || []), lead]);
    }

    const appUrl = settings.get("app_url") || "";
    const notified = new Set<string>();
    let sent = 0, failed = 0, deferred = 0;
    for (const [email, leads] of leadsByEmail) {
      if (Date.now() - started > TIME_BUDGET_MS) { deferred++; continue; }
      if (sent + failed > 0) await sleep(GAP_MS);
      const { subject, text } = buildAlertEmail(leads, appUrl);
      const res = await sendInternalEmail(db, sender, { to: email, subject, text, operation: "reply_alert" });
      if (res.ok) {
        sent++;
        for (const l of leads) notified.add(l.id);
      } else {
        failed++;
        console.error(`[reply-alerts] falha ao avisar um destinatário: ${res.error}`);
      }
    }

    // Avisado ao menos um destinatário: não repete o aviso desta resposta. Quem falhou em todos tenta na próxima rodada.
    if (notified.size) {
      const { error } = await db.from("contacts").update({ reply_notified_at: now.toISOString() }).in("id", [...notified]);
      if (error) throw new Error(`Falha ao gravar reply_notified_at: ${error.message}`);
    }
    if (noRecipient.length) console.warn(`[reply-alerts] ${noRecipient.length} lead(s) sem dono e sem admin com e-mail para avisar`);

    return json({
      success: true, due: due.length, notified: notified.size, emails_sent: sent, emails_failed: failed,
      recipients_deferred: deferred, without_recipient: noRecipient.length,
    });
  } catch (e) {
    console.error("[reply-alerts] erro:", e instanceof Error ? e.message : e);
    return json({ success: false, error: e instanceof Error ? e.message : "Erro interno" }, 500);
  }
});

async function loadSettings(db: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await db.from("app_settings").select("key, value").in("key", ["reply_alert_minutes", "app_url"]);
  if (error) throw new Error(`Falha ao ler as configurações: ${error.message}`);
  return new Map((data || []).map((r: { key: string; value: unknown }) => [r.key, String(r.value ?? "")]));
}

// O PostgREST não compara coluna com coluna: lê as respostas recentes em páginas e filtra aqui (needsReplyAlert).
async function findDueContacts(db: SupabaseClient, now: Date, minutes: number): Promise<AlertContact[]> {
  const cutoff = new Date(now.getTime() - minutes * 60_000).toISOString();
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const out: AlertContact[] = [];
  for (let from = 0; from < MAX_SCAN && out.length < MAX_CONTACTS_PER_RUN; from += SCAN_PAGE) {
    const { data, error } = await db.from("contacts")
      .select("id, name, company, status, owner_id, last_inbound_at, last_outbound_at, reply_notified_at")
      .neq("status", "optout")
      .lte("last_inbound_at", cutoff)
      .gte("last_inbound_at", since)
      .order("last_inbound_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + SCAN_PAGE - 1);
    if (error) throw new Error(`Falha ao ler os contatos: ${error.message}`);
    for (const c of (data || []) as AlertContact[]) {
      if (needsReplyAlert(c, now, minutes)) out.push(c);
      if (out.length >= MAX_CONTACTS_PER_RUN) break;
    }
    if (!data || data.length < SCAN_PAGE) break;
  }
  return out;
}

async function lastInboundSnippets(db: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { data, error } = await db.from("conversation_messages")
    .select("contact_id, content, created_at")
    .in("contact_id", ids).eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(Math.min(1000, ids.length * 5));
  if (error) {
    console.warn(`[reply-alerts] falha ao ler as mensagens: ${error.message}`);
    return out;
  }
  for (const m of data || []) if (!out.has(m.contact_id)) out.set(m.contact_id, snippet(m.content));
  return out;
}

// Dono do lead; sem dono (ou dono sem e-mail), todos os admins. E-mail vem do auth (o perfil não guarda e-mail).
async function resolveRecipients(db: SupabaseClient, contacts: AlertContact[]): Promise<Map<string, string[]>> {
  const owners = [...new Set(contacts.map((c) => c.owner_id).filter((v): v is string => !!v))];
  const { data, error } = await db.from("user_roles").select("user_id").eq("role", "admin");
  if (error) throw new Error(`Falha ao ler os admins: ${error.message}`);
  const admins = [...new Set((data || []).map((r: { user_id: string }) => r.user_id))];
  const emailOf = new Map<string, string | null>();
  for (const id of new Set([...owners, ...admins])) {
    const { data: u, error: uErr } = await db.auth.admin.getUserById(id);
    emailOf.set(id, uErr ? null : u?.user?.email ?? null);
  }
  const emails = (ids: string[]) => ids.map((id) => emailOf.get(id)).filter((e): e is string => !!e);
  const adminEmails = emails(admins);
  const out = new Map<string, string[]>();
  for (const c of contacts) {
    const ownerEmails = c.owner_id ? emails([c.owner_id]) : [];
    out.set(c.id, ownerEmails.length ? ownerEmails : adminEmails);
  }
  return out;
}
