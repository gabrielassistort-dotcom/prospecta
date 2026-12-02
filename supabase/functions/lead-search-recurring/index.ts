// Busca recorrente (velocidade no B2C): o pg_cron chama a cada 5 minutos. Reexecuta as buscas com
// schedule_minutes cuja next_run_at venceu, pela mesma porta do lead-search-execute (run.ts), conta
// só o que é novo e abre uma tarefa para o SDR por lead novo que escreveu (post ou comentário).
// Protegida como broadcast-resume: só usuário logado ou a própria plataforma (service role).
import { autoWarm } from "../_shared/nina_auto.ts";
import { json, requireUserOrService, serviceClient, corsHeaders } from "../_shared/auth.ts";
import { enabledProviderKey } from "../_shared/providers/core.ts";
import { executeSearch } from "../_shared/lead_search_run.ts";
import { afterRun, disabledMessage, failuresOf, FAILURES_KEY, nextRunAt, searchOwnerOf, tasksForNewLeads } from "./plan.ts";

const MAX_PER_RUN = 5;
// A função morre perto de 150 s. Só começa outra busca se couber uma execução inteira (~75 s) até 100 s.
const TIME_BUDGET_MS = 100_000;
const SEARCH_RESERVE_MS = 75_000;
const BUSY = ["running", "enriching"];

type Db = ReturnType<typeof serviceClient>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const db = serviceClient();
  const gate = await requireUserOrService(req, db);
  if (!gate.ok) return json({ success: false, error: gate.message }, gate.status);

  const started = Date.now();
  const { data, error } = await db
    .from("lead_searches")
    .select("id, name, status, config, schedule_minutes, runs_count")
    .not("schedule_minutes", "is", null)
    .not("next_run_at", "is", null)
    .lte("next_run_at", new Date().toISOString())
    .order("next_run_at", { ascending: true })
    .limit(MAX_PER_RUN);
  if (error) return json({ success: false, error: error.message }, 500);

  const results: Array<Record<string, unknown>> = [];
  for (const s of data || []) {
    if (Date.now() - started + SEARCH_RESERVE_MS > TIME_BUDGET_MS) break;
    if (BUSY.includes(String(s.status))) continue;
    results.push(await runOne(db, s as SearchRow));
  }
  // A mesma rotina continua o aquecimento pela Nina: o que ficou acima do teto de ontem vai hoje.
  const warm = await autoWarm(db);
  return json({ success: true, ran: results.length, results, nina: warm });
});

interface SearchRow { id: string; name: string; status: string; config: Record<string, unknown> | null; schedule_minutes: number; runs_count: number | null }

async function runOne(db: Db, s: SearchRow): Promise<Record<string, unknown>> {
  const now = new Date();
  // Reserva: empurra a next_run_at só se ainda estiver vencida. Duas chamadas do cron não rodam a mesma busca.
  const { data: claimed } = await db.from("lead_searches")
    .update({ next_run_at: nextRunAt(now, s.schedule_minutes) })
    .eq("id", s.id).lte("next_run_at", now.toISOString()).not("schedule_minutes", "is", null)
    .select("id");
  if (!claimed?.length) return { id: s.id, skipped: "claimed" };

  let r: Awaited<ReturnType<typeof executeSearch>>;
  try {
    r = await executeSearch(db, s.id, {
      supabaseUrl: Deno.env.get("SUPABASE_URL")!,
      serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      aiKey: Deno.env.get("LOVABLE_API_KEY") || undefined,
      firecrawlKey: (await enabledProviderKey(db, "firecrawl")) || undefined,
      recurring: true,
    });
  } catch (e) {
    r = { ok: false, status: 500, error: e instanceof Error ? e.message : String(e) };
  }

  // Teto de gasto do dia (429) não é defeito da busca: não conta para desligar a recorrência.
  const outcome = !r.ok && r.status === 429 ? { failures: failuresOf(s.config), disable: false } : afterRun(failuresOf(s.config), r.ok);
  const finishedAt = new Date();
  // Lê o config de novo: a execução não o altera, mas a tela pode ter mudado no meio.
  const { data: fresh } = await db.from("lead_searches").select("config").eq("id", s.id).maybeSingle();
  const config = { ...((fresh?.config as Record<string, unknown>) || s.config || {}), [FAILURES_KEY]: outcome.failures };
  const update: Record<string, unknown> = {
    last_run_at: finishedAt.toISOString(),
    runs_count: (s.runs_count || 0) + 1,
    next_run_at: outcome.disable ? null : nextRunAt(finishedAt, s.schedule_minutes),
    config,
  };
  if (r.ok && failuresOf(s.config) > 0) update.error_message = null;
  if (outcome.disable) {
    update.schedule_minutes = null;
    update.error_message = disabledMessage(r.ok ? "" : r.error);
  }
  const { error: upErr } = await db.from("lead_searches").update(update).eq("id", s.id);
  if (upErr) console.error("[lead-search-recurring] update:", s.id, upErr.message);

  if (!r.ok) {
    console.warn("[lead-search-recurring] falhou:", s.id, r.error);
    return { id: s.id, ok: false, error: r.error, failures: outcome.failures, disabled: outcome.disable };
  }

  const tasks = await createTasks(db, s, r.new_leads, finishedAt.toISOString());
  return { id: s.id, ok: true, new: r.contacts_new, tasks, excluded: r.report.excluded || 0, already_seen: r.report.already_seen || 0 };
}

async function createTasks(db: Db, s: SearchRow, leads: Parameters<typeof tasksForNewLeads>[0], nowIso: string): Promise<number> {
  if (!leads.length) return 0;
  const ids = leads.map((l) => l.id);
  const owners = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await db.from("contacts").select("id, owner_id").in("id", ids.slice(i, i + 100));
    for (const c of (data || []) as Array<{ id: string; owner_id: string | null }>) owners.set(c.id, c.owner_id);
  }
  const rows = tasksForNewLeads(leads, s.name, nowIso, (id) => owners.get(id) || null, searchOwnerOf(s.config));
  if (!rows.length) return 0;
  const { error } = await db.from("sdr_tasks").insert(rows);
  if (error) {
    console.error("[lead-search-recurring] sdr_tasks:", s.id, error.message);
    return 0;
  }
  return rows.length;
}
