// Retoma campanhas paradas por janela de envio ou teto do dia. Chamada pelo pg_cron a cada minuto.
// Só acorda quem já venceu o next_batch_at; o broadcast-processor continua sendo a única porta de envio.
import { corsHeaders, json, requireUserOrService, serviceClient } from "../_shared/auth.ts";

const MAX_PER_RUN = 20;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const db = serviceClient();
  const gate = await requireUserOrService(req, db);
  if (!gate.ok) return json({ success: false, error: gate.message }, gate.status);

  const { data, error } = await db
    .from("broadcast_campaigns")
    .select("id")
    .eq("status", "processing")
    .not("next_batch_at", "is", null)
    .lte("next_batch_at", new Date().toISOString())
    .order("next_batch_at", { ascending: true })
    .limit(MAX_PER_RUN);
  if (error) return json({ success: false, error: error.message }, 500);

  const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/broadcast-processor`;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ids = (data || []).map((c) => c.id as string);
  // Dispara e não espera: cada campanha cuida do próprio lote e da própria trava.
  for (const id of ids) {
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ campaign_id: id }) })
      .catch((e) => console.error("[broadcast-resume]", id, e instanceof Error ? e.message : e));
  }
  return json({ success: true, resumed: ids.length });
});
