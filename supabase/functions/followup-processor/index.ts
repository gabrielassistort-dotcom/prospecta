import { corsHeaders, json, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { runDue } from "./processor.ts";

// followup-processor: portão (usuário logado ou service role) e uma rodada da cadência (processor.ts).
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions).
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) return json({ success: false, error: gate.message }, gate.status);

  try {
    return json(await runDue(serviceClient()));
  } catch (error) {
    console.error("[followup-processor] erro:", error);
    return json({ error: error instanceof Error ? error.message : "Erro interno" }, 500);
  }
});
