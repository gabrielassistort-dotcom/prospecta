import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { evoFetch } from "../_shared/evolution_http.ts";

interface InstanceSecrets { api_url?: string | null; api_key?: string | null }


serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Só usuário logado ou a própria plataforma (service role). A chave pública sozinha não passa.
  // Só admin: com o QR code dá para parear o número em outro aparelho (P0-6 da revisão).
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok || !gate.isAdmin) {
    return new Response(JSON.stringify({ success: false, error: gate.ok ? "Só administradores leem o QR code da instância." : gate.message }), { status: gate.ok ? 403 : gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { instance_id } = await req.json();

    if (!instance_id) {
      return new Response(JSON.stringify({ success: false, error: 'instance_id obrigatório' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: instance, error: instErr } = await supabase
      .from('whatsapp_instances')
      .select('*, whatsapp_instance_secrets(*)')
      .eq('id', instance_id)
      .single();

    if (instErr || !instance) {
      return new Response(JSON.stringify({ success: false, error: 'Instância não encontrada' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const secretsArr = (instance as { whatsapp_instance_secrets?: InstanceSecrets | InstanceSecrets[] | null }).whatsapp_instance_secrets;
    const secrets = Array.isArray(secretsArr) ? secretsArr[0] : secretsArr;
    if (!secrets || !secrets.api_url || !secrets.api_key) {
      console.error('[get-evolution-qrcode] Secrets missing.');
      return new Response(JSON.stringify({ success: false, error: 'Credenciais não encontradas' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const baseUrl = secrets.api_url.replace(/\/$/, '');
    const instanceName = instance.instance_name;

    // Check connection state
    const stateRes = await evoFetch(`${baseUrl}/instance/connectionState/${instanceName}`, {
      headers: { 'apikey': secrets.api_key },
    });

    let currentState = 'disconnected';
    if (stateRes.ok) {
      try {
        const stateData = await stateRes.json();
        currentState = stateData?.state || stateData?.instance?.state || 'disconnected';
      } catch {
        // Resposta sem JSON: segue como desconectado.
      }
    }

    if (currentState === 'open') {
      await supabase
        .from('whatsapp_instances')
        .update({ status: 'connected', qr_code: null, updated_at: new Date().toISOString() })
        .eq('id', instance_id);

      return new Response(JSON.stringify({ success: true, connected: true, status: 'connected', qr_code: null }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch QR Code
    const qrRes = await evoFetch(`${baseUrl}/instance/connect/${instanceName}`, {
      headers: { 'apikey': secrets.api_key },
    });

    const qrText = await qrRes.text();
    let qrCode: string | null = null;
    let connected = false;

    try {
      const qrData = JSON.parse(qrText);
      qrCode = qrData?.base64 || qrData?.qrcode?.base64 || null;
      connected = qrData?.state === 'open' || qrData?.instance?.state === 'open';
    } catch {
      // Resposta sem JSON: sem QR nesta rodada.
    }

    if (qrCode || connected) {
      await supabase
        .from('whatsapp_instances')
        .update({
          status: connected ? 'connected' : 'qr_required',
          qr_code: connected ? null : qrCode,
          updated_at: new Date().toISOString(),
        })
        .eq('id', instance_id);
    }

    return new Response(JSON.stringify({
      success: true, connected,
      status: connected ? 'connected' : (qrCode ? 'qr_required' : 'disconnected'),
      qr_code: qrCode,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    console.error('[get-evolution-qrcode] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});