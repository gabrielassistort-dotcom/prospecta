// Tipo do mesmo módulo do createClient: o SupabaseClient de "npm:" é outra classe e não aceita o cliente do esm.sh.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { inactivityAction, STALE_TASK_PREFIX, staleTaskBody, staleTaskTitle } from "./inactivity.ts";


/**
 * followup-enroller
 *
 * Enrolls contacts into active follow-up sequences based on triggers.
 * Called periodically (cron) or after specific events (campaign sent, deal lost, etc.).
 *
 * Supported triggers:
 * - no_reply + campanha: destinatários da campanha que não responderam em X horas
 * - no_reply + fluxo: execuções do fluxo paradas em espera há X horas
 * - no_reply sem campanha nem fluxo: quem foi abordado no 1 a 1 (Compor grava conversation_messages
 *   com source='abordagem'), com first_outbound_at há mais de X horas e sem first_reply_at
 * - deal_lost: deals marked as lost
 * - pipeline_inactivity: deals inactive for X hours. Lead em negociação (respondeu, qualificado, reunião, venda)
 *   não entra na cadência: o dono ganha uma tarefa "Negócio parado há X: retome a conversa" (sem repetir a aberta).
 * - keyword_reply: (handled in flow-webhook, not here)
 */

function phoneBRVariants(p: string): string[] {
  const variantSet = new Set<string>();
  variantSet.add(p);

  // If starts with 55, also add without country code
  if (p.startsWith("55") && p.length >= 12) {
    const withoutCC = p.substring(2); // e.g. 51981946452
    variantSet.add(withoutCC);

    const ddd = p.substring(2, 4);
    const localNumber = p.substring(4);
    if (localNumber.length === 8) {
      variantSet.add(`55${ddd}9${localNumber}`);
      variantSet.add(`${ddd}9${localNumber}`);
    } else if (localNumber.length === 9 && localNumber.startsWith("9")) {
      variantSet.add(`55${ddd}${localNumber.substring(1)}`);
      variantSet.add(`${ddd}${localNumber.substring(1)}`);
    }
  }
  // If doesn't start with 55, also add with country code
  else if (!p.startsWith("55") && p.length >= 10) {
    variantSet.add(`55${p}`);
    const ddd = p.substring(0, 2);
    const localNumber = p.substring(2);
    if (localNumber.length === 8) {
      variantSet.add(`${ddd}9${localNumber}`);
      variantSet.add(`55${ddd}9${localNumber}`);
    } else if (localNumber.length === 9 && localNumber.startsWith("9")) {
      variantSet.add(`${ddd}${localNumber.substring(1)}`);
      variantSet.add(`55${ddd}${localNumber.substring(1)}`);
    }
  }

  return Array.from(variantSet);
}

function normalizeBrazilianPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) return null;
  if (digits.length === 10) {
    const ddd = digits.slice(0, 2);
    const number = digits.slice(2);
    const firstDigit = parseInt(number[0], 10);
    if (firstDigit >= 6) digits = ddd + "9" + number;
  }
  return "55" + digits;
}

// O PostgREST corta em 1.000 linhas sem erro: toda lista que pode crescer é lida em páginas.
const PAGE = 1000;
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

const DO_NOT_ENROLL = "(optout,perdido)";

// followup_sequences.filters / trigger_config / send_window: JSON livre, só os campos lidos aqui.
interface SequenceFilters {
  include_tags?: string[];
  exclude_tags?: string[];
}

interface TriggerConfig {
  delay_hours?: number;
  lookback_days?: number | string;
  inactivity_hours?: number;
}

interface SendWindowConfig {
  days?: boolean[];
  start?: string;
  end?: string;
}

type TriggerData = Record<string, unknown>;

