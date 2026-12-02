// Porta única de envio pelo WhatsApp: disparo, fluxo e follow-up passam por aqui. Número da Evolution envia pela
// Evolution; número oficial (provider_type official) envia pela Cloud API da Meta: modelo aprovado ou, dentro da
// janela de 24 h, texto livre. Número oficial pela Zernio (provider_type zernio) envia pela API da Zernio com as
// mesmas regras da Meta: modelo abre a conversa; texto e mídia só na conversa já aberta (janela de 24 h).
// Antes de enviar confere o destinatário (opt-out, bloqueio, supressão) e reserva 1 envio no teto do dia do número.
// Barrado responde 200 com { success:false, skipped:true, reason, message } para o chamador separar "pulado" de "erro".
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, requireUserOrService, serviceClient, type AuthResult } from "../_shared/auth.ts";
import { userSendBlock } from "../_shared/contact_access.ts";
import {
  BLOCK_LABEL, RESERVATION_LABEL, checkRecipient, isPhoneSuppressed, releaseInstanceSend, reserveInstanceSend,
  type BlockReason, type Reservation,
} from "../_shared/compliance.ts";
import { EVOLUTION_USD_PER_MESSAGE, META_USD_PER_MARKETING_TEMPLATE, logUsage } from "../_shared/usage.ts";
import { sendMetaMessage, templatePayload, textPayload, type MetaTemplateSend } from "../_shared/meta_whatsapp.ts";
import { findConversation, mediaKind, sendInConversation, sendTemplate, type ZernioSendResult } from "../_shared/zernio.ts";

type SkipReason = BlockReason | NonNullable<Reservation["reason"]>;

// Falha de envio. `retryable`: o número está desconectado ou a Evolution está fora; quem chama pode tentar de novo
// mais tarde sem contar como erro. Vai como campo próprio na resposta: o texto de `error` traz trecho do que a
// Evolution devolveu (inclusive telefones), então ninguém deve decidir por ele.
class SendFailure extends Error {
  constructor(message: string, readonly retryable = false) { super(message); }
}

// Resposta da Evolution ao envio: só os campos de id que lemos; o resto volta como veio.
interface EvolutionSendResponse {
  key?: { id?: string };
  messageId?: string;
  id?: string;
  raw?: string;
  [extra: string]: unknown;
}

async function fetchWithRetry(url: string, options: RequestInit, retries = 3): Promise<Response> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await fetch(url, options);
    } catch (error) {
      if (attempt === retries - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
    }
  }
  throw new Error("All retries failed");
}

function normalizeBrazilianPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) return null;
  if (digits.length === 10) {
    const firstDigit = parseInt(digits[2], 10);
    if (firstDigit >= 6) digits = digits.slice(0, 2) + "9" + digits.slice(2);
  }
  return "55" + digits;
}

function skipped(reason: SkipReason, extra: Record<string, unknown> = {}): Response {
  const message = (BLOCK_LABEL as Record<string, string>)[reason] ?? (RESERVATION_LABEL as Record<string, string>)[reason] ?? reason;
  return json({ success: false, skipped: true, reason, message, ...extra });
}

