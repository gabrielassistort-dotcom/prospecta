import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, requireUser, serviceClient } from "../_shared/auth.ts";
import { flowWebhookUrl } from "../_shared/webhook_token.ts";
import { evoFetch } from "../_shared/evolution_http.ts";


type EvolutionCreateResponse = { qrcode?: { base64?: string }; hash?: { qrcode?: string } };
type EvolutionConnectResponse = { base64?: string; qrcode?: { base64?: string } };

serve(async (req) => {
  console.log(`[create-evolution-instance] Received ${req.method} request`);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Criar, apagar e reconfigurar instância mexe no número da empresa: só admin.
  const gate = await requireUser(req, serviceClient());
  if (!gate.ok || !gate.isAdmin) {
    const status = gate.ok ? 403 : gate.status;
    const message = gate.ok ? "Só administradores gerenciam instâncias." : gate.message;
    return new Response(JSON.stringify({ success: false, error: message }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { instance_name, name, is_default } = await req.json();

    if (!instance_name || !name) {
      return new Response(JSON.stringify({ success: false, error: 'Campos obrigatórios: instance_name, name' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // A URL é configuração comum (app_settings); a chave mora no cofre do servidor (app_secrets),
    // que só o service role lê.
    const [urlRes, keyRes] = await Promise.all([
      supabase.from('app_settings').select('value').eq('key', 'evolution_api_url').maybeSingle(),
      supabase.from('app_secrets').select('value').eq('key', 'evolution_api_key').maybeSingle(),
    ]);

    if (urlRes.error || keyRes.error) {
      console.error('[create-evolution-instance] Erro ao ler configurações:', urlRes.error ?? keyRes.error);
      return new Response(JSON.stringify({ success: false, error: 'Erro ao ler configurações' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const api_url: string = urlRes.data?.value?.trim() ?? '';
    const api_key: string = keyRes.data?.value?.trim() ?? '';

    if (!api_url || !api_key) {
      return new Response(JSON.stringify({ success: false, error: 'Evolution API não configurada. Vá em Configurações e salve a URL e a API Key.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const baseUrl = api_url.replace(/\/$/, '');

    // 1. Create instance on Evolution API
    console.log(`[create-evolution-instance] Creating instance: ${instance_name} at ${baseUrl}`);
    // Criar com QR demora mais que as outras chamadas: se cortar cedo, a instância fica criada lá e sem registro aqui.
    const createRes = await evoFetch(`${baseUrl}/instance/create`, {
      signal: AbortSignal.timeout(60_000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': api_key },
      body: JSON.stringify({
        instanceName: instance_name,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
        groupsIgnore: true,
      }),
    });

    const createText = await createRes.text();
    // Só o status: o corpo traz o token da instância.
    console.log(`[create-evolution-instance] Create response (${createRes.status})`);

    let createData: EvolutionCreateResponse = {};
    try { createData = JSON.parse(createText) as EvolutionCreateResponse; } catch { /* resposta não-JSON: segue para o connect */ }

    if (!createRes.ok && createRes.status !== 200 && createRes.status !== 201) {
      return new Response(JSON.stringify({
        success: false,
        error: `A Evolution recusou a criação do número (${createRes.status}). Se o nome já existe lá, escolha outro.`,
      }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 2. Get QR Code
    let qrCode: string | null = null;
    qrCode = createData?.qrcode?.base64 || createData?.hash?.qrcode || null;

    if (!qrCode) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      // O QR aqui é só um adiantamento. Se esta chamada falhar, a instância já existe na Evolution e precisa ser
      // gravada: a tela busca o QR de novo pelo get-evolution-qrcode.
      try {
        const qrRes = await evoFetch(`${baseUrl}/instance/connect/${instance_name}`, {
          method: 'GET',
          headers: { 'apikey': api_key },
        });
        if (qrRes.ok) {
          const qrData = JSON.parse(await qrRes.text()) as EvolutionConnectResponse;
          qrCode = qrData?.base64 || qrData?.qrcode?.base64 || null;
        }
      } catch { /* sem QR agora: segue e grava a instância */ }
    }

    // 3. Save to database
    const { data: instance, error: insertError } = await supabase
      .from('whatsapp_instances')
      .insert({
        name,
        instance_name,
        provider_type: 'evolution_self_hosted',
        status: qrCode ? 'qr_required' : 'disconnected',
        qr_code: qrCode,
        is_default: is_default ?? false,
        is_active: true,
      })
      .select()
      .single();

    if (insertError) {
      return new Response(JSON.stringify({ success: false, error: insertError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 4. Save secrets
    const { error: secretsError } = await supabase
      .from('whatsapp_instance_secrets')
      .insert({ instance_id: instance.id, api_url, api_key });

    if (secretsError) {
      await supabase.from('whatsapp_instances').delete().eq('id', instance.id);
      return new Response(JSON.stringify({ success: false, error: secretsError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 5. Auto-configure webhook
    // Mesmo destino que update-evolution-settings usa: é o flow-webhook que grava a entrada e dispara os fluxos.
    const webhookUrl = await flowWebhookUrl(supabase as unknown as SupabaseClient, supabaseUrl);
    // Sem webhook a resposta do lead não chega ao app: a tela precisa saber se o registro falhou.
    let webhookOk = false;
    try {
      const webhookRes = await evoFetch(`${baseUrl}/webhook/set/${instance_name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': api_key },
        body: JSON.stringify({
          webhook: {
            enabled: true, url: webhookUrl, webhook_by_events: false, webhook_base64: false,
            events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'],
          },
        }),
      });
      webhookOk = webhookRes.ok;
      if (!webhookOk) console.warn(`[create-evolution-instance] Webhook recusado (${webhookRes.status})`);
    } catch (webhookErr) {
      console.warn('[create-evolution-instance] Failed to set webhook (non-fatal):', webhookErr);
    }

    return new Response(JSON.stringify({
      success: true, instance_id: instance.id, qr_code: qrCode, status: instance.status, webhook_ok: webhookOk,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    console.error('[create-evolution-instance] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
