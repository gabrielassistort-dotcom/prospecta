import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import {
  BLOCK_LABEL, checkRecipient, csvRecipientBlock, defersToNextDay, isNumberDeferReason, isPhoneSuppressed,
  type NumberDeferReason, type RecipientCheck,
} from "../_shared/compliance.ts";
import { templateVariant } from "../_shared/opener_variant.ts";
import { instancePool, pickInstance } from "./rotation.ts";
import { nextWindowStart, parseSendWindow } from "../_shared/send_window.ts";
import { ELEVENLABS_USD_PER_CHAR, logUsage } from "../_shared/usage.ts";
import { contactTemplateVars, mergeTemplateVars } from "./variables.ts";
import { fillTemplate } from "../_shared/followup_schedule.ts";
import { renderTemplateBody, templateParams } from "../_shared/meta_whatsapp.ts";
import { isOfficialProvider } from "../_shared/whatsapp_provider.ts";


const MAX_EXECUTION_MS = 50000;
const SEND_TIMEOUT_MS = 15000;
const SEND_TIMEOUT_AUDIO_MS = 30000;
// Acima disso a espera não é pausa de lote: o cron (broadcast-resume) retoma.
const LONG_WAIT_MS = 20 * 60 * 1000;

// Sentinel value: when we're actively processing, we set next_batch_at to this
// to prevent concurrent invocations from also processing.
const LOCK_DURATION_S = 90;
// Barrado pelo número (teto do dia, número pausado ou fora do horário): o destinatário não é marcado, a campanha
// espera (isNumberDeferReason). Teto e pausa barram só aquele número: com rotação, a campanha segue pelo próximo.
const WINDOW_KEYS = ['send_window_start', 'send_window_end', 'send_weekdays', 'workspace_timezone'];

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions). A chave pública sozinha não passa.
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) {
    return new Response(JSON.stringify({ success: false, error: gate.message }), { status: gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const supabase = serviceClient();

  try {
    const { campaign_id } = await req.json();
    if (!campaign_id) throw new Error('campaign_id is required');

    const { data: campaign, error: campaignError } = await supabase
      .from('broadcast_campaigns').select('*').eq('id', campaign_id).single();

    if (campaignError || !campaign) throw new Error(`Campaign not found: ${campaignError?.message}`);

    if (['paused', 'completed', 'failed'].includes(campaign.status)) {
      return jsonResponse({ success: true, message: `Campaign is ${campaign.status}` });
    }

    // ── For draft campaigns: atomically transition to processing (no lock needed) ──
    if (campaign.status === 'draft') {
      const { data: transitionResult } = await supabase
        .from('broadcast_campaigns')
        .update({ 
          status: 'processing', 
          started_at: new Date().toISOString(),
          next_batch_at: null,
        })
        .eq('id', campaign_id)
        .eq('status', 'draft') // atomic: only one instance wins this
        .select('id');

      if (!transitionResult || transitionResult.length === 0) {
        console.log(`[broadcast-processor] Draft transition lost race for ${campaign_id}, exiting.`);
        return jsonResponse({ success: true, message: 'Another invocation is processing' });
      }

      console.log(`[broadcast-processor] Draft → processing for ${campaign_id}`);
      // Skip lock acquisition, we already own this campaign
    } else {
      // ── For processing campaigns: handle batch pause and lock ──
      if (campaign.next_batch_at) {
        const nextBatchTime = new Date(campaign.next_batch_at).getTime();
        const now = Date.now();

        if (nextBatchTime > now) {
          const diffMs = nextBatchTime - now;
          // Espera longa (fora da janela, teto do dia): quem retoma é o broadcast-resume do cron.
          // Sem isso a campanha se chamava a cada 23 s a noite inteira.
          if (diffMs > LONG_WAIT_MS) {
            return jsonResponse({ success: true, message: 'Deferred; broadcast-resume will pick it up', next_batch_at: campaign.next_batch_at });
          }
          await sleep(Math.min(diffMs, 23000));
          selfInvoke(supabase, campaign_id);
          return jsonResponse({ success: true, message: 'Waiting for next batch' });
        }
        // Pause elapsed — proceed
      }

      // ── Acquire processing lock using atomic conditional update ──
      const lockUntil = new Date(Date.now() + LOCK_DURATION_S * 1000).toISOString();
      const nowIso = new Date().toISOString();
      
      // Use two separate queries to avoid .or() ISO timestamp parsing issues
      // First try: next_batch_at IS NULL
      let lockAcquired = false;
      const { data: r1 } = await supabase
        .from('broadcast_campaigns')
        .update({ next_batch_at: lockUntil })
        .eq('id', campaign_id)
        .is('next_batch_at', null)
        .select('id');
      
      lockAcquired = !!(r1 && r1.length > 0);

      if (!lockAcquired) {
        // Second try: next_batch_at is in the past
        const { data: r2 } = await supabase
          .from('broadcast_campaigns')
          .update({ next_batch_at: lockUntil })
          .eq('id', campaign_id)
          .lt('next_batch_at', nowIso)
          .select('id');
        
        lockAcquired = !!(r2 && r2.length > 0);
      }

      if (!lockAcquired) {
        console.log(`[broadcast-processor] Lock not acquired for ${campaign_id}, exiting.`);
        return jsonResponse({ success: true, message: 'Another invocation is processing' });
      }

      console.log(`[broadcast-processor] Lock acquired for ${campaign_id}`);
    }

    // ── Fora da janela de envio: nem busca o lote (nem gera áudio); reagenda para a abertura ──
    const { data: inWindow, error: windowError } = await supabase.rpc('in_send_window');
    if (windowError) throw new Error(`Falha ao conferir a janela de envio: ${windowError.message}`);
    if (inWindow === false) {
      const resumeAt = await deferCampaign(supabase, campaign_id, false);
      return jsonResponse({ success: true, deferred: true, reason: 'fora_da_janela', next_batch_at: resumeAt });
    }

    // ── Config ──
    const isAudio = campaign.message_type === 'audio';
    const isMedia = ['image', 'video', 'document'].includes(campaign.message_type);
    const isHeavyMedia = ['video', 'document'].includes(campaign.message_type);
    const effectiveTimeout = isAudio || isHeavyMedia ? SEND_TIMEOUT_AUDIO_MS : SEND_TIMEOUT_MS;
    const batchSize = campaign.batch_size || 10;
    const delayMinMs = campaign.delay_min_ms || 5000;
    const delayMaxMs = campaign.delay_max_ms || 15000;
    const delayBetweenBatchesMinMs = (campaign.delay_between_batches || 300) * 1000;
    const delayBetweenBatchesMaxMs = (campaign.delay_between_batches_max || campaign.delay_between_batches || 300) * 1000;

    // ── Números: o principal e, se a campanha tiver rotação, os outros como reserva ──
    const basePool = instancePool(campaign);
    if (!basePool.length) throw new Error('Campanha sem número de WhatsApp (instância).');

    // ── Número oficial (Meta): só com modelo aprovado. Número da Evolution: só sem modelo (texto livre e mídia). ──
    let metaTemplate: { name: string; language: string; body_text: string | null; variable_count: number } | null = null;
    if (campaign.meta_template_id) {
      const { data: tpl } = await supabase.from('meta_templates')
        .select('name, language, body_text, variable_count, status').eq('id', campaign.meta_template_id).maybeSingle();
      if (!tpl || tpl.status !== 'APPROVED') throw new Error('O modelo da Meta desta campanha não está aprovado. Sincronize os modelos em Integrações.');
      if (isAudio || isMedia) throw new Error('Pelo número oficial a campanha envia o modelo aprovado; áudio e mídia ainda não.');
      metaTemplate = tpl;
    }
    const metaParamKeys: string[] = Array.isArray(campaign.meta_template_params) ? campaign.meta_template_params : [];
    if (metaTemplate && metaParamKeys.length < metaTemplate.variable_count) {
      throw new Error(`O modelo pede ${metaTemplate.variable_count} variável(is) e a campanha preencheu ${metaParamKeys.length}.`);
    }
    const { data: poolRows } = await supabase.from('whatsapp_instances').select('id, provider_type').in('id', basePool);
    const officialIds = new Set((poolRows ?? []).filter((r) => isOfficialProvider(r.provider_type)).map((r) => r.id as string));
    const pool = basePool.filter((id) => (metaTemplate ? officialIds.has(id) : !officialIds.has(id)));
    if (!pool.length) {
      throw new Error(metaTemplate
        ? 'Campanha com modelo da Meta precisa do número oficial.'
        : 'O número oficial só envia campanha com modelo aprovado da Meta.');
    }
    const blockedInstances = new Set<string>();

    // ── Media rotation setup ──
    const mediaUrls: string[] = campaign.media_urls || [];
    const mediaRotationMode: string = campaign.media_rotation_mode || 'random';
    let mediaSequentialIndex = 0;

    // ── Audio TTS setup ──
    let elevenLabsApiKey: string | null = null;
    let voiceProfile: VoiceProfile | null = null;
    if (isAudio) {
      // Chave da ElevenLabs no cofre do servidor (app_secrets, só a service role lê).
      const { data: apiKeySecret } = await supabase
        .from('app_secrets').select('value').eq('key', 'elevenlabs_api_key').maybeSingle();
      elevenLabsApiKey = apiKeySecret?.value || null;
      if (!elevenLabsApiKey) throw new Error('Chave da ElevenLabs não configurada (Configurações › Integrações).');

      // Fetch voice profile
      if (campaign.voice_profile_id) {
        const { data: vp } = await supabase
          .from('voice_profiles').select('*').eq('id', campaign.voice_profile_id).single();
        voiceProfile = vp as VoiceProfile | null;
      }
      if (!voiceProfile) {
        // Fallback to default voice profile
        const { data: defaultVp } = await supabase
          .from('voice_profiles').select('*').eq('is_default', true).limit(1).single();
        voiceProfile = defaultVp as VoiceProfile | null;
      }
      if (!voiceProfile) throw new Error('No voice profile found for audio campaign');
      console.log(`[broadcast-processor] Audio mode: voice="${voiceProfile.name}", model="${voiceProfile.elevenlabs_model}"`);
    }

    // Fetch exactly one full batch of pending recipients
    const { data: recipients, error: recipientsError } = await supabase
      .from('broadcast_recipients').select('*')
      .eq('campaign_id', campaign_id).eq('status', 'pending')
      .order('created_at', { ascending: true }).limit(batchSize);

    if (recipientsError) throw new Error(`Failed to fetch recipients: ${recipientsError.message}`);

    // ── No more recipients → campaign complete ──
    if (!recipients || recipients.length === 0) {
      await supabase.from('broadcast_campaigns')
        .update({ status: 'completed', completed_at: new Date().toISOString(), next_batch_at: null }).eq('id', campaign_id);
      return jsonResponse({ success: true, message: 'Campaign completed', processed: 0 });
    }

    // ── Contatos do lote (para conferir e preencher {{cargo}}, {{gatilho}}, {{resumo_empresa}}) ──
    const contactsById = await loadBatchContacts(supabase, recipients);

    // ── Process recipients sequentially with timeout safety ──
    const startTime = Date.now();
    let processedCount = 0, sentCount = 0, failedCount = 0, skippedCount = 0;
    let hitTimeout = false;
    let deferReason: NumberDeferReason | null = null;

    for (const recipient of recipients) {
      const elapsed = Date.now() - startTime;
      if (elapsed + effectiveTimeout + 2000 > MAX_EXECUTION_MS) {
        hitTimeout = true;
        break;
      }

      // Pause check every 5 messages
      if (processedCount > 0 && processedCount % 5 === 0) {
        const { data: curr } = await supabase.from('broadcast_campaigns').select('status').eq('id', campaign_id).single();
        if (curr?.status === 'paused') break;
      }

      try {
        const loaded = recipient.contact_id ? contactsById.get(recipient.contact_id) : undefined;
        const variables = mergeTemplateVars(recipient.variables as Record<string, unknown>, contactTemplateVars(loaded?.contact, loaded?.summary));
        const { text: spintaxResolved, indices } = resolveSpintaxWithIndices(campaign.message_template);
        const openerVariant = templateVariant(indices);
        // Nome ou empresa vazios saem do texto sem deixar "Oi ," (mesma regra da cadência).
        const messageContent = fillTemplate(spintaxResolved, variables);
        const normalizedPhone = normalizeBrazilianPhone(recipient.phone_number) ?? recipient.phone_number.replace(/\D/g, '');

        // Envio em massa: além da regra de sempre, não atropela negociação, cadência ativa, quem já foi tocado hoje
        // nem B2C sem consentimento. Confere antes do TTS (áudio custa). O envio confere de novo (porta única).
        // Número da planilha sem contato: só com base legal declarada na campanha (consentimento ou cliente).
        const csvBlock = loaded?.contact ? null : csvRecipientBlock(campaign);
        const block: RecipientCheck = loaded?.contact
          ? await checkRecipient(supabase, loaded.contact, 'whatsapp', { phone: normalizedPhone }, { bulk: true })
          : csvBlock
            ? { ok: false, reason: csvBlock }
            : isAudio
              ? { ok: !(await isPhoneSuppressed(supabase, normalizedPhone)), reason: 'suprimido' }
              : { ok: true };
        if (!block.ok) {
          const reason = block.reason ?? 'suprimido';
          await markSkipped(supabase, recipient.id, reason, BLOCK_LABEL[reason]);
          skippedCount++;
          processedCount++;
          continue;
        }

        // Modelo da Meta: as variáveis entram na ordem do modelo; falta de dado pula a pessoa (a Meta recusa vazio).
        let metaSend: { name: string; language: string; params: string[] } | undefined;
        if (metaTemplate) {
          const filled = templateParams(metaParamKeys.slice(0, metaTemplate.variable_count), variables);
          if (!filled.ok) {
            await markSkipped(supabase, recipient.id, 'variavel_vazia', `Sem ${filled.missing.replace('_', ' ')} para o modelo da Meta`);
            skippedCount++;
            processedCount++;
            continue;
          }
          metaSend = { name: metaTemplate.name, language: metaTemplate.language, params: filled.params };
        }
        const sentContent = metaSend ? renderTemplateBody(metaTemplate!.body_text, metaSend.params) : messageContent;

        let sendMessageType = campaign.message_type || 'text';
        let sendMediaUrl = campaign.media_url || undefined;

        // ── Media rotation: pick URL for this recipient ──
        if (isMedia && mediaUrls.length > 0) {
          if (mediaUrls.length === 1) {
            sendMediaUrl = mediaUrls[0];
          } else if (mediaRotationMode === 'sequential') {
            sendMediaUrl = mediaUrls[mediaSequentialIndex % mediaUrls.length];
            mediaSequentialIndex++;
          } else if (mediaRotationMode === 'fixed') {
            sendMediaUrl = mediaUrls[0];
          } else {
            // random (default)
            sendMediaUrl = mediaUrls[Math.floor(Math.random() * mediaUrls.length)];
          }
        }

        // ── Audio TTS: generate audio for this recipient ──
        if (isAudio && elevenLabsApiKey && voiceProfile) {
          const ttsResponse = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${voiceProfile.elevenlabs_voice_id}?output_format=mp3_44100_128`,
            {
              method: 'POST',
              headers: { 'xi-api-key': elevenLabsApiKey, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: messageContent,
                model_id: voiceProfile.elevenlabs_model || 'eleven_turbo_v2_5',
                voice_settings: {
                  stability: voiceProfile.stability ?? 0.75,
                  similarity_boost: voiceProfile.similarity_boost ?? 0.8,
                  speed: Math.max(0.7, Math.min(1.2, voiceProfile.speed ?? 1.0)),
                },
              }),
            }
          );

          if (!ttsResponse.ok) {
            const errText = await ttsResponse.text();
            throw new Error(`ElevenLabs TTS error (${ttsResponse.status}): ${errText}`);
          }

          const audioBuffer = await ttsResponse.arrayBuffer();
          const audioBytes = new Uint8Array(audioBuffer);
          const filePath = `audio-broadcasts/${campaign_id}/${recipient.id}.mp3`;

          const { error: uploadError } = await supabase.storage
            .from('message-media')
            .upload(filePath, audioBytes, { contentType: 'audio/mpeg', upsert: true });

          if (uploadError) throw new Error(`Storage upload error: ${uploadError.message}`);

          // Bucket privado: a Evolution baixa o áudio por URL assinada (7 dias cobre a fila e as novas tentativas).
          const { data: signedData, error: signedError } = await supabase.storage
            .from('message-media')
            .createSignedUrl(filePath, 7 * 24 * 3600);
          if (signedError || !signedData) throw new Error(`Storage signed URL error: ${signedError?.message ?? 'vazia'}`);

          sendMediaUrl = signedData.signedUrl;
          sendMessageType = 'audio';
          await logUsage(supabase, {
            provider: 'elevenlabs', operation: 'tts_broadcast', units: messageContent.length, hits: 1,
            est_usd: messageContent.length * ELEVENLABS_USD_PER_CHAR, contact_id: recipient.contact_id || null,
          });
          console.log(`[broadcast-processor] TTS generated for recipient ${recipient.id}`);
        }

        // Número barrado (teto ou pausa) sai da rodada e o mesmo destinatário tenta o próximo da rotação.
        // Fora da janela vale para todos: para na hora.
        let sendResult: SendResponse | null = null;
        let usedInstance: string | null = null;
        let lastDefer: NumberDeferReason | null = null;
        while ((usedInstance = pickInstance(pool, blockedInstances))) {
          const { data, error: sendError } = await invokeWithTimeout(
            supabase, 'send-evolution-message',
            {
              instance_id: usedInstance,
              phone_number: normalizedPhone,
              content: sentContent,
              message_type: sendMessageType,
              ...(metaSend ? { template: metaSend } : {}),
              media_url: sendMediaUrl,
              contact_id: recipient.contact_id || undefined,
            },
            effectiveTimeout
          );
          if (sendError) throw new Error(sendError.message || 'Send function error');
          sendResult = data as SendResponse | null;
          if (!sendResult?.skipped || !isNumberDeferReason(sendResult.reason)) break;
          lastDefer = sendResult.reason;
          if (sendResult.reason === 'fora_da_janela') { usedInstance = null; break; }
          blockedInstances.add(usedInstance);
          console.log(`[broadcast-processor] Número ${usedInstance} barrado (${sendResult.reason}); ${pool.length - blockedInstances.size} na rotação`);
        }
        // Todos os números barrados (ou fora do horário): para o lote sem marcar ninguém e reagenda.
        if (!usedInstance) { deferReason = lastDefer ?? 'teto_diario'; break; }

        if (sendResult?.skipped) {
          // Opt-out, bloqueio, supressão: pulado, não conta como falha.
          await markSkipped(supabase, recipient.id, sendResult.reason || 'suprimido', sendResult.message || null);
          skippedCount++;
          processedCount++;
          continue;
        }
        if (!sendResult?.success) throw new Error(sendResult?.error || 'Send failed');

        const sentAt = new Date().toISOString();
        await supabase.from('broadcast_recipients')
          .update({ status: 'sent', sent_at: sentAt, variation_indices: indices, sent_media_url: sendMediaUrl || null }).eq('id', recipient.id);
        sentCount++;

        // Mensagem do disparo na conversa: o trigger do banco move o lead (novo → contatado, first_outbound_at).
        if (recipient.contact_id) {
          const { error: msgError } = await supabase.from('conversation_messages').insert({
            contact_id: recipient.contact_id,
            direction: 'outbound',
            channel: 'whatsapp',
            content: sentContent,
            media_url: sendMediaUrl || null,
            source: 'broadcast',
            source_id: campaign_id,
            instance_id: usedInstance,
            message_id: sendResult.messageId || null,
            status: 'sent',
            // Variante da abertura: a combinação sorteada do spintax (funil mede resposta por variante).
            metadata: {
              campaign_id, recipient_id: recipient.id, resolved_phone: normalizedPhone,
              ...(openerVariant ? { opener_variant: openerVariant } : {}),
            },
          });
          if (msgError) console.warn(`[broadcast-processor] Falha ao gravar a mensagem do disparo: ${msgError.message}`);
        }

        // O negócio (deal) não nasce no envio: nasce quando o lead responde (flow-webhook).
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        await supabase.from('broadcast_recipients')
          .update({ status: 'failed', error_message: errorMessage }).eq('id', recipient.id);
        failedCount++;
      }

      processedCount++;

      // Delay between messages (skip after last)
      if (processedCount < recipients.length) {
        const delay = getRandomDelay(delayMinMs, delayMaxMs);
        if (Date.now() - startTime + delay + effectiveTimeout > MAX_EXECUTION_MS) {
          hitTimeout = true;
          break;
        }
        await sleep(delay);
      }
    }

    // ── Persist counters ──
    await supabase.from('broadcast_campaigns').update({
      sent_count: (campaign.sent_count || 0) + sentCount,
      failed_count: (campaign.failed_count || 0) + failedCount,
    }).eq('id', campaign_id);

    console.log(`[broadcast-processor] Batch done: processed=${processedCount}, sent=${sentCount}, failed=${failedCount}, skipped=${skippedCount}, hitTimeout=${hitTimeout}`);

    // ── Número barrado (teto do dia ou janela): reagenda para a próxima abertura e para aqui ──
    if (deferReason) {
      const resumeAt = await deferCampaign(supabase, campaign_id, defersToNextDay(deferReason));
      return jsonResponse({
        success: true, deferred: true, reason: deferReason, next_batch_at: resumeAt,
        processed: processedCount, sent: sentCount, failed: failedCount, skipped: skippedCount,
      });
    }

    // ── Check remaining ──
    const { count: remainingCount } = await supabase
      .from('broadcast_recipients').select('*', { count: 'exact', head: true })
      .eq('campaign_id', campaign_id).eq('status', 'pending');

    const hasMore = (remainingCount || 0) > 0;

    if (hasMore) {
      const { data: latestCampaign } = await supabase.from('broadcast_campaigns').select('status').eq('id', campaign_id).single();
      if (latestCampaign?.status === 'processing') {
        const completedFullBatch = !hitTimeout && processedCount >= recipients.length;
        if (completedFullBatch) {
          // Full batch done → schedule real pause
          const batchPauseMs = getRandomDelay(delayBetweenBatchesMinMs, delayBetweenBatchesMaxMs);
          const nextBatchAt = new Date(Date.now() + batchPauseMs).toISOString();
          await supabase.from('broadcast_campaigns').update({ next_batch_at: nextBatchAt }).eq('id', campaign_id);
          console.log(`[broadcast-processor] Full batch complete. Pausing until ${nextBatchAt} (${Math.round(batchPauseMs/1000)}s)`);
        } else {
          // Timeout mid-batch → release lock, continue immediately
          await supabase.from('broadcast_campaigns').update({ next_batch_at: null }).eq('id', campaign_id);
          console.log(`[broadcast-processor] Timeout mid-batch. Releasing lock for immediate continue.`);
        }
        // Wait a moment for DB to commit, then re-invoke
        await sleep(500);
        selfInvoke(supabase, campaign_id);
      } else {
        // Campaign was paused — release lock
        await supabase.from('broadcast_campaigns').update({ next_batch_at: null }).eq('id', campaign_id);
      }
    } else {
      await supabase.from('broadcast_campaigns')
        .update({ status: 'completed', completed_at: new Date().toISOString(), next_batch_at: null }).eq('id', campaign_id);
      console.log(`[broadcast-processor] Campaign completed!`);
    }

    return jsonResponse({
      success: true, processed: processedCount, sent: sentCount,
      failed: failedCount, skipped: skippedCount, remaining: remainingCount || 0, hasMore, hitTimeout,
    });

  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[broadcast-processor] Error: ${message}`);
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});

// ── Helpers ──

interface VoiceProfile {
  name: string;
  elevenlabs_voice_id: string;
  elevenlabs_model: string | null;
  stability: number | null;
  similarity_boost: number | null;
  speed: number | null;
}

// Resposta do send-evolution-message (porta única de envio).
interface SendResponse {
  success?: boolean;
  skipped?: boolean;
  reason?: string;
  message?: string;
  error?: string;
  messageId?: string | null;
}

interface InvokeResult { data: unknown; error: { message?: string } | null }

interface ContactRow extends Omit<BatchContact['contact'], 'company_situacao'> { lead_company_id: string | null }
interface CompanySummaryRow { id: string; ai_summary: string | null; receita?: { situacao?: string } | null }

interface BatchContact {
  contact: {
    id: string; name: string; company: string | null; city: string | null; status: string; is_blacklisted: boolean; phone: string;
    custom_fields: Record<string, unknown> | null; audience: string | null; legal_basis: string | null; last_outbound_at: string | null;
    company_id: string | null;
    // Situação da Receita da empresa global, carregada no lote (checkRecipient não consulta de novo).
    company_situacao: string | null;
  };
  summary: string | null;
}

// Contatos do lote e o resumo da empresa (empresa global por company_id ou a da busca por lead_company_id).
async function loadBatchContacts(supabase: SupabaseClient, recipients: Array<{ contact_id?: string | null }>): Promise<Map<string, BatchContact>> {
  const ids = [...new Set(recipients.map((r) => r.contact_id).filter((v): v is string => !!v))];
  const out = new Map<string, BatchContact>();
  if (!ids.length) return out;
  const { data: contactRows, error } = await supabase
    .from('contacts')
    .select('id, name, company, city, status, is_blacklisted, phone, custom_fields, audience, legal_basis, last_outbound_at, company_id, lead_company_id')
    .in('id', ids);
  if (error) throw new Error(`Falha ao carregar os contatos do lote: ${error.message}`);
  const contacts = (contactRows || []) as ContactRow[];

  const companyIds = [...new Set(contacts.map((c) => c.company_id).filter((v): v is string => !!v))];
  const leadCompanyIds = [...new Set(contacts.map((c) => c.lead_company_id).filter((v): v is string => !!v))];
  const [companies, leadCompanies] = await Promise.all([
    companyIds.length ? supabase.from('companies').select('id, ai_summary, receita').in('id', companyIds) : Promise.resolve({ data: [], error: null }),
    leadCompanyIds.length ? supabase.from('lead_companies').select('id, ai_summary').in('id', leadCompanyIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (companies.error) throw new Error(`Falha ao carregar as empresas do lote: ${companies.error.message}`);
  const companyRows = (companies.data || []) as CompanySummaryRow[];
  const leadCompanyRows = (leadCompanies.data || []) as CompanySummaryRow[];
  const summaryOf = new Map<string, string>();
  for (const c of [...companyRows, ...leadCompanyRows]) if (c.ai_summary) summaryOf.set(c.id, c.ai_summary);
  const situacaoOf = new Map<string, string>();
  for (const c of companyRows) situacaoOf.set(c.id, String(c.receita?.situacao || ''));

  for (const c of contacts) {
    const { lead_company_id, ...rest } = c;
    const contact = { ...rest, company_situacao: rest.company_id ? (situacaoOf.get(rest.company_id) ?? null) : null };
    const summary = (c.company_id && summaryOf.get(c.company_id)) || (lead_company_id && summaryOf.get(lead_company_id)) || null;
    out.set(c.id, { contact, summary });
  }
  return out;
}

async function markSkipped(supabase: SupabaseClient, recipientId: string, reason: string, message: string | null) {
  await supabase.from('broadcast_recipients')
    .update({ status: 'skipped', skipped_reason: reason, error_message: message }).eq('id', recipientId);
}

// Teto do dia (nextDay) ou fora do horário: a campanha espera a próxima abertura da janela no fuso do workspace.
// Espera longa: quem retoma é o broadcast-resume (cron a cada minuto), não a própria function.
async function deferCampaign(supabase: SupabaseClient, campaignId: string, nextDay: boolean): Promise<string> {
  const { data: rows } = await supabase.from('app_settings').select('key, value').in('key', WINDOW_KEYS);
  const window = parseSendWindow(new Map(((rows || []) as Array<{ key: string; value: string }>).map((r) => [r.key, r.value])));
  const resumeAt = nextWindowStart(new Date(), window, { nextDay }).toISOString();
  // Sem lock vencido: next_batch_at no futuro faz as outras chamadas só esperarem.
  const safeResume = new Date(Math.max(Date.parse(resumeAt), Date.now() + 60_000)).toISOString();
  await supabase.from('broadcast_campaigns').update({ next_batch_at: safeResume }).eq('id', campaignId);
  console.log(`[broadcast-processor] Campanha ${campaignId} reagendada para ${safeResume} (${nextDay ? 'teto do dia' : 'fora da janela'})`);
  await sleep(500);
  selfInvoke(supabase, campaignId);
  return safeResume;
}

function jsonResponse(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

function selfInvoke(supabase: SupabaseClient, campaign_id: string) {
  supabase.functions.invoke('broadcast-processor', { body: { campaign_id } }).catch(console.error);
}

async function invokeWithTimeout(
  supabase: SupabaseClient, functionName: string, body: Record<string, unknown>, timeoutMs: number
): Promise<InvokeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await supabase.functions.invoke(functionName, { body, signal: controller.signal });
    return { data: result.data, error: result.error ? { message: result.error.message } : null };
  } catch (err: unknown) {
    const e = err instanceof Error ? err : new Error(String(err));
    if (e.name === 'AbortError') return { data: null, error: { message: `Timeout after ${timeoutMs}ms` } };
    return { data: null, error: { message: e.message || 'Unknown invoke error' } };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeBrazilianPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length > 11) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) return null;
  if (digits.length === 10) {
    const firstDigit = parseInt(digits[2], 10);
    if (firstDigit >= 6) digits = digits.slice(0, 2) + '9' + digits.slice(2);
  }
  return '55' + digits;
}

// {{variável}} sai do caminho do spintax num marcador de uso privado (U+E000), que nenhum texto digitado contém.
function resolveSpintaxWithIndices(text: string): { text: string; indices: number[] } {
  const indices: number[] = [];
  const placeholders: string[] = [];
  let result = text.replace(/\{\{([^}]+)\}\}/g, (_match, name) => {
    const idx = placeholders.length;
    placeholders.push(`{{${name}}}`);
    return `\uE000VAR${idx}\uE000`;
  });
  result = result.replace(/\[OPCIONAL\]\s*([^\n]*)/gi, () => {
    const pick = Math.random() > 0.5 ? 0 : 1;
    indices.push(pick);
    return pick === 0 ? '' : '';
  });
  result = result.replace(/\{(\[OPCIONAL\])\s*([^}]*)\}/gi, (_match, _tag, content) => {
    const pick = Math.random() > 0.5 ? 0 : 1;
    indices.push(pick);
    return pick === 0 ? content.trim() : '';
  });
  const MAX_ITER = 50;
  let i = 0;
  while (result.includes('{') && i < MAX_ITER) {
    result = result.replace(/\{([^{}]+)\}/g, (_match, group) => {
      const options = group.split('|');
      const pick = Math.floor(Math.random() * options.length);
      indices.push(pick);
      return options[pick].trim();
    });
    i++;
  }
  result = result.replace(/\uE000VAR(\d+)\uE000/g, (_match, idx) => placeholders[parseInt(idx)]);
  result = result.replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').trim();
  return { text: result, indices };
}


function getRandomDelay(minMs: number, maxMs: number): number {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
