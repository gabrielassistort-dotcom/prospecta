import { deliverOnReply } from "../_shared/flowcrm.ts";
import { corsHeaders, serviceClient } from "../_shared/auth.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { detectDataSubjectRequest } from "../_shared/compliance.ts";
import { classifyOptOut } from "../_shared/providers/intent.ts";
import { decideOptOut, handleOptOut } from "./optout.ts";
import { createDataSubjectTask, ensureInboundContact, ensureOpenDeal } from "./inbound.ts";
import { isValidWebhookToken } from "../_shared/webhook_token.ts";
import { nonPersonJid } from "../_shared/evolution_http.ts";

// Telemetria Viver de IA: momento de valor no backend. Nunca quebra a função.
function viaValor(nome: string): Promise<void> {
  try {
    const envio = fetch('https://qrcizipfdygtvxivyqin.supabase.co/functions/v1/coletar', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        v: 1, sdk: 'edge', k: 'prospecta-ai-prospeccao-b2b-b2c', i: Deno.env.get('SUPABASE_URL'), sat: Date.now(),
        ctx: { srv: true, vl: [nome] },
        e: [{ t: 'custom', ts: Date.now(), n: nome }],
      }),
      signal: AbortSignal.timeout(3000),
    }).then((r) => r.body?.cancel(), () => undefined).then(() => undefined, () => undefined);
    const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
    if (rt) { rt.waitUntil(envio); return Promise.resolve(); }
    return envio;
  } catch { return Promise.resolve(); }
}


// Status da Evolution (v2 manda texto, v1 manda número) para o status de conversation_messages.
function mapEvolutionStatus(raw: unknown): "delivered" | "read" | null {
  const s = String(raw ?? "").toUpperCase();
  if (s === "DELIVERY_ACK" || s === "3") return "delivered";
  if (s === "READ" || s === "PLAYED" || s === "4" || s === "5") return "read";
  return null;
}

// Atualiza por message_id, só para frente (lido não volta para entregue).
// Devolve null quando o evento não traz status reconhecido.
async function applyStatusUpdates(supabase: SupabaseClient, data: unknown): Promise<number | null> {
  const items = (Array.isArray(data) ? data : [data || {}]) as StatusEvent[];
  const updates = items
    .map((d) => ({ id: d?.keyId || d?.key?.id || null, status: mapEvolutionStatus(d?.status ?? d?.update?.status) }))
    .filter((u): u is { id: string; status: "delivered" | "read" } => !!u.id && !!u.status);
  if (!updates.length) return null;

  for (const u of updates) {
    const from = u.status === "read" ? ["pending", "sent", "delivered"] : ["pending", "sent"];
    const { error } = await supabase
      .from("conversation_messages")
      .update({ status: u.status })
      .eq("message_id", u.id)
      .eq("direction", "outbound")
      .in("status", from);
    if (error) console.error(`[flow-webhook] status ${u.status} de ${u.id}: ${error.message}`);
  }
  return updates.length;
}

interface FlowExecutionRow {
  id: string;
  current_node_id: string | null;
  variables: Record<string, unknown> | null;
}

interface CampaignJoin { id: string; flow_id: string | null; name: string | null }

interface TriggerConfig {
  trigger_type?: string;
  test_mode?: boolean;
  test_phone?: string;
  filter_keyword?: string;
  keyword?: string;
  match_mode?: string;
}

interface StatusEvent {
  keyId?: string;
  key?: { id?: string };
  status?: unknown;
  update?: { status?: unknown };
}

// Segunda opinião da IA no "não"/"chega" solto: leva a nossa última mensagem como contexto.
// Sem chave ou IA fora: null (não suprime).
async function classifyAmbiguousReply(db: SupabaseClient, text: string, contactId: string | null): Promise<boolean | null> {
  const key = Deno.env.get("LOVABLE_API_KEY");
  if (!key) return null;
  let lastOutbound: string | null = null;
  if (contactId) {
    const { data } = await db.from("conversation_messages").select("content")
      .eq("contact_id", contactId).eq("direction", "outbound").order("created_at", { ascending: false }).limit(1).maybeSingle();
    lastOutbound = (data as { content?: string | null } | null)?.content ?? null;
  }
  return await classifyOptOut(key, text, lastOutbound);
}

