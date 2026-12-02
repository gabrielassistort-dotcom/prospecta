import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BLOCK_LABEL, checkRecipient, defersToNextDay, RESERVATION_LABEL, type BlockReason } from "../_shared/compliance.ts";
import {
  contactEmail,
  EMAIL_CONTACT_COLUMNS,
  EMAIL_SKIP_LABEL,
  EmailSetupError,
  loadSender,
  PERSON_BLOCKS,
  sendEmailToContact,
  type Audience,
  type EmailContact,
  type EmailSkipReason,
  type Sender,
} from "../_shared/email.ts";
import {
  asChannel,
  B2C_MANUAL_TITLE,
  b2cManualChannel,
  contactVars,
  decideStep,
  fillTemplate,
  followupSystemPrompt,
  isMobileBR,
  scheduleNext,
  startOfLocalDay,
  TASK_DEFAULT_TITLE,
  taskBody,
  taskTypeFor,
  type SendWindow,
  type StepChannel,
} from "../_shared/followup_schedule.ts";
import { aiCallCost, logUsage } from "../_shared/usage.ts";

/**
 * followup-processor
 *
 * Roda a cadência multicanal: para cada matrícula vencida (next_send_at <= agora) executa o passo atual
 * pelo canal do passo e agenda o próximo.
 * - WhatsApp: send-evolution-message (com contact_id; ele confere supressão e teto do número).
 * - E-mail: _shared/email.ts (supressão, verificação, teto diário, List-Unsubscribe).
 * - LinkedIn, ligação e Instagram: tarefa em sdr_tasks com a mensagem pronta e o atalho.
 * Regras antes de qualquer passo: contato barrado → matrícula cancelada; fora da janela → espera;
 * no máximo 1 toque automático por dia por lead; outro decisor da mesma empresa tocado hoje → amanhã.
 *
 * Chamado pelo cron (service role) ou pelo botão "Executar agora". index.ts faz o portão e chama runDue;
 * banco e relógio são injetados para o teste rodar a cadência real de ponta a ponta (processor_test.ts).
 */

const BATCH = 50;
// A function morre perto de 150 s: depois de 100 s não começa matrícula nova (as que sobram vão na próxima rodada).
const TIME_BUDGET_MS = 100_000;
const AI_TIMEOUT_MS = 30_000;
const MAX_STEP_ERRORS = 3;
const RETRY_LATER_MS = 60 * 60 * 1000;
// audience já vem em EMAIL_CONTACT_COLUMNS.
const CONTACT_COLUMNS = `${EMAIL_CONTACT_COLUMNS}, name, tags, owner_id, whatsapp_valid, last_outbound_at, legal_basis`;

type Db = SupabaseClient;

// Linhas que a cadência lê (só os campos usados aqui).
interface Sequence {
  id: string;
  name?: string | null;
  status: string;
  ttl_days?: number | null;
  max_attempts?: number | null;
  timezone?: string | null;
  send_window?: SendWindow | null;
  trigger_config?: { audience?: Audience } | null;
  post_actions?: { on_convert?: string; on_no_reply?: string; tag_name?: string } | null;
}

interface Enrollment {
  id: string;
  contact_id: string;
  current_step: number;
  enrolled_at: string;
  variables?: Record<string, unknown> | null;
  trigger_data?: { deal_id?: string } | null;
  followup_sequences?: Sequence | null;
}

interface Step {
  id: string;
  position: number;
  channel?: string | null;
  instance_id?: string | null;
  content_type?: string | null;
  media_urls?: string[] | null;
  subject?: string | null;
  content?: string | null;
  delay_value?: number | null;
  delay_unit?: string | null;
  delay_type?: string | null;
}

interface FollowupContact extends EmailContact {
  name?: string | null;
  tags?: string[] | null;
  owner_id?: string | null;
  whatsapp_valid?: boolean | null;
  last_outbound_at?: string | null;
  legal_basis?: string | null;
}

// Resposta do send-evolution-message.
interface SendResponse {
  success?: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  retryable?: boolean;
  messageId?: string | null;
  row_id?: string | null;
  persisted?: boolean;
}

interface Ctx {
  db: Db;
  now: Date;
  /** Relógio de parede (new Date() em produção). */
  clock: () => Date;
  senderCache: { value?: Sender; error?: string };
}

