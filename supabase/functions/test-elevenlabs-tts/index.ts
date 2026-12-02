import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { encode as base64Encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";
import { corsHeaders, requireUser, serviceClient } from "../_shared/auth.ts";
import { ELEVENLABS_USD_PER_CHAR, logUsage } from "../_shared/usage.ts";


serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const db = serviceClient();
    const auth = await requireUser(req, db);
    if (!auth.ok) {
      return new Response(JSON.stringify({ error: auth.message }), { status: auth.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const body = await req.json();
    const { text, voiceId, model, stability, similarityBoost, speed } = body;
    // Só o admin testa uma chave nova pela tela; os demais usam a chave salva, que não sai do servidor.
    let apiKey: string | undefined = auth.isAdmin && typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined;
    if (!apiKey) {
      // A chave salva mora no cofre do servidor (app_secrets), que só o service role lê.
      const { data, error } = await db.from('app_secrets').select('value').eq('key', 'elevenlabs_api_key').maybeSingle();
      if (error) console.error('[test-elevenlabs-tts] Erro ao ler app_secrets:', error);
      apiKey = data?.value || undefined;
    }

    if (!apiKey) throw new Error('Conecte a ElevenLabs em Configurações antes de testar a voz.');
    if (!text) throw new Error('Texto é obrigatório');

    const startTime = Date.now();

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId || '33B4UnXyTNbgLmdEDh5P'}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          model_id: model || 'eleven_turbo_v2_5',
          voice_settings: {
            stability: Math.max(0, Math.min(1, stability ?? 0.75)),
            similarity_boost: Math.max(0, Math.min(1, similarityBoost ?? 0.8)),
            speed: Math.max(0.7, Math.min(1.2, speed ?? 1.0)),
          },
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`ElevenLabs API error (${response.status}): ${errorText}`);
    }

    // O teste de voz também gasta crédito da ElevenLabs: entra no custo.
    const chars = String(text).length;
    await logUsage(db, { provider: 'elevenlabs', operation: 'tts_test', units: chars, hits: 1, est_usd: chars * ELEVENLABS_USD_PER_CHAR });

    const audioBuffer = await response.arrayBuffer();
    const audioBase64 = base64Encode(audioBuffer);
    const durationMs = Date.now() - startTime;

    return new Response(JSON.stringify({
      success: true,
      audioBase64,
      duration_ms: durationMs,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