// Log não leva telefone inteiro (LGPD): só os 4 últimos dígitos.
const maskPhone = (p: unknown): string => { const d = String(p ?? "").replace(/\D/g, ""); return d ? `***${d.slice(-4)}` : "-"; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = serviceClient();

    // Só a Evolution configurada por nós chama aqui: a URL do webhook leva ?token= (cofre).
    const provided = new URL(req.url).searchParams.get("token") || req.headers.get("x-webhook-token");
    if (!(await isValidWebhookToken(supabase, provided))) {
      return new Response(JSON.stringify({ ok: false, error: "token inválido" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    // Sem conteúdo da conversa no log (dado pessoal): só a forma do evento.
    console.log(`[flow-webhook] event=${body?.event ?? "?"} keys=${Object.keys(body).join(",")}`);

    // Grupo de WhatsApp não é lead: nada de opt-out, fluxo ou confirmação para um @g.us.
    const jid = String(body?.data?.key?.remoteJid || body?.data?.remoteJid || "");
    const naoPessoa = nonPersonJid(jid);
    if (naoPessoa) {
      return new Response(JSON.stringify({ ok: true, ignored: naoPessoa }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Evolution API webhook payload structure
    // The event can come in different formats depending on the Evolution API version
    const event = body.event || (body.apikey ? body.event : null);

    // Entregue/lido de mensagem que nós enviamos: só atualiza o status e sai.
    // Sem status reconhecido, segue o caminho de antes.
    if (event === "messages.update" || event === "MESSAGES_UPDATE") {
      const updated = await applyStatusUpdates(supabase, body.data);
      if (updated !== null) {
        return new Response(JSON.stringify({ ok: true, status_updates: updated }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // We only care about incoming messages
    const isIncomingMessage =
      event === "messages.upsert" ||
      event === "MESSAGES_UPSERT" ||
      event === "messages.update";

    if (!isIncomingMessage) {
      return new Response(JSON.stringify({ ok: true, skipped: true, event }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Evolution API v2 sends data in body.data, which can be an array or object
    const rawData = body.data;
    const messageData = Array.isArray(rawData) ? rawData[0] : (rawData || body);
    
    // Extract message ID for deduplication (Evolution API sends same event multiple times)
    const messageId = messageData.key?.id || messageData.id || "";
    if (!messageId) {
      console.log("[flow-webhook] No message ID found, skipping");
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: "no_message_id" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Extract message content and sender info
    // Evolution v2 uses "lid" format (Linked ID) in remoteJid, real number is in remoteJidAlt
    const remoteJid = messageData.key?.remoteJid || messageData.remoteJid || "";
    const remoteJidAlt = messageData.key?.remoteJidAlt || "";
    const fromMe = messageData.key?.fromMe || false;

    // De novo aqui: quando o evento chega em lista, o filtro do topo não enxerga o remetente.
    const naoPessoaNaLista = nonPersonJid(String(remoteJid));
    if (naoPessoaNaLista) {
      return new Response(JSON.stringify({ ok: true, ignored: naoPessoaNaLista }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Ignore messages sent by us
    if (fromMe) {
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: "fromMe" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Use remoteJidAlt (real number) if remoteJid is in lid format, otherwise use remoteJid
    const effectiveJid = remoteJid.includes("@lid") && remoteJidAlt ? remoteJidAlt : remoteJid;
    
    // Extract phone number (remove @s.whatsapp.net)
    const phone = effectiveJid.replace("@s.whatsapp.net", "").replace("@g.us", "");

    // === DEDUPLICATION: Check if we already processed this message ===
    const { data: existing } = await supabase
      .from("webhook_message_dedup")
      .select("message_id")
      .eq("message_id", messageId)
      .maybeSingle();

    if (existing) {
      console.log(`[flow-webhook] Duplicate message ${messageId}, skipping`);
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: "duplicate" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Mark this message as processed (insert first to win the race)
    const { error: dedupErr } = await supabase
      .from("webhook_message_dedup")
      .insert({ message_id: messageId, phone, flow_id: "00000000-0000-0000-0000-000000000000" });

    if (dedupErr) {
      // If insert fails due to unique constraint, another instance already processed it
      console.log(`[flow-webhook] Dedup insert conflict for ${messageId}, skipping`);
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: "duplicate_race" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Extract text content - handle both nested and flat structures
    const msgObj = messageData.message || {};
    const textContent =
      msgObj.conversation ||
      msgObj.extendedTextMessage?.text ||
      msgObj.imageMessage?.caption ||
      msgObj.videoMessage?.caption ||
      messageData.body ||
      "";

    // Sem o texto da conversa no log (regra do topo): só o id e o tamanho.
    console.log(`[flow-webhook] Parsed - msgId: ${messageId}, chars: ${textContent.length}`);

    // ── PERSIST INBOUND MESSAGE to conversation_messages ──
    // Find contact_id by phone variants (needed for conversation_messages)
    const findContactId = async (phoneVars: string[]): Promise<string | null> => {
      for (const pv of phoneVars) {
        const { data: c } = await supabase
          .from("contacts")
          .select("id")
          .eq("phone", pv)
          .limit(1)
          .maybeSingle();
        if (c?.id) return c.id;
      }
      // A abordagem 1 a 1 pode ter saído por outro número do contato (WhatsApp da bio, celular achado):
      // casa pelo número que a própria mensagem enviada gravou.
      for (const pv of phoneVars) {
        const { data: m } = await supabase
          .from("conversation_messages")
          .select("contact_id")
          .eq("direction", "outbound")
          .eq("metadata->>resolved_phone", pv)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (m?.contact_id) return m.contact_id;
      }
      return null;
    };

    // Brazilian phone normalization: the 9th digit may or may not be present
    const phoneBRVariants = (p: string): string[] => {
      const variants = [p];
      if (p.startsWith("55") && p.length >= 12) {
        const ddd = p.substring(2, 4);
        const localNumber = p.substring(4);
        if (localNumber.length === 8) {
          variants.push(`55${ddd}9${localNumber}`);
        } else if (localNumber.length === 9 && localNumber.startsWith("9")) {
          variants.push(`55${ddd}${localNumber.substring(1)}`);
        }
      }
      return variants;
    };
    const phoneVariants = phoneBRVariants(phone);

    // Instância que recebeu (pelo nome que a Evolution manda): vai na mensagem gravada, no fluxo e na confirmação de saída.
    const instanceName = body.instance?.instanceName || body.instanceName || body.instance || "";
    let resolvedInstanceId: string | null = null;
    if (instanceName) {
      const { data: inst } = await supabase
        .from("whatsapp_instances")
        .select("id")
        .or(`instance_name.eq.${instanceName},instance_id_external.eq.${instanceName}`)
        .limit(1)
        .maybeSingle();
      resolvedInstanceId = inst?.id || null;
    }

    // ── PERSIST INBOUND MESSAGE ──
    // "respondeu", first_reply_at e o fim da cadência são do trigger do banco (conversation_messages_touch_contact).
    let inboundContactId = await findContactId(phoneVariants);
    // Número sem contato: vira lead (source 'inbound', nome do pushName) e a mensagem fica gravada nele.
    // Na lista de exclusão (cliente, concorrente) não vira lead.
    if (!inboundContactId && phone) {
      try {
        const lead = await ensureInboundContact(supabase, phone, messageData.pushName);
        inboundContactId = lead.id;
        if (lead.isNew) console.log(`[flow-webhook] Lead inbound criado: ${lead.id}`);
        if (lead.excluded) console.log("[flow-webhook] Número de empresa na lista de exclusão: lead não criado");
      } catch (e) {
        console.error(`[flow-webhook] ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (inboundContactId) {
      const { error: inboundError } = await supabase.from("conversation_messages").insert({
        contact_id: inboundContactId,
        direction: "inbound",
        channel: "whatsapp",
        content: textContent,
        source: "webhook",
        instance_id: resolvedInstanceId,
        message_id: messageId,
      });
      if (inboundError) console.error(`[flow-webhook] Falha ao gravar a mensagem recebida: ${inboundError.message}`);
      else {
        console.log(`[flow-webhook] Saved inbound message for contact ${inboundContactId}`);
        await viaValor('lead_respondeu');
      }
    }

    // Fluxo esperando resposta deste número (wait_for_reply): "não" ali é resposta de pergunta, não saída.
    const { data: waitingExecs } = await supabase
      .from("flow_executions")
      .select("*")
      .eq("status", "waiting")
      .filter("variables->>_waiting_for", "eq", "reply");
    // Filter by phone variants (handles 9th digit mismatch)
    const matchingWaiting = ((waitingExecs || []) as FlowExecutionRow[]).filter((e) =>
      phoneVariants.includes(String(e.variables?.phone ?? ""))
    );

    // ── PEDIDO DE SAÍDA ("sair", "pare", "não quero"...) ──
    // Frase explícita: regra. Resposta curta ambígua ("não", "chega") fora de fluxo: segunda opinião da IA
    // (8 s; se falhar, não suprime). Confirma uma vez, tira o contato de tudo e NÃO dispara nem retoma fluxo.
    const decision = await decideOptOut({
      text: textContent,
      waitingFlowReply: matchingWaiting.length > 0,
      classify: (t) => classifyAmbiguousReply(supabase, t, inboundContactId),
    });
    if (decision.optOut) {
      const outcome = await handleOptOut(supabase, {
        contactId: inboundContactId, phone, phoneVariants, instanceId: resolvedInstanceId, text: textContent,
      });
      console.log(`[flow-webhook] Opt-out (${decision.via}) de ${maskPhone(phone)}: ${JSON.stringify(outcome)}`);
      return new Response(JSON.stringify({ ok: true, optout: true, via: decision.via, ...outcome }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── PEDIDO DO TITULAR (LGPD): "de onde vocês tiraram meu número?" ──
    // Vira tarefa para o dono do lead com a origem do dado. Nada automático é enviado e nenhum fluxo roda.
    if (inboundContactId && detectDataSubjectRequest(textContent)) {
      let taskId: string | null = null;
      try {
        taskId = await createDataSubjectTask(supabase, inboundContactId, textContent);
      } catch (e) {
        console.error(`[flow-webhook] ${e instanceof Error ? e.message : String(e)}`);
      }
      return new Response(JSON.stringify({ ok: true, data_subject_request: true, task_id: taskId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Negócio nasce na primeira resposta (não no disparo) ──
    if (inboundContactId) {
      try {
        const dealId = await ensureOpenDeal(supabase, inboundContactId, phoneVariants);
        if (dealId) console.log(`[flow-webhook] Negócio criado na resposta: ${dealId}`);
        // Opção "Enviar ao Flow CRM quando o lead responder": vai uma vez só, na primeira resposta.
        await deliverOnReply(supabase, inboundContactId, "whatsapp");
      } catch (e) {
        console.warn(`[flow-webhook] Falha ao criar o negócio da resposta: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const receivedAt = new Date().toISOString();

    // === WAITING EXECUTIONS (wait_for_reply): conferidas acima, antes do opt-out ===
    if (matchingWaiting.length > 0) {
      console.log(`[flow-webhook] Found ${matchingWaiting.length} waiting execution(s) for ${maskPhone(phone)}`);
      const resumed: string[] = [];

      for (const exec of matchingWaiting) {
        const vars = exec.variables || {};
        const defaultNext = typeof vars._default_next === "string" && vars._default_next ? vars._default_next : null;

        // Update execution: set last_message, move to the default next node, resume
        const { _waiting_for, _waiting_node_id, _timeout_at, _default_next, _timeout_next, ...cleanVars } = vars;
        
        // If there's no next node, mark the execution as completed
        const newStatus = defaultNext ? "in_progress" : "completed";
        const updatePayload: Record<string, unknown> = {
          status: newStatus,
          current_node_id: defaultNext || exec.current_node_id,
          variables: { ...cleanVars, last_message: textContent, last_inbound_at: receivedAt },
        };
        if (!defaultNext) {
          updatePayload.completed_at = new Date().toISOString();
        }
        await supabase.from("flow_executions").update(updatePayload).eq("id", exec.id);
        
        console.log(`[flow-webhook] Resumed execution ${exec.id} with status=${newStatus}, next=${defaultNext || "none (completed)"}`);

        await supabase.from("flow_execution_logs").insert({
          execution_id: exec.id,
          node_id: _waiting_node_id || exec.current_node_id,
          action: "reply_received",
          result: { phone, message_preview: textContent.substring(0, 100) },
        });

        // Fire-and-forget: invoke executor to continue
        if (defaultNext) {
          supabase.functions.invoke("flow-executor", {
            body: { execution_id: exec.id },
          }).catch((err: unknown) => console.error(`[flow-webhook] resume error:`, err));
        }

        resumed.push(exec.id);
      }

      return new Response(JSON.stringify({ ok: true, resumed: resumed.length, execution_ids: resumed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // === CAMPAIGN-LINKED FLOWS ===
    console.log(`[flow-webhook] Phone variants for campaign matching: ${phoneVariants.length}`);

    const { data: campaignMatches, error: campaignError } = await supabase
      .from("broadcast_recipients")
      .select("campaign_id, phone_number, broadcast_campaigns!inner(id, flow_id, name)")
      .in("phone_number", phoneVariants)
      .not("broadcast_campaigns.flow_id", "is", null);

    if (campaignError) {
      console.error("[flow-webhook] Campaign query error:", campaignError);
    }
    console.log(`[flow-webhook] Campaign matches found: ${campaignMatches?.length || 0}`);

    const campaignFlowIds = new Set<string>();
    const campaignContext: Record<string, string> = {};
    if (campaignMatches && campaignMatches.length > 0) {
      for (const match of campaignMatches) {
        const joined = (match as { broadcast_campaigns?: CampaignJoin | CampaignJoin[] | null }).broadcast_campaigns;
        const campaign = Array.isArray(joined) ? joined[0] : joined;
        if (campaign?.flow_id) {
          campaignFlowIds.add(campaign.flow_id);
          campaignContext[campaign.flow_id] = campaign.id;
          console.log(`[flow-webhook] Campaign "${campaign.name}" linked to flow ${campaign.flow_id}`);
        }
      }
    }
    console.log(`[flow-webhook] Total campaign-linked flow IDs: ${campaignFlowIds.size}`);

    // Find all active flows
    const { data: flows, error: flowsError } = await supabase
      .from("flows")
      .select("id, trigger_type, trigger_config")
      .eq("status", "active");

    if (flowsError) {
      console.error("[flow-webhook] Error fetching flows:", flowsError);
      throw flowsError;
    }

    if ((!flows || flows.length === 0) && campaignFlowIds.size === 0) {
      return new Response(JSON.stringify({ ok: true, matched: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Find trigger nodes for each flow to check their config
    // Include both active flows AND campaign-linked flows
    const allFlowIds = new Set([
      ...((flows || []) as Array<{ id: string }>).map((f) => f.id),
      ...campaignFlowIds,
    ]);
    const flowIds = Array.from(allFlowIds);

    if (flowIds.length === 0) {
      return new Response(JSON.stringify({ ok: true, matched: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: triggerNodes, error: nodesError } = await supabase
      .from("flow_nodes")
      .select("id, flow_id, config")
      .eq("type", "trigger")
      .in("flow_id", flowIds);

    if (nodesError) {
      console.error("[flow-webhook] Error fetching trigger nodes:", nodesError);
      throw nodesError;
    }

    const matchedExecutions: Array<{ id: string }> = [];

    for (const triggerNode of (triggerNodes || [])) {
      const config = (triggerNode.config || {}) as TriggerConfig;
      const triggerType = config.trigger_type || "message_received";

      let matches = false;

      // === TEST MODE: if enabled, only trigger for the specified phone ===
      const testMode = !!config.test_mode;
      const testPhone = (config.test_phone || "").replace(/\D/g, "");
      if (testMode && testPhone) {
        const cleanPhone = phone.replace(/\D/g, "");
        if (cleanPhone !== testPhone && !cleanPhone.endsWith(testPhone) && !testPhone.endsWith(cleanPhone)) {
          console.log(`[flow-webhook] Test mode: skipping flow ${triggerNode.flow_id} - phone ${maskPhone(phone)} != test phone ${maskPhone(testPhone)}`);
          continue;
        }
      }

      if (triggerType === "message_received") {
        // Match any message, or filter by optional keyword
        const filterKeyword = (config.filter_keyword || "").trim().toLowerCase();
        if (!filterKeyword) {
          matches = true;
        } else {
          matches = textContent.toLowerCase().includes(filterKeyword);
        }
      } else if (triggerType === "keyword") {
        const keyword = (config.keyword || "").trim().toLowerCase();
        const matchMode = config.match_mode || "contains";

        if (keyword) {
          const lowerText = textContent.toLowerCase();
          switch (matchMode) {
            case "exact":
              matches = lowerText === keyword;
              break;
            case "starts_with":
              matches = lowerText.startsWith(keyword);
              break;
            case "contains":
            default:
              matches = lowerText.includes(keyword);
              break;
          }
        }
      }
      // "after_campaign" triggers match if the phone is a recipient of a linked campaign
      else if (triggerType === "after_campaign") {
        matches = campaignFlowIds.has(triggerNode.flow_id);
      }
      // "manual" triggers are not activated by webhook

      if (!matches) continue;

      // Check if contact already has an active execution in this flow for this phone
      const { data: existingExec } = await supabase
        .from("flow_executions")
        .select("id, variables")
        .eq("flow_id", triggerNode.flow_id)
        .in("status", ["waiting", "in_progress"]);

      // Skip if there's already an active execution for this phone in this flow
      const hasActiveForPhone = ((existingExec || []) as FlowExecutionRow[]).some((e) => phoneVariants.includes(String(e.variables?.phone ?? "")));
      if (hasActiveForPhone) {
        console.log(`[flow-webhook] Skipping flow ${triggerNode.flow_id} - already active for ${maskPhone(phone)}`);
        continue;
      }

      // Find contact by phone (try all variants)
      let contactId: string | null = null;
      for (const pv of phoneVariants) {
        const { data: contact } = await supabase
          .from("contacts")
          .select("id")
          .eq("phone", pv)
          .limit(1)
          .maybeSingle();
        if (contact?.id) {
          contactId = contact.id;
          break;
        }
      }

      // Find next node(s) connected to the trigger
      const { data: edges } = await supabase
        .from("flow_edges")
        .select("target_node_id")
        .eq("source_node_id", triggerNode.id)
        .eq("flow_id", triggerNode.flow_id);

      const nextNodeId = edges && edges.length > 0 ? edges[0].target_node_id : null;

      // Create execution
      const { data: execution, error: execError } = await supabase
        .from("flow_executions")
        .insert({
          flow_id: triggerNode.flow_id,
          contact_id: contactId,
          current_node_id: nextNodeId || triggerNode.id,
          status: nextNodeId ? "in_progress" : "waiting",
          variables: {
            phone,
            last_message: textContent,
            instance_name: instanceName,
            instance_id: resolvedInstanceId,
            contact_id: contactId,
            triggered_at: receivedAt,
            // Fluxo responde a quem acabou de escrever: pode sair fora da janela de horário (ver flow-executor).
            last_inbound_at: receivedAt,
            ...(campaignContext[triggerNode.flow_id] ? { campaign_id: campaignContext[triggerNode.flow_id] } : {}),
          },
        })
        .select()
        .single();

      if (execError) {
        console.error("[flow-webhook] Error creating execution:", execError);
        continue;
      }

      // Log the trigger
      await supabase.from("flow_execution_logs").insert({
        execution_id: execution.id,
        node_id: triggerNode.id,
        action: "trigger_activated",
        result: {
          trigger_type: triggerType,
          phone,
          message_preview: textContent.substring(0, 100),
          instance: instanceName,
        },
      });

      matchedExecutions.push(execution);
      console.log(`[flow-webhook] Flow ${triggerNode.flow_id} triggered for ${maskPhone(phone)}, execution ${execution.id}`);

      // Fire-and-forget: invoke the flow executor to process nodes
      if (nextNodeId) {
        supabase.functions.invoke("flow-executor", {
          body: { execution_id: execution.id },
        }).then((res: { error: unknown; data: unknown }) => {
          if (res.error) console.error(`[flow-webhook] flow-executor error:`, res.error);
          else console.log(`[flow-webhook] flow-executor result:`, JSON.stringify(res.data));
        }).catch((err: unknown) => {
          console.error(`[flow-webhook] flow-executor invoke failed:`, err);
        });
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        matched: matchedExecutions.length,
        executions: matchedExecutions.map((e) => e.id),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[flow-webhook] Error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