export interface RunOptions {
  /** Relógio injetável (teste). Padrão: o relógio real. */
  clock?: () => Date;
  /** Pausa entre matrículas processadas (padrão 500 ms; o teste usa 0). */
  pauseMs?: number;
}

type Outcome = "processed" | "waiting" | "closed" | "error";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Uma rodada: processa as matrículas vencidas (next_send_at <= agora), no máximo BATCH, dentro do orçamento de tempo.
export async function runDue(db: Db, opts: RunOptions = {}): Promise<Record<string, unknown>> {
  const clock = opts.clock ?? (() => new Date());
  const pauseMs = opts.pauseMs ?? 500;
  const now = clock();
  const { data: due, error } = await db
    .from("followup_enrollments")
    .select("*, followup_sequences!inner(*)")
    .eq("status", "active")
    .lte("next_send_at", now.toISOString())
    .order("next_send_at", { ascending: true })
    .limit(BATCH);
  if (error) throw error;
  if (!due?.length) return { ok: true, processed: 0, message: "Nenhuma matrícula vencida" };

  const ctx: Ctx = { db, now, clock, senderCache: {} };
  const tally: Record<Outcome, number> = { processed: 0, waiting: 0, closed: 0, error: 0 };
  const started = Date.now();
  let deferred = 0;
  for (const enrollment of due as Enrollment[]) {
    if (Date.now() - started > TIME_BUDGET_MS) { deferred = due.length - (tally.processed + tally.waiting + tally.closed + tally.error); break; }
    try {
      const outcome = await processEnrollment(ctx, enrollment);
      tally[outcome]++;
      if (outcome === "processed" && pauseMs > 0) await delay(pauseMs);
    } catch (err) {
      console.error(`[followup-processor] matrícula ${enrollment.id}:`, err);
      tally.error++;
    }
  }
  return { ok: true, ...tally, errors: tally.error, total: due.length, deferred_to_next_run: deferred };
}

// ── Uma matrícula ──

async function processEnrollment(ctx: Ctx, enrollment: Enrollment): Promise<Outcome> {
  const { db, now } = ctx;
  const seq = enrollment.followup_sequences;
  if (!seq || seq.status !== "active") {
    await updateEnrollment(db, enrollment.id, { status: "paused" });
    return "closed";
  }
  const pre = await preflight(ctx, enrollment, seq);
  if (pre) return pre;

  const { data: stepRows } = await db.from("followup_steps").select("*").eq("sequence_id", seq.id).order("position", { ascending: true });
  const steps = (stepRows || []) as Step[];
  const step = steps.find((s) => s.position === enrollment.current_step);
  if (!step) {
    await finish(db, seq, enrollment, "completed", "no_reply", undefined, ctx.clock());
    return "closed";
  }

  const { data: contactRow } = await db.from("contacts").select(CONTACT_COLUMNS).eq("id", enrollment.contact_id).maybeSingle();
  const contact = contactRow as FollowupContact | null;
  if (!contact) {
    await updateEnrollment(db, enrollment.id, { status: "failed" });
    return "closed";
  }

  if (await handleReply(db, seq, enrollment, ctx.clock)) return "closed";

  // B2C sem consentimento que ainda não respondeu: o passo de WhatsApp vira tarefa manual (não sai automático).
  const stepChannel = asChannel(step.channel);
  const manual = b2cManualChannel(stepChannel, contact);
  const channel: StepChannel = manual ?? stepChannel;
  const blocked = await personBlock(db, contact, channel);
  if (blocked) {
    await updateEnrollment(db, enrollment.id, { status: "cancelled", completed_at: now.toISOString() });
    await log(db, enrollment, "cancelled", `Contato barrado: ${BLOCK_LABEL[blocked]}`);
    return "closed";
  }

  const tz = seq.timezone || "America/Sao_Paulo";
  const window = (seq.send_window || {}) as SendWindow;
  const decision = decideStep({
    channel, now, tz, window,
    lastOutboundAt: contact.last_outbound_at,
    accountTouchedToday: await accountTouchedToday(db, contact, tz, now),
  });
  if (decision.action === "wait") {
    await updateEnrollment(db, enrollment.id, { next_send_at: decision.until.toISOString() });
    if (decision.reason !== "fora_da_janela") await log(db, enrollment, "postponed", WAIT_LABEL[decision.reason]);
    return "waiting";
  }

  const result = await runStep(ctx, seq, enrollment, step, contact, channel, manual);
  return await applyResult(ctx, seq, enrollment, steps, result);
}