// O handler recebe o cliente e a conferência de acesso por parâmetro só para o teste rodar a function inteira
// com banco e usuário simulados (index_test.ts). Em produção valem os padrões: service role e requireUserOrService.
export async function handle(
  req: Request,
  supabase: SupabaseClient = serviceClient(),
  authenticate: (req: Request, db: SupabaseClient) => Promise<AuthResult> = requireUserOrService,
): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Quem chama é o disparo, o fluxo e o follow-up (service role) ou um usuário logado.
  // Sem isso, qualquer um com a anon key e um instance_id mandava mensagem pelo número.
  const auth = await authenticate(req, supabase);
  if (!auth.ok) return json({ success: false, error: auth.message }, auth.status);
  const isService = auth.userId === "service";

  let reservedFor: string | null = null;
  try {
    const {
      instance_id, phone_number, content, message_type = "text", media_url, file_name, contact_id, ignore_window, template,
    } = await req.json();
    if (!instance_id || !phone_number) throw new Error("instance_id e phone_number são obrigatórios");

    const { data: instance, error: instanceError } = await supabase
      .from("whatsapp_instances")
      .select("id, instance_name, instance_id_external, provider_type, status")
      .eq("id", instance_id).single();

    if (instanceError || !instance) throw new Error("Número de WhatsApp não encontrado.");
    if (instance.status !== "connected") throw new SendFailure(`Número desconectado (status: ${instance.status}). Reconecte em Integrações.`, true);

    const formattedNumber = normalizeBrazilianPhone(String(phone_number)) ?? String(phone_number).replace(/\D/g, "");

    // 0. Pedido de uma pessoa (não da plataforma): quem não é admin só envia para lead próprio ou sem dono,
    // e para o telefone desse lead. Disparo, fluxo e follow-up chegam como plataforma e não passam por aqui.
    if (!isService && !auth.isAdmin) {
      let own: { owner_id: string | null; phone: string | null } | null | undefined;
      if (contact_id) {
        const { data, error } = await supabase.from("contacts").select("owner_id, phone").eq("id", contact_id).maybeSingle();
        if (error) throw new Error(`Erro ao ler o contato: ${error.message}`);
        own = data ?? null;
      }
      const ownNumber = own?.phone ? normalizeBrazilianPhone(String(own.phone)) ?? String(own.phone).replace(/\D/g, "") : "";
      const block = userSendBlock(auth, own, !!ownNumber && ownNumber === formattedNumber);
      if (block) return json({ success: false, error: block.message }, block.status);
    }

    // 1. Pode receber? Com contato, a regra completa; sem contato (CSV), a supressão pelo número.
    if (contact_id) {
      const { data: contact, error: contactError } = await supabase
        .from("contacts")
        .select("id, status, is_blacklisted, phone, custom_fields, company, company_id")
        .eq("id", contact_id)
        .maybeSingle();
      if (contactError) throw new Error(`Erro ao ler o contato: ${contactError.message}`);
      const check = contact
        ? await checkRecipient(supabase, contact, "whatsapp", { phone: formattedNumber })
        : { ok: !(await isPhoneSuppressed(supabase, formattedNumber)), reason: "suprimido" as const };
      if (!check.ok) return skipped(check.reason ?? "suprimido");
    } else if (await isPhoneSuppressed(supabase, formattedNumber)) {
      return skipped("suprimido");
    }

    // 2. Teto do dia e janela de horário. ignore_window só vale para a própria plataforma (service role)
    // e só deve ser usado em resposta a quem escreveu nas últimas 24 h (fluxo respondendo, confirmação de saída).
    // O teto do dia vale sempre.
    const reservation = await reserveInstanceSend(supabase, instance_id, isService && ignore_window === true);
    if (!reservation.allowed) {
      // numero_pausado: o número parou hoje por pedidos de saída; quem chama reagenda (nunca cancela a pessoa).
      return skipped(reservation.reason ?? "teto_diario", { sent: reservation.sent ?? null, cap: reservation.cap ?? null, until: reservation.until ?? null });
    }
    reservedFor = instance_id;

    if (instance.provider_type === "official") {
      const { data: tokenRow } = await supabase.from("app_secrets").select("value").eq("key", "meta_access_token").maybeSingle();
      if (!tokenRow?.value || !instance.instance_id_external) throw new Error("Número oficial sem token ou Phone Number ID. Teste a conexão em Integrações.");
      const t = template as MetaTemplateSend | undefined;
      let payload: Record<string, unknown>;
      if (t?.name && t.language) payload = templatePayload(formattedNumber, { name: t.name, language: t.language, params: Array.isArray(t.params) ? t.params.map(String) : [] });
      else if (message_type === "text" && content) payload = textPayload(formattedNumber, String(content));
      else throw new Error("Pelo número oficial, use um modelo aprovado (ou texto, dentro da janela de 24 h). Mídia ainda não é enviada por ele.");

      const sent = await sendMetaMessage({ phoneNumberId: instance.instance_id_external, token: tokenRow.value }, payload);
      if (!sent.ok) {
        // Recusa da Meta volta com o motivo em português (o disparo grava na linha do destinatário); a vaga do dia volta.
        await releaseInstanceSend(supabase, instance_id);
        reservedFor = null;
        return json({ success: false, error: sent.message, meta_code: sent.code, provider: "meta" });
      }
      reservedFor = null;
      const isTemplate = payload.type === "template";
      await logUsage(supabase, {
        provider: "meta", operation: isTemplate ? "whatsapp_template" : "whatsapp_text", units: 1, hits: 1,
        est_usd: isTemplate ? META_USD_PER_MARKETING_TEMPLATE : 0, contact_id: contact_id || null,
      });
      return json({ success: true, messageId: sent.messageId, provider: "meta", sent_today: reservation.sent, cap: reservation.cap });
    }

    if (instance.provider_type === "zernio") {
      const { data: keyRow } = await supabase.from("app_secrets").select("value").eq("key", "zernio_api_key").maybeSingle();
      const apiKey = String(keyRow?.value ?? "").trim();
      if (!apiKey || !instance.instance_id_external) throw new Error("Número da Zernio sem chave ou sem id da conta. Em Instâncias, abra WhatsApp oficial (Zernio) e confira a chave.");
      const accountId = instance.instance_id_external;
      const t = template as MetaTemplateSend | undefined;
      const mediaTypes = ["image", "video", "audio", "document"];
      let sent: ZernioSendResult;
      let operation: string;
      let estUsd = 0;
      if (t?.name && t.language) {
        sent = await sendTemplate(apiKey, accountId, formattedNumber, { name: t.name, language: t.language, params: Array.isArray(t.params) ? t.params.map(String) : [] });
        operation = "whatsapp_template";
        estUsd = META_USD_PER_MARKETING_TEMPLATE;
      } else if ((message_type === "text" && content) || (media_url && mediaTypes.includes(message_type))) {
        // Texto livre só na conversa já aberta (a pessoa escreveu, ou recebeu um modelo). Sem conversa, a Meta recusa.
        const found = await findConversation(apiKey, accountId, formattedNumber);
        if (!found.ok) throw new Error(found.message);
        if (!found.conversation) {
          await releaseInstanceSend(supabase, instance_id);
          reservedFor = null;
          return json({ success: false, error: "Fora da janela de 24 h: pelo número oficial, o primeiro contato sai só por modelo aprovado pela Meta.", provider: "zernio", zernio_code: "template_required" });
        }
        const freeform = message_type === "text"
          ? { message: String(content) }
          : { message: content ? String(content) : undefined, attachmentUrl: String(media_url), attachmentType: mediaKind(message_type), attachmentName: file_name ? String(file_name) : undefined };
        sent = await sendInConversation(apiKey, accountId, found.conversation.id, freeform);
        operation = `whatsapp_${message_type}`;
      } else {
        throw new Error("Pelo número oficial, use um modelo aprovado (ou texto e mídia dentro da janela de 24 h).");
      }
      if (!sent.ok) {
        await releaseInstanceSend(supabase, instance_id);
        reservedFor = null;
        // 0 = sem resposta, 429 = limite, 502/503 = Meta ou Zernio fora: vale tentar de novo mais tarde.
        return json({ success: false, error: sent.message, zernio_code: sent.code, provider: "zernio", retryable: [0, 429, 502, 503].includes(sent.status) });
      }
      reservedFor = null;
      await logUsage(supabase, { provider: "zernio", operation, units: 1, hits: 1, est_usd: estUsd, contact_id: contact_id || null });
      return json({ success: true, messageId: sent.data.messageId, provider: "zernio", sent_today: reservation.sent, cap: reservation.cap });
    }

    const { data: secrets, error: secretsError } = await supabase
      .from("whatsapp_instance_secrets").select("api_url, api_key").eq("instance_id", instance_id).single();
    if (secretsError || !secrets) throw new Error("Número sem URL ou chave da Evolution. Remova o número e conecte de novo.");

    const instanceIdentifier = instance.provider_type === "evolution_cloud" && instance.instance_id_external
      ? instance.instance_id_external : instance.instance_name;

    const headers: Record<string, string> = { "Content-Type": "application/json", "apikey": secrets.api_key };
    const base = String(secrets.api_url).replace(/\/$/, "");

    let endpoint: string;
    let payload: Record<string, unknown>;

    switch (message_type) {
      case "text":
        endpoint = `${base}/message/sendText/${instanceIdentifier}`;
        payload = { number: formattedNumber, text: content };
        break;
      case "audio":
        endpoint = `${base}/message/sendWhatsAppAudio/${instanceIdentifier}`;
        payload = { number: formattedNumber, audio: media_url };
        break;
      case "image":
        endpoint = `${base}/message/sendMedia/${instanceIdentifier}`;
        payload = { number: formattedNumber, mediatype: "image", media: media_url, caption: content || "" };
        break;
      case "video":
        endpoint = `${base}/message/sendMedia/${instanceIdentifier}`;
        payload = { number: formattedNumber, mediatype: "video", media: media_url, caption: content || "" };
        break;
      case "document":
        endpoint = `${base}/message/sendMedia/${instanceIdentifier}`;
        payload = { number: formattedNumber, mediatype: "document", media: media_url, caption: content || "", fileName: file_name || "document" };
        break;
      default:
        throw new Error(`Tipo de mensagem não suportado: ${message_type}`);
    }

    let response: Response;
    try {
      response = await fetchWithRetry(endpoint, { method: "POST", headers, body: JSON.stringify(payload) });
    } catch {
      // Sem a mensagem crua do fetch: ela traz o endereço do servidor.
      throw new SendFailure("A Evolution não respondeu. Confira se o servidor está no ar.", true);
    }
    const responseText = await response.text();

    if (!response.ok) {
      throw new SendFailure(`A Evolution recusou o envio (${response.status}): ${responseText.slice(0, 300)}`, [502, 503, 504].includes(response.status));
    }

    let responseData: EvolutionSendResponse;
    try { responseData = JSON.parse(responseText) as EvolutionSendResponse; } catch { responseData = { raw: responseText }; }

    const messageId = responseData?.key?.id || responseData?.messageId || responseData?.id;
    reservedFor = null; // enviado: a reserva fica contada
    // Custo por mensagem é 0 (servidor próprio), mas a linha conta o volume por tipo no provider_usage.
    await logUsage(supabase, { provider: "evolution", operation: `whatsapp_${message_type}`, units: 1, hits: 1, est_usd: EVOLUTION_USD_PER_MESSAGE, contact_id: contact_id || null });

    return json({ success: true, messageId, data: responseData, sent_today: reservation.sent, cap: reservation.cap });
  } catch (error: unknown) {
    // Não saiu: devolve a vaga do teto do dia.
    if (reservedFor) await releaseInstanceSend(supabase, reservedFor);
    // Responde 200 com success:false: com 500 o chamador (functions.invoke) só recebe "non-2xx" e o motivo se perde.
    // Campanha, fluxo e follow-up leem `error` e decidem: número desconectado tenta de novo, o resto vira falha.
    const message = error instanceof Error ? error.message : "Erro desconhecido no envio";
    return json({ success: false, error: message, retryable: error instanceof SendFailure && error.retryable });
  }
}

Deno.serve((req) => handle(req));
