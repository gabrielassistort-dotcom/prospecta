// Executa uma busca de leads a pedido da tela (ou de outra function). A lógica mora em run.ts,
// a mesma porta que a busca recorrente (lead-search-recurring) usa.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, requireUserOrService } from "../_shared/auth.ts";
import { enabledProviderKey } from "../_shared/providers/core.ts";
import { executeSearch } from "../_shared/lead_search_run.ts";


const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseKey);

  const caller = await requireUserOrService(req, supabase);
  if (!caller.ok) return respond({ success: false, error: caller.message }, caller.status);

  try {
    const { searchId } = await req.json();
    if (!searchId) return respond({ success: false, error: "searchId is required" }, 400);

    const r = await executeSearch(supabase, searchId, {
      supabaseUrl,
      serviceKey: supabaseKey,
      aiKey: Deno.env.get("LOVABLE_API_KEY") || undefined,
      // Chave do cofre (Configurações › Integrações), só com o Firecrawl conectado e ligado.
      firecrawlKey: (await enabledProviderKey(supabase, "firecrawl")) || undefined,
    });
    if (!r.ok) {
      const error = r.status === 400 && r.report?.error ? "provider_not_connected" : r.error;
      return respond({ success: false, error, ...(r.report ? { source_reports: [r.report] } : {}) }, r.status);
    }
    return respond({ success: true, contacts_found: r.contacts_found, contacts_new: r.contacts_new, source_reports: [r.report] });
  } catch (error) {
    console.error("[lead-search] Error:", error);
    return respond({ success: false, error: error instanceof Error ? error.message : "Unknown error" }, 500);
  }
});