const WAIT_LABEL = {
  ja_tocado_hoje: "O lead já recebeu um toque hoje. Passo adiado para o próximo dia útil.",
  colisao_conta: "Outro contato da mesma empresa recebeu toque hoje. Passo adiado para não colidir na conta.",
} as const;

// TTL e máximo de toques. Devolve o desfecho quando a matrícula se encerra aqui.
async function preflight(ctx: Ctx, enrollment: Enrollment, seq: Sequence): Promise<Outcome | null> {
  const { db, now } = ctx;
  const ttlMs = (seq.ttl_days || 30) * 86_400_000;
  if (now.getTime() - new Date(enrollment.enrolled_at).getTime() > ttlMs) {
    await finish(db, seq, enrollment, "expired", "no_reply", `Validade de ${seq.ttl_days} dias vencida`, ctx.clock());
    return "closed";
  }
  const { count } = await db.from("followup_logs").select("id", { count: "exact", head: true })
    .eq("enrollment_id", enrollment.id).in("action", ["sent", "task"]);
  const max = seq.max_attempts || 999;
  if ((count || 0) >= max) {
    await finish(db, seq, enrollment, "completed", "no_reply", `Máximo de ${max} toques atingido`, ctx.clock());
    return "closed";
  }
  return null;
}

// O trigger do banco já encerra a matrícula quando chega resposta. Esta é a rede de segurança.
// Quem respondeu sai da cadência sempre: sequência antiga com outro on_reply_behavior (pausar/reiniciar) conta como 'cancel'.
async function handleReply(db: Db, seq: Sequence, enrollment: Enrollment, clock: () => Date): Promise<boolean> {
  const { count } = await db.from("conversation_messages").select("id", { count: "exact", head: true })
    .eq("contact_id", enrollment.contact_id).eq("direction", "inbound").gt("created_at", enrollment.enrolled_at);
  if (!count) return false;
  await finish(db, seq, enrollment, "replied", "convert", "Contato respondeu: cadência encerrada", clock());
  return true;
}

// Barrado pela pessoa (supressão, opt-out, perdido, bloqueio) cancela tudo; faltar destino só pula o passo.
async function personBlock(db: Db, contact: FollowupContact, channel: StepChannel): Promise<BlockReason | null> {
  const email = contactEmail(contact.custom_fields);
  const checkChannel = channel === "email" || (channel !== "whatsapp" && email && !contact.phone) ? "email" : "whatsapp";
  const res = await checkRecipient(db, contact, checkChannel, { phone: contact.phone || "", email: email || "" });
  if (res.ok || res.reason === "sem_destino") {
    // Sem destino no canal ainda pode estar suprimido pelo outro (telefone x e-mail).
    if (res.reason === "sem_destino" && (contact.phone || email)) {
      const { data } = await db.rpc("is_suppressed", { p_phone: contact.phone || null, p_email: email || null });
      if (data === true) return "suprimido";
    }
    return null;
  }
  return res.reason || "bloqueado";
}

async function accountTouchedToday(db: Db, contact: FollowupContact, tz: string, now: Date): Promise<boolean> {
  if (!contact.company_id) return false;
  const { count } = await db.from("contacts").select("id", { count: "exact", head: true })
    .eq("company_id", contact.company_id).neq("id", contact.id)
    .gte("last_outbound_at", startOfLocalDay(now, tz).toISOString());
  return (count || 0) > 0;
}

// ── Execução do passo ──

type StepResult =
  | { kind: "sent"; messageId?: string | null; detail: string }
  | { kind: "task"; taskId: string | null; detail: string }
  | { kind: "skip_step"; detail: string }
  | { kind: "cancel"; detail: string }
  | { kind: "retry"; until: Date; detail: string }
  | { kind: "error"; detail: string };