// Contatos abordados no 1 a 1 que não responderam. Volta só quem tem saída com source='abordagem'.
async function approachedWithoutReply(
  supabase: SupabaseClient,
  cutoffTime: string,
  sinceTime: string,
): Promise<Array<{ id: string; tags: string[] | null; first_outbound_at: string }>> {
  const candidates = await fetchAll<{ id: string; tags: string[] | null; first_outbound_at: string }>((from, to) =>
    supabase.from("contacts").select("id, tags, first_outbound_at")
      .is("first_reply_at", null)
      .lte("first_outbound_at", cutoffTime)
      .gte("first_outbound_at", sinceTime)
      .eq("is_blacklisted", false)
      .not("status", "in", DO_NOT_ENROLL)
      .order("id", { ascending: true })
      .range(from, to)
  );
  const approached = new Set<string>();
  for (let i = 0; i < candidates.length; i += 200) {
    const ids = candidates.slice(i, i + 200).map((c) => c.id);
    const rows = await fetchAll<{ contact_id: string }>((from, to) =>
      supabase.from("conversation_messages").select("contact_id")
        .eq("direction", "outbound").eq("source", "abordagem").neq("status", "failed")
        .in("contact_id", ids).order("id", { ascending: true }).range(from, to)
    );
    for (const r of rows) approached.add(r.contact_id);
  }
  return candidates.filter((c) => approached.has(c.id));
}

