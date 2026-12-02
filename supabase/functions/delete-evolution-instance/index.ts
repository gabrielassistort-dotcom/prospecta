import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, requireUser, serviceClient } from "../_shared/auth.ts";
import { evoFetch } from "../_shared/evolution_http.ts";
import { disconnectAccount } from "../_shared/zernio.ts";


serve(async (req) => {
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
    const { instance_id } = await req.json();
    if (!instance_id) {
      return new Response(JSON.stringify({ success: false, error: 'instance_id é obrigatório' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: instance, error: instanceError } = await supabase
      .from('whatsapp_instances').select('*').eq('id', instance_id).single();

    if (instanceError || !instance) {
      return new Response(JSON.stringify({ success: false, error: 'Instância não encontrada' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: secrets } = await supabase
      .from('whatsapp_instance_secrets').select('api_url, api_key').eq('instance_id', instance_id).maybeSingle();

    let evolutionError: string | null = null;

    // Número oficial pela Zernio: desconecta lá também (DELETE /v1/accounts/{id}), para o número não ficar preso
    // ao perfil. Sem chave, só sai daqui.
    if (instance.provider_type === 'zernio' && instance.instance_id_external) {
      const { data: keyRow } = await supabase.from('app_secrets').select('value').eq('key', 'zernio_api_key').maybeSingle();
      const zernioKey = String(keyRow?.value ?? '').trim();
      if (zernioKey) {
        const r = await disconnectAccount(zernioKey, instance.instance_id_external);
        if (!r.ok) evolutionError = r.message;
      }
    }

    if (instance.provider_type !== 'official' && instance.provider_type !== 'zernio' && secrets?.api_url && secrets?.api_key) {
      try {
        const baseUrl = secrets.api_url.replace(/\/$/, '');
        const deleteRes = await evoFetch(`${baseUrl}/instance/delete/${instance.instance_name}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', 'apikey': secrets.api_key },
        });
        if (!deleteRes.ok) {
          const txt = await deleteRes.text();
          evolutionError = `Evolution API retornou ${deleteRes.status}: ${txt.substring(0, 200)}`;
        }
      } catch (err) {
        evolutionError = err instanceof Error ? err.message : 'Erro desconhecido';
      }
    }

    const { error: dbError } = await supabase
      .from('whatsapp_instances').update({ is_active: false }).eq('id', instance_id);

    if (dbError) {
      return new Response(JSON.stringify({ success: false, error: dbError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ success: true, evolution_error: evolutionError }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});