async function runStep(
  ctx: Ctx, seq: Sequence, enrollment: Enrollment, step: Step, contact: FollowupContact, channel: StepChannel,
  manual: "instagram_task" | "call_task" | null = null,
): Promise<StepResult> {
  let message: string;
  try {
    // Tarefa manual de B2C pelo WhatsApp: a mensagem continua no tom de WhatsApp (o SDR manda à mão).
    message = await buildMessage(ctx.db, enrollment, step, contact, manual === "call_task" ? "whatsapp" : channel);
  } catch (e) {
    return { kind: "error", detail: `Falha ao gerar a mensagem com IA: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (channel === "whatsapp") return await runWhatsApp(ctx, enrollment, step, contact, message);
  if (channel === "email") return await runEmail(ctx, seq, enrollment, step, contact, message);
  return await runTask(ctx, enrollment, step, contact, channel, message, manual ? B2C_MANUAL_TITLE[manual] : undefined);
}

async function runWhatsApp(ctx: Ctx, enrollment: Enrollment, step: Step, contact: FollowupContact, message: string): Promise<StepResult> {
  const { db, now } = ctx;
  if (!contact.phone || !isMobileBR(contact.phone) || contact.whatsapp_valid === false) {
    return { kind: "skip_step", detail: "Sem celular com WhatsApp: passo de WhatsApp pulado." };
  }
  const instanceId = step.instance_id || await getDefaultInstanceId(db);
  if (!instanceId) return { kind: "error", detail: "Nenhuma instância de WhatsApp conectada." };

  let messageType = "text";
  let mediaUrl: string | undefined;
  if (step.content_type === "media" && step.media_urls?.length) {
    messageType = "image";
    mediaUrl = step.media_urls[0];
  }
  const { data, error } = await db.functions.invoke("send-evolution-message", {
    body: {
      instance_id: instanceId, phone_number: contact.phone, content: message, message_type: messageType,
      media_url: mediaUrl, contact_id: contact.id, source: "followup", source_id: enrollment.id,
    },
  });
  const res = data as SendResponse | null;
  if (res?.skipped) return whatsAppSkip(String(res.reason || ""), now);
  if (error || !res?.success) {
    const detail = error?.message || res?.error || "Falha no envio do WhatsApp";
    // Número desconectado ou Evolution fora não é falha do passo: tenta de novo em 1 h sem gastar tentativa.
    // A porta diz quando vale tentar de novo (`retryable`). O texto só decide quando a chamada à porta em si falhou.
    const transporte = !!error && /connection closed|ECONN|timeout|timed out|50[234]/i.test(error.message || "");
    if (res?.retryable === true || transporte) {
      return { kind: "retry", until: new Date(ctx.clock().getTime() + RETRY_LATER_MS), detail: `WhatsApp indisponível agora (${detail.slice(0, 80)}). Nova tentativa em 1 h.` };
    }
    return { kind: "error", detail };
  }

  // Se o envio já gravou a mensagem (row_id), não duplica.
  if (!res?.row_id && !res?.persisted) {
    const { error: insErr } = await db.from("conversation_messages").insert({
      contact_id: contact.id, direction: "outbound", channel: "whatsapp", content: message, source: "followup",
      source_id: enrollment.id, instance_id: instanceId, message_id: res?.messageId || null, status: "sent",
    });
    if (insErr) console.error("[followup-processor] falha ao gravar a mensagem:", insErr.message);
  }
  return { kind: "sent", messageId: res?.messageId || null, detail: "WhatsApp enviado" };
}

// send-evolution-message barrou: pessoa barrada cancela; teto e janela do número esperam.
function whatsAppSkip(reason: string, now: Date): StepResult {
  if ((PERSON_BLOCKS as string[]).includes(reason)) return { kind: "cancel", detail: `Contato barrado: ${BLOCK_LABEL[reason as BlockReason]}` };
  if (reason === "sem_destino") return { kind: "skip_step", detail: "Sem número de WhatsApp: passo pulado." };
  if (reason === "teto_diario") return { kind: "retry", until: new Date(now.getTime() + 12 * RETRY_LATER_MS), detail: "O número chegou ao teto do dia. Passo vai amanhã." };
  // Número pausado por pedidos de saída: espera (não cancela a pessoa) até o admin despausar ou virar o dia.
  if (defersToNextDay(reason)) return { kind: "retry", until: new Date(now.getTime() + 12 * RETRY_LATER_MS), detail: `${RESERVATION_LABEL.numero_pausado} Passo adiado.` };
  return { kind: "retry", until: new Date(now.getTime() + RETRY_LATER_MS), detail: `WhatsApp barrou o envio (${reason || "sem motivo"}). Nova tentativa em 1 h.` };
}

async function getSender(ctx: Ctx): Promise<Sender | string> {
  if (ctx.senderCache.value) return ctx.senderCache.value;
  if (ctx.senderCache.error) return ctx.senderCache.error;
  try {
    ctx.senderCache.value = await loadSender(ctx.db);
    return ctx.senderCache.value;
  } catch (e) {
    ctx.senderCache.error = e instanceof EmailSetupError ? e.message : `Falha ao carregar o remetente: ${String(e)}`;
    return ctx.senderCache.error;
  }
}

async function runEmail(ctx: Ctx, seq: Sequence, enrollment: Enrollment, step: Step, contact: FollowupContact, message: string): Promise<StepResult> {
  const sender = await getSender(ctx);
  if (typeof sender === "string") return { kind: "retry", until: new Date(ctx.now.getTime() + RETRY_LATER_MS), detail: sender };
  const audience = (seq.trigger_config?.audience as Audience | undefined) ?? null;
  const subject = fillTemplate(String(step.subject || ""), contactVars(contact, enrollment.variables || {}));
  const res = await sendEmailToContact(ctx.db, sender, contact, {
    text: message, subject, source: "followup", sourceId: enrollment.id, origin: "followup", userId: "service", audience,
  });
  if (res.success) return { kind: "sent", messageId: res.email_id, detail: res.verified ? "E-mail enviado" : "E-mail enviado (endereço não verificado)" };
  if (!res.skipped) return { kind: "error", detail: res.error || "Falha no envio do e-mail" };
  const reason = res.reason as EmailSkipReason;
  if (PERSON_BLOCKS.includes(reason)) return { kind: "cancel", detail: `Contato barrado: ${EMAIL_SKIP_LABEL[reason]}` };
  if (reason === "teto_diario") return { kind: "retry", until: new Date(ctx.now.getTime() + 12 * RETRY_LATER_MS), detail: EMAIL_SKIP_LABEL.teto_diario };
  // Falta de configuração (ZeroBounce) não queima o passo: espera alguém conectar ou desligar a exigência.
  if (reason === "sem_verificacao") return { kind: "retry", until: new Date(ctx.now.getTime() + 12 * RETRY_LATER_MS), detail: EMAIL_SKIP_LABEL.sem_verificacao };
  return { kind: "skip_step", detail: `Passo de e-mail pulado: ${EMAIL_SKIP_LABEL[reason]}` };
}

async function runTask(ctx: Ctx, enrollment: Enrollment, step: Step, contact: FollowupContact, channel: StepChannel, message: string, titleOverride?: string): Promise<StepResult> {
  const { db } = ctx;
  const type = taskTypeFor(channel, step.subject)!;
  // Passo de WhatsApp desviado para tarefa: o assunto do passo (vazio no WhatsApp) não serve de título.
  const title = titleOverride || String(step.subject || "").trim() || TASK_DEFAULT_TITLE[type];
  const { data, error } = await db.from("sdr_tasks").insert({
    contact_id: contact.id,
    enrollment_id: enrollment.id,
    step_id: step.id,
    type,
    title: `${title} · ${contact.name || "contato"}`,
    body: taskBody(type, message, contact),
    due_at: ctx.clock().toISOString(),
    owner_id: contact.owner_id || null,
  }).select("id").single();
  if (error) return { kind: "error", detail: `Falha ao criar a tarefa: ${error.message}` };
  return { kind: "task", taskId: data?.id ?? null, detail: `Tarefa criada: ${title}` };
}

// ── Desfecho ──

async function applyResult(ctx: Ctx, seq: Sequence, enrollment: Enrollment, steps: Step[], result: StepResult): Promise<Outcome> {
  const { db, now } = ctx;
  switch (result.kind) {
    case "cancel":
      await updateEnrollment(db, enrollment.id, { status: "cancelled", completed_at: now.toISOString() });
      await log(db, enrollment, "cancelled", result.detail);
      return "closed";
    case "retry":
      await updateEnrollment(db, enrollment.id, { next_send_at: result.until.toISOString() });
      await log(db, enrollment, "postponed", result.detail);
      return "waiting";
    case "error":
      return await stepError(ctx, seq, enrollment, steps, result.detail);
    case "skip_step":
      await log(db, enrollment, "skipped", result.detail);
      await advance(ctx, seq, enrollment, steps);
      return "processed";
    default:
      await log(db, enrollment, result.kind === "task" ? "task" : "sent", result.detail, result.kind === "sent" ? result.messageId : result.taskId);
      await advance(ctx, seq, enrollment, steps);
      return "processed";
  }
}

// Erro tenta de novo na próxima rodada; depois de 3 no mesmo passo, pula o passo para a cadência não travar.
async function stepError(ctx: Ctx, seq: Sequence, enrollment: Enrollment, steps: Step[], detail: string): Promise<Outcome> {
  const { db } = ctx;
  await log(db, enrollment, "error", detail);
  const { count } = await db.from("followup_logs").select("id", { count: "exact", head: true })
    .eq("enrollment_id", enrollment.id).eq("step_position", enrollment.current_step).eq("action", "error");
  if ((count || 0) >= MAX_STEP_ERRORS) {
    await log(db, enrollment, "skipped", `Passo pulado depois de ${MAX_STEP_ERRORS} erros seguidos.`);
    await advance(ctx, seq, enrollment, steps);
  }
  return "error";
}

async function advance(ctx: Ctx, seq: Sequence, enrollment: Enrollment, steps: Step[]): Promise<void> {
  const nextPosition = enrollment.current_step + 1;
  const next = steps.find((s) => s.position === nextPosition);
  if (!next) {
    await finish(ctx.db, seq, { ...enrollment, current_step: nextPosition }, "completed", "no_reply", undefined, ctx.clock());
    return;
  }
  const at = scheduleNext((seq.send_window || {}) as SendWindow, seq.timezone || "America/Sao_Paulo", ctx.now, {
    delay_value: Number(next.delay_value) || 0, delay_unit: String(next.delay_unit || "hours"), delay_type: String(next.delay_type || "fixed"),
  });
  await updateEnrollment(ctx.db, enrollment.id, { current_step: nextPosition, next_send_at: at.toISOString() });
}

async function finish(db: Db, seq: Sequence, enrollment: Enrollment, status: string, post: "convert" | "no_reply", reason?: string, at: Date = new Date()): Promise<void> {
  await updateEnrollment(db, enrollment.id, { status, completed_at: at.toISOString(), current_step: enrollment.current_step });
  if (reason) await log(db, enrollment, status === "replied" ? "replied" : status === "expired" ? "expired" : "max_reached", reason);
  await executePostAction(db, seq, enrollment, post);
}

async function updateEnrollment(db: Db, id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await db.from("followup_enrollments").update(patch).eq("id", id);
  if (error) throw new Error(`Falha ao atualizar a matrícula: ${error.message}`);
}

async function log(db: Db, enrollment: Pick<Enrollment, "id" | "current_step">, action: string, reason: string, messageId?: string | null): Promise<void> {
  const { error } = await db.from("followup_logs").insert({
    enrollment_id: enrollment.id, step_position: enrollment.current_step, action, reason, message_id: messageId ?? null,
  });
  if (error) console.error("[followup-processor] falha ao gravar o log:", error.message);
}

// ── Conteúdo ──

async function buildMessage(db: Db, enrollment: Enrollment, step: Step, contact: FollowupContact, channel: StepChannel): Promise<string> {
  const vars = contactVars(contact, enrollment.variables || {});
  const text = fillTemplate(String(step.content || ""), vars);
  if (step.content_type !== "ai_prompt") return text;
  return await generateWithAi(db, enrollment.contact_id, text, channel, vars);
}

const CHANNEL_RULES: Record<StepChannel, string> = {
  whatsapp: "Canal: WhatsApp. Use APENAS formatação de WhatsApp (*negrito*, _itálico_). Curta e direta.",
  email: "Canal: e-mail. Texto simples, sem Markdown, até 120 palavras, sem assunto e sem assinatura.",
  linkedin_task: "Canal: LinkedIn. Até 280 caracteres, sem formatação; o SDR vai colar no LinkedIn.",
  call_task: "Canal: roteiro de ligação. 3 a 5 frases curtas para o SDR falar, com uma pergunta de abertura.",
  instagram_task: "Canal: DM do Instagram. Até 300 caracteres, tom leve, sem formatação.",
};

async function generateWithAi(db: Db, contactId: string, instructions: string, channel: StepChannel, vars: Record<string, unknown>): Promise<string> {
  const key = Deno.env.get("LOVABLE_API_KEY");
  if (!key) throw new Error("LOVABLE_API_KEY não configurada");
  const { data: history } = await db.from("conversation_messages").select("content, direction, created_at")
    .eq("contact_id", contactId).order("created_at", { ascending: false }).limit(10);
  const messages = ((history || []) as Array<{ content: string | null; direction: string }>).reverse().filter((m) => m.content?.trim())
    .map((m) => ({ role: m.direction === "inbound" ? "user" : "assistant", content: m.content }));
  // Travas contra prova social inventada e gatilho fora das variáveis valem acima do ai_prompt do usuário.
  const system = followupSystemPrompt(CHANNEL_RULES[channel], instructions, vars);
  const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "google/gemini-3-flash-preview", messages: [{ role: "system", content: system }, ...messages], stream: false }),
  });
  if (!resp.ok) throw new Error(`gateway de IA respondeu ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
  const data = await resp.json();
  const cost = aiCallCost(data?.usage);
  const out = String(data.choices?.[0]?.message?.content || "").trim();
  await logUsage(db, { provider: "lovable_ai", operation: `followup_${channel}`, units: cost.tokens, hits: out ? 1 : 0, est_usd: cost.usd, contact_id: contactId });
  if (!out) throw new Error("a IA devolveu texto vazio");
  return out;
}

// ── Apoio ──

// O número oficial (Meta direto ou pela Zernio) fica de fora: o follow-up manda texto livre, que a Meta só aceita nas 24 h depois da resposta.
async function getDefaultInstanceId(db: Db): Promise<string | null> {
  const { data } = await db.from("whatsapp_instances").select("id")
    .eq("is_active", true).eq("status", "connected").eq("is_default", true).neq("provider_type", "official").neq("provider_type", "zernio").limit(1).maybeSingle();
  if (data?.id) return data.id;
  const { data: anyInst } = await db.from("whatsapp_instances").select("id")
    .eq("is_active", true).eq("status", "connected").neq("provider_type", "official").neq("provider_type", "zernio").limit(1).maybeSingle();
  return anyInst?.id || null;
}

async function addTag(db: Db, contactId: string, tag: string): Promise<void> {
  const { data: contact } = await db.from("contacts").select("tags").eq("id", contactId).maybeSingle();
  if (!contact) return;
  const tags: string[] = [...(contact.tags || [])];
  if (tags.includes(tag)) return;
  await db.from("contacts").update({ tags: [...tags, tag], updated_at: new Date().toISOString() }).eq("id", contactId);
}

async function executePostAction(db: Db, seq: Sequence, enrollment: Enrollment, type: "convert" | "no_reply"): Promise<void> {
  const post = seq.post_actions || {};
  const action = type === "convert" ? post.on_convert : post.on_no_reply;
  if (!action || action === "nothing") return;
  try {
    if (action === "tag_cold") await addTag(db, enrollment.contact_id, "frio");
    else if (action === "winback_list") await addTag(db, enrollment.contact_id, "winback");
    else if (action === "add_tag") await addTag(db, enrollment.contact_id, post.tag_name || "follow-up-convertido");
    else if (action === "move_pipeline") await movePipeline(db, enrollment);
    else if (action === "notify") console.log(`[followup-processor] aviso: ${type} do contato ${enrollment.contact_id} em "${seq.name}"`);
  } catch (err) {
    console.error("[followup-processor] erro na ação pós-sequência:", err);
  }
}

async function movePipeline(db: Db, enrollment: Enrollment): Promise<void> {
  const dealId = (enrollment.trigger_data || {}).deal_id;
  if (!dealId) return;
  const { data: stages } = await db.from("pipeline_stages").select("id").eq("is_active", true).order("position", { ascending: true }).limit(1);
  if (stages?.[0]) await db.from("deals").update({ stage_id: stages[0].id, updated_at: new Date().toISOString() }).eq("id", dealId);
}