function passesTagFilters(tags: string[] | null | undefined, filters: SequenceFilters): boolean {
  const t = tags || [];
  if (filters.include_tags?.length && !filters.include_tags.some((x: string) => t.includes(x))) return false;
  if (filters.exclude_tags?.length && filters.exclude_tags.some((x: string) => t.includes(x))) return false;
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions). A chave pública sozinha não passa.
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) {
    return new Response(JSON.stringify({ success: false, error: gate.message }), { status: gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Get all active sequences
    const { data: sequences, error: seqErr } = await supabase
      .from("followup_sequences")
      .select("*")
      .eq("status", "active");

    if (seqErr) throw seqErr;
    if (!sequences || sequences.length === 0) {
      return new Response(
        JSON.stringify({ ok: true, enrolled: 0, message: "No active sequences" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let totalEnrolled = 0;
    let totalStaleTasks = 0;
    // Quem respondeu sai da cadência para sempre: o vendedor assume a conversa.
    // Matrícula antiga "pausada por resposta" (do modo pausar e retomar, que não existe mais) é encerrada aqui.
    const { data: closedPaused, error: pausedErr } = await supabase
      .from("followup_enrollments")
      .update({ status: "replied", completed_at: new Date().toISOString() })
      .eq("status", "paused_by_reply")
      .select("id");
    if (pausedErr) console.warn("[followup-enroller] Falha ao encerrar matrículas pausadas por resposta:", pausedErr.message);
    const totalClosedPaused = closedPaused?.length || 0;

    for (const seq of sequences) {
      const triggerType = seq.trigger_type;
      const triggerConfig = (seq.trigger_config || {}) as TriggerConfig;
      const filters = (seq.filters || {}) as SequenceFilters;
      const delayHours = triggerConfig.delay_hours || 24;

      const cutoffTime = new Date(Date.now() - delayHours * 60 * 60 * 1000).toISOString();

      // Get existing enrollments for this sequence to avoid duplicates
      // Quem já passou pela sequência (em qualquer desfecho: respondeu, cancelado, expirado) não entra de novo.
      const existingEnrollments = await fetchAll<{ contact_id: string }>((from, to) =>
        supabase.from("followup_enrollments").select("contact_id").eq("sequence_id", seq.id)
          .order("id", { ascending: true }).range(from, to)
      );

      const enrolledContactIds = new Set(
        (existingEnrollments || []).map((e) => e.contact_id)
      );

      const contactsToEnroll: Array<{ contact_id: string; trigger_data: TriggerData }> = [];

      // ── NO REPLY trigger (flow-based: waiting executions) ──
      if (triggerType === "no_reply" && seq.flow_id && !seq.campaign_id) {
        const { data: waitingExecs } = await supabase
          .from("flow_executions")
          .select("id, contact_id, started_at, variables")
          .eq("flow_id", seq.flow_id)
          .eq("status", "waiting");

        console.log(`[followup-enroller] Flow "${seq.name}": found ${waitingExecs?.length || 0} waiting execs, cutoff=${cutoffTime}`);

        if (waitingExecs && waitingExecs.length > 0) {
          for (const exec of waitingExecs) {
            const vars = (exec.variables || {}) as Record<string, unknown>;
            const waitingSince = vars._waiting_since || exec.started_at;
            const waitingTime = new Date(waitingSince).getTime();

            console.log(`[followup-enroller] Exec ${exec.id}: contact_id=${exec.contact_id}, phone=${vars.phone}, waitingSince=${waitingSince}, cutoff=${cutoffTime}, old_enough=${waitingTime <= new Date(cutoffTime).getTime()}`);

            if (waitingTime > new Date(cutoffTime).getTime()) continue; // Not old enough

            // Resolve contact_id: use exec.contact_id or look up by phone from variables
            let contactId = exec.contact_id as string | null;
            if (!contactId && vars.phone) {
              const phone = String(vars.phone);
              const normalized = normalizeBrazilianPhone(phone);
              const variants = normalized ? phoneBRVariants(normalized) : [phone];
              console.log(`[followup-enroller] Looking up contact for phone ${phone}, variants: ${JSON.stringify(variants)}`);
              
              // Try each variant
              for (const pv of variants) {
                const { data: contactMatch } = await supabase
                  .from("contacts")
                  .select("id")
                  .eq("phone", pv)
                  .limit(1)
                  .maybeSingle();
                if (contactMatch) {
                  contactId = contactMatch.id;
                  console.log(`[followup-enroller] Resolved phone variant ${pv} -> contact ${contactId}`);
                  break;
                }
              }
              if (!contactId) {
                console.log(`[followup-enroller] No contact found for any variant of ${phone}, skipping`);
                continue;
              }
            }
            if (!contactId || enrolledContactIds.has(contactId)) continue;

            // Apply tag filters if configured
            if (filters.include_tags?.length || filters.exclude_tags?.length) {
              const { data: contact } = await supabase
                .from("contacts")
                .select("tags")
                .eq("id", contactId)
                .single();

              if (contact) {
                const contactTags = contact.tags || [];
                if (filters.include_tags?.length) {
                  const hasRequired = filters.include_tags.some((t: string) => contactTags.includes(t));
                  if (!hasRequired) continue;
                }
                if (filters.exclude_tags?.length) {
                  const hasExcluded = filters.exclude_tags.some((t: string) => contactTags.includes(t));
                  if (hasExcluded) continue;
                }
              }
            }

            contactsToEnroll.push({
              contact_id: contactId,
              trigger_data: {
                flow_id: seq.flow_id,
                execution_id: exec.id,
                waiting_since: waitingSince,
              },
            });
            enrolledContactIds.add(contactId);
          }
        }

        console.log(`[followup-enroller] Flow waiting check for "${seq.name}": found ${contactsToEnroll.length} contacts`);
      }

      // ── NO REPLY trigger (campaign-based) ──
      else if (triggerType === "no_reply" && seq.campaign_id) {
        // Find campaign recipients who were sent but haven't had any reply
        const { data: recipients } = await supabase
          .from("broadcast_recipients")
          .select("phone_number, sent_at")
          .eq("campaign_id", seq.campaign_id)
          .eq("status", "sent")
          .lt("sent_at", cutoffTime);

        if (recipients && recipients.length > 0) {
          for (const r of recipients) {
            const normalized = normalizeBrazilianPhone(r.phone_number);
            if (!normalized) continue;

            const variants = phoneBRVariants(normalized);

            // Find contact by phone variants
            let contactId: string | null = null;
            for (const pv of variants) {
              const { data: contact } = await supabase
                .from("contacts")
                .select("id, tags")
                .eq("phone", pv)
                .limit(1)
                .maybeSingle();

              if (contact?.id) {
                contactId = contact.id;

                // Apply tag filters
                if (filters.include_tags?.length) {
                  const contactTags = contact.tags || [];
                  const hasRequired = filters.include_tags.some((t: string) =>
                    contactTags.includes(t)
                  );
                  if (!hasRequired) {
                    contactId = null;
                    continue;
                  }
                }
                if (filters.exclude_tags?.length) {
                  const contactTags = contact.tags || [];
                  const hasExcluded = filters.exclude_tags.some((t: string) =>
                    contactTags.includes(t)
                  );
                  if (hasExcluded) {
                    contactId = null;
                    continue;
                  }
                }
                break;
              }
            }

            if (contactId && !enrolledContactIds.has(contactId)) {
              // Check if contact has replied (look for conversation_messages first, then flow executions)
              const hasReplied = await checkIfReplied(supabase, variants, contactId);
              if (!hasReplied) {
                contactsToEnroll.push({
                  contact_id: contactId,
                  trigger_data: {
                    campaign_id: seq.campaign_id,
                    phone: normalized,
                    sent_at: r.sent_at,
                  },
                });
                enrolledContactIds.add(contactId);
              }
            }
          }
        }
      }

      // ── NO REPLY trigger (abordagem 1 a 1) ──
      else if (triggerType === "no_reply" && !seq.flow_id && !seq.campaign_id) {
        // Só olha abordagens recentes: o padrão é a validade da sequência (mínimo 14 dias).
        const lookbackDays = Number(triggerConfig.lookback_days) || Math.max(Number(seq.ttl_days) || 30, 14);
        const sinceTime = new Date(Date.now() - lookbackDays * 86_400_000).toISOString();
        const approached = await approachedWithoutReply(supabase, cutoffTime, sinceTime);
        for (const c of approached) {
          if (enrolledContactIds.has(c.id) || !passesTagFilters(c.tags, filters)) continue;
          contactsToEnroll.push({ contact_id: c.id, trigger_data: { source: "abordagem", first_outbound_at: c.first_outbound_at } });
          enrolledContactIds.add(c.id);
        }
        console.log(`[followup-enroller] Abordagem 1 a 1 em "${seq.name}": ${contactsToEnroll.length} sem resposta há ${delayHours}h`);
      }

      // ── DEAL LOST trigger ──
      else if (triggerType === "deal_lost") {
        const { data: lostDeals } = await supabase
          .from("deals")
          .select("id, contact_phone, contact_name, title, lost_at, lost_reason")
          .not("lost_at", "is", null)
          .gt("lost_at", cutoffTime);

        if (lostDeals) {
          for (const deal of lostDeals) {
            if (!deal.contact_phone) continue;
            const normalized = normalizeBrazilianPhone(deal.contact_phone);
            if (!normalized) continue;
            const variants = phoneBRVariants(normalized);

            let contactId: string | null = null;
            for (const pv of variants) {
              const { data: contact } = await supabase
                .from("contacts")
                .select("id")
                .eq("phone", pv)
                .limit(1)
                .maybeSingle();
              if (contact?.id) { contactId = contact.id; break; }
            }

            if (contactId && !enrolledContactIds.has(contactId)) {
              contactsToEnroll.push({
                contact_id: contactId,
                trigger_data: {
                  deal_id: deal.id,
                  deal_title: deal.title,
                  phone: normalized,
                  lost_reason: deal.lost_reason,
                },
              });
              enrolledContactIds.add(contactId);
            }
          }
        }
      }

      // ── PIPELINE INACTIVITY trigger ──
      else if (triggerType === "pipeline_inactivity") {
        const inactivityHours = triggerConfig.inactivity_hours || delayHours;
        const inactivityCutoff = new Date(
          Date.now() - inactivityHours * 60 * 60 * 1000
        ).toISOString();

        const { data: staleDeals, error: dealsErr } = await supabase
          .from("deals")
          .select("id, contact_id, contact_phone, contact_name, title, company, updated_at")
          .is("lost_at", null)
          .is("won_at", null)
          .lt("updated_at", inactivityCutoff);
        if (dealsErr) console.error(`[followup-enroller] Falha ao ler negócios parados de "${seq.name}":`, dealsErr.message);

        for (const deal of staleDeals || []) {
          const contact = await dealContact(supabase, deal);
          if (!contact) continue;
          const normalized = deal.contact_phone ? normalizeBrazilianPhone(deal.contact_phone) : null;

          // Em negociação: tarefa para o dono em vez de cadência automática.
          if (inactivityAction(contact.status) === "task") {
            if (await createStaleTask(supabase, deal, contact)) totalStaleTasks++;
            continue;
          }

          if (!enrolledContactIds.has(contact.id)) {
            contactsToEnroll.push({
              contact_id: contact.id,
              trigger_data: {
                deal_id: deal.id,
                deal_title: deal.title,
                phone: normalized,
                last_activity: deal.updated_at,
              },
            });
            enrolledContactIds.add(contact.id);
          }
        }
      }

      // ── Batch enroll ──
      if (contactsToEnroll.length > 0) {
        // Calculate first send time
        const sendWindow = (seq.send_window || {}) as SendWindowConfig;
        const nextSendAt = calculateNextSendTime(sendWindow, seq.timezone || "America/Sao_Paulo");

        const enrollments = contactsToEnroll.map((c) => ({
          sequence_id: seq.id,
          contact_id: c.contact_id,
          current_step: 0,
          status: "active",
          next_send_at: nextSendAt,
          trigger_data: c.trigger_data,
          variables: {},
        }));

        const BATCH = 200;
        for (let i = 0; i < enrollments.length; i += BATCH) {
          const batch = enrollments.slice(i, i + BATCH);
          const { error: insertErr } = await supabase
            .from("followup_enrollments")
            .insert(batch);
          if (insertErr) {
            console.error(
              `[followup-enroller] Error enrolling batch for seq ${seq.id}:`,
              insertErr
            );
          }
        }

        totalEnrolled += contactsToEnroll.length;
        console.log(
          `[followup-enroller] Enrolled ${contactsToEnroll.length} contacts into "${seq.name}"`
        );
      }
    }

    return new Response(
      JSON.stringify({ ok: true, enrolled: totalEnrolled, stale_deal_tasks: totalStaleTasks, closed_paused_by_reply: totalClosedPaused }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("[followup-enroller] Error:", error);
    return new Response(
      JSON.stringify({ error: (error as { message?: string }).message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

interface StaleContact { id: string; status: string | null; owner_id: string | null; name: string | null }

// Contato do negócio: deals.contact_id quando existe; senão pelo telefone (com e sem o 9º dígito).
async function dealContact(supabase: SupabaseClient, deal: { contact_id?: string | null; contact_phone?: string | null }): Promise<StaleContact | null> {
  const cols = "id, status, owner_id, name";
  if (deal.contact_id) {
    const { data } = await supabase.from("contacts").select(cols).eq("id", deal.contact_id).maybeSingle();
    if (data?.id) return data as StaleContact;
  }
  if (!deal.contact_phone) return null;
  const normalized = normalizeBrazilianPhone(deal.contact_phone);
  if (!normalized) return null;
  const { data } = await supabase.from("contacts").select(cols).in("phone", phoneBRVariants(normalized)).limit(1).maybeSingle();
  return (data as StaleContact) || null;
}

// Uma tarefa aberta "Negócio parado" por contato: a próxima rodada do cron não empilha outra igual.
async function createStaleTask(
  supabase: SupabaseClient,
  deal: { id: string; title?: string | null; company?: string | null; updated_at?: string | null },
  contact: StaleContact,
): Promise<boolean> {
  const { count, error: dupErr } = await supabase.from("sdr_tasks").select("id", { count: "exact", head: true })
    .eq("contact_id", contact.id).eq("status", "open").eq("type", "custom").like("title", `${STALE_TASK_PREFIX}%`);
  if (dupErr) {
    console.error("[followup-enroller] Falha ao conferir tarefa de negócio parado:", dupErr.message);
    return false;
  }
  if ((count || 0) > 0) return false;
  const { error } = await supabase.from("sdr_tasks").insert({
    contact_id: contact.id,
    type: "custom",
    title: staleTaskTitle(deal.updated_at),
    body: staleTaskBody(deal, contact.name),
    due_at: new Date().toISOString(),
    owner_id: contact.owner_id || null,
  });
  if (error) {
    console.error("[followup-enroller] Falha ao criar tarefa de negócio parado:", error.message);
    return false;
  }
  return true;
}

async function checkIfReplied(
  supabase: SupabaseClient,
  phoneVariants: string[],
  contactId?: string
): Promise<boolean> {
  // Primary: check conversation_messages (indexed, reliable)
  if (contactId) {
    const { count } = await supabase
      .from("conversation_messages")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId)
      .eq("direction", "inbound");

    if ((count || 0) > 0) return true;
  }

  // Fallback: check flow_executions (legacy, for transition period)
  // Filtra pelo telefone no banco: as 100 primeiras execuções quaisquer deixavam de fora quem respondeu.
  const { data: executions } = await supabase
    .from("flow_executions")
    .select("id, variables")
    .in("status", ["in_progress", "completed", "waiting"])
    .in("variables->>phone", phoneVariants)
    .limit(100);

  if (!executions) return false;

  return executions.some((e: { variables: unknown }) =>
    phoneVariants.includes((e.variables as { phone?: string } | null)?.phone as string)
  );
}

function getLocalDate(timezone: string): Date {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value || "0";
  return new Date(
    parseInt(get("year")), parseInt(get("month")) - 1, parseInt(get("day")),
    parseInt(get("hour")), parseInt(get("minute")), parseInt(get("second"))
  );
}

function calculateNextSendTime(
  sendWindow: SendWindowConfig,
  timezone?: string
): string {
  const now = timezone ? getLocalDate(timezone) : new Date();
  const realNow = new Date();
  const offsetMs = realNow.getTime() - now.getTime();
  const days = sendWindow.days as boolean[] | undefined;
  const startStr = sendWindow.start || "08:00";
  const endStr = sendWindow.end || "18:00";

  const [startH, startM] = startStr.split(":").map(Number);
  const [endH, endM] = endStr.split(":").map(Number);

  // Try next 7 days to find a valid window
  for (let offset = 0; offset < 7; offset++) {
    const candidate = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
    const dayIndex = (candidate.getDay() + 6) % 7; // Mon=0, Sun=6

    if (days && !days[dayIndex]) continue;

    // Check if within time window
    if (offset === 0) {
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const startMinutes = startH * 60 + startM;
      const endMinutes = endH * 60 + endM;

      if (currentMinutes >= startMinutes && currentMinutes < endMinutes) {
        return realNow.toISOString(); // Now is fine
      }
      if (currentMinutes < startMinutes) {
        candidate.setHours(startH, startM, 0, 0);
        return new Date(candidate.getTime() + offsetMs).toISOString();
      }
      // Past end time, try next day
      continue;
    }

    candidate.setHours(startH, startM, 0, 0);
    return new Date(candidate.getTime() + offsetMs).toISOString();
  }

  // Fallback: next day at start time
  const fallback = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  fallback.setHours(startH, startM, 0, 0);
  return new Date(fallback.getTime() + offsetMs).toISOString();
}
