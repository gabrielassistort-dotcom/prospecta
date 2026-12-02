import { requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { corsHeaders, runExecution } from "./executor.ts";

// flow-executor: portão (só usuário logado ou a própria plataforma) e chamada ao motor (executor.ts).
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions). A chave pública sozinha não passa.
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) {
    return new Response(JSON.stringify({ success: false, error: gate.message }), { status: gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const supabase = serviceClient();

  try {
    const { execution_id } = await req.json();
    return await runExecution(supabase, execution_id);
  } catch (error: unknown) {
    console.error("[flow-executor] Error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
