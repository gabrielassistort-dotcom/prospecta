import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";

// get_campaign_response_stats (por campanha) e as colunas de broadcast_campaigns lidas aqui.
interface CampaignStats { campaign_id: string; sent?: number; failed?: number; replied?: number; total?: number }
interface CampaignRow {
  id: string; name: string; message_template: string; message_type: string; total_recipients: number;
  started_at: string | null; completed_at: string | null; delay_min_ms: number; delay_max_ms: number; batch_size: number;
  delay_between_batches: number; delay_between_batches_max: number; rotation_strategy: string;
  instance_ids: string[] | null; media_urls: string[] | null; media_rotation_mode: string;
}


serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions). A chave pública sozinha não passa.
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) {
    return new Response(JSON.stringify({ success: false, error: gate.message }), { status: gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  try {
    const { campaign_ids } = await req.json();
    if (!campaign_ids || !Array.isArray(campaign_ids) || campaign_ids.length < 2) {
      return new Response(JSON.stringify({ error: "Envie pelo menos 2 campaign_ids" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: campaigns, error: cErr } = await supabase
      .from("broadcast_campaigns")
      .select("id, name, message_template, message_type, status, total_recipients, sent_count, failed_count, started_at, completed_at, delay_min_ms, delay_max_ms, batch_size, delay_between_batches, delay_between_batches_max, rotation_strategy, instance_ids, media_urls, media_rotation_mode")
      .in("id", campaign_ids);
    if (cErr) throw cErr;

    const statsPromises = campaign_ids.map(async (id: string) => {
      const { data } = await supabase.rpc("get_campaign_response_stats", { p_campaign_id: id });
      return { campaign_id: id, ...(data as Omit<CampaignStats, "campaign_id"> | null) } as CampaignStats;
    });
    const stats = await Promise.all(statsPromises);

    const campaignSummaries = (campaigns as CampaignRow[]).map((c) => {
      const st = stats.find((s) => s.campaign_id === c.id);
      const durationMin = c.started_at && c.completed_at
        ? (new Date(c.completed_at).getTime() - new Date(c.started_at).getTime()) / 60000 : null;
      const velocity = durationMin && durationMin > 0 ? (st?.sent || 0) / durationMin : null;
      const responseRate = st?.sent && st.sent > 0 ? (((st.replied || 0) / st.sent) * 100).toFixed(1) : "0";
      const deliveryRate = st?.total && st.total > 0 ? (((st.sent || 0) / st.total) * 100).toFixed(1) : "0";

      return `## Campanha: "${c.name}"
- Tipo: ${c.message_type}
- Mensagem template: """${c.message_template.substring(0, 500)}"""
- Total destinatários: ${c.total_recipients}
- Enviados: ${st?.sent || 0} | Falhas: ${st?.failed || 0}
- Respostas: ${st?.replied || 0} (Taxa: ${responseRate}%)
- Taxa de entrega: ${deliveryRate}%
- Duração: ${durationMin ? `${Math.round(durationMin)} min` : "N/A"}
- Velocidade: ${velocity ? `${velocity.toFixed(1)} msg/min` : "N/A"}
- Motor: batch=${c.batch_size}, delay=${c.delay_min_ms}-${c.delay_max_ms}ms, pausa=${c.delay_between_batches}-${c.delay_between_batches_max}s
- Rotação: ${c.rotation_strategy}, ${(c.instance_ids || []).length} instância(s)
- Mídias: ${(c.media_urls || []).length} arquivo(s), modo=${c.media_rotation_mode}`;
    }).join("\n\n---\n\n");

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const aiResponse = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          {
            role: "system",
            content: `Você é um analista especialista em campanhas de disparo WhatsApp.
Analise as campanhas fornecidas e retorne uma análise estruturada usando a tool "campaign_analysis".

Para o campo "sections" crie seções com análise detalhada. Cada seção tem título e conteúdo em Markdown.

Para o campo "charts" crie gráficos relevantes para visualizar os dados. Cada gráfico tem:
- title: título do gráfico
- type: "bar", "horizontal_bar", ou "score"  
- data: array de objetos com campos para o eixo X e valores

Exemplos de charts úteis:
- Pontuação por critério (score de 0-10 para CTA, Personalização, Estrutura, etc.)
- Riscos identificados (score de severity)
- Comparação de configurações do motor

Seja direto, técnico e acionável no conteúdo.`,
          },
          {
            role: "user",
            content: `Analise e compare estas ${campaigns!.length} campanhas:\n\n${campaignSummaries}`,
          },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "campaign_analysis",
              description: "Retorna a análise estruturada das campanhas com seções e gráficos",
              parameters: {
                type: "object",
                properties: {
                  sections: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        title: { type: "string", description: "Título da seção (ex: Resumo Executivo, Análise das Mensagens)" },
                        icon: { type: "string", enum: ["summary", "message", "performance", "engine", "insights"], description: "Ícone da seção" },
                        content: { type: "string", description: "Conteúdo em Markdown com **negrito**, *itálico*, `código` para variáveis, listas com -, > para destaques" },
                      },
                      required: ["title", "icon", "content"],
                      additionalProperties: false,
                    },
                  },
                  charts: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        title: { type: "string" },
                        type: { type: "string", enum: ["bar", "horizontal_bar", "score"] },
                        data: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              label: { type: "string" },
                              value: { type: "number" },
                              max: { type: "number", description: "Valor máximo para score (default 10)" },
                              color: { type: "string", enum: ["primary", "success", "warning", "destructive", "info", "accent"], description: "Cor da barra" },
                            },
                            required: ["label", "value"],
                            additionalProperties: false,
                          },
                        },
                      },
                      required: ["title", "type", "data"],
                      additionalProperties: false,
                    },
                  },
                  verdict: {
                    type: "string",
                    description: "Veredicto final em uma frase curta e impactante",
                  },
                },
                required: ["sections", "charts", "verdict"],
                additionalProperties: false,
              },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "campaign_analysis" } },
      }),
    });

    if (!aiResponse.ok) {
      if (aiResponse.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (aiResponse.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos insuficientes." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await aiResponse.text();
      console.error("AI error:", aiResponse.status, t);
      throw new Error("Erro no gateway de IA");
    }

    const aiData = await aiResponse.json();
    
    // Extract tool call result
    const toolCall = aiData.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) {
      // Fallback: if no tool call, return raw content
      const content = aiData.choices?.[0]?.message?.content || "";
      return new Response(JSON.stringify({ 
        sections: [{ title: "Análise", icon: "summary", content }],
        charts: [],
        verdict: "",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const result = JSON.parse(toolCall.function.arguments);

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("campaign-ai-analysis error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
