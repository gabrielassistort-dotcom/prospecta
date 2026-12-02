import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";


interface FlowExecutionRow {
  id: string;
  current_node_id: string | null;
  variables: unknown;
}

type ExecVars = Record<string, unknown>;

function errorMessage(error: unknown): string | undefined {
  return (error as { message?: string }).message;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions). A chave pública sozinha não passa.
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) {
    return new Response(JSON.stringify({ success: false, error: gate.message }), { status: gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    const now = new Date().toISOString();

    // Find all waiting executions that have expired
    // Em páginas: o PostgREST corta em 1.000 linhas sem avisar, e os timeouts além disso nunca rodariam.
    const PAGE = 1000;
    const expired: FlowExecutionRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("flow_executions")
        .select("*")
        .eq("status", "waiting")
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      expired.push(...((data || []) as FlowExecutionRow[]));
      if (!data || data.length < PAGE) break;
    }
    if (!expired || expired.length === 0) {
      return json({ ok: true, processed: 0 });
    }

    // Filter to only those with _timeout_at in the past
    const timedOut = (expired as FlowExecutionRow[]).filter((exec) => {
      const vars = (exec.variables || {}) as ExecVars;
      // Handle both reply-wait and delay-wait timeouts
      const timeoutAt = vars._timeout_at || vars._resume_at;
      if (!timeoutAt) return false;
      return new Date(timeoutAt as string) <= new Date(now);
    });

    console.log(`[check-flow-timeouts] Found ${timedOut.length} expired executions out of ${expired.length} waiting`);

    let processed = 0;

    for (const exec of timedOut) {
      const vars = (exec.variables as ExecVars) || {};
      const waitingFor = vars._waiting_for;

      if (waitingFor === "reply") {
        // Message wait_for_reply timeout
        const timeoutNext = vars._timeout_next;
        const waitingNodeId = vars._waiting_node_id || exec.current_node_id;

        // Clean internal vars
        const { _waiting_for, _waiting_node_id, _timeout_at, _default_next, _timeout_next, ...cleanVars } = vars;

        if (timeoutNext) {
          // Has a timeout route → advance to it
          await supabase.from("flow_executions").update({
            status: "in_progress",
            current_node_id: timeoutNext,
            variables: cleanVars,
          }).eq("id", exec.id);

          await supabase.from("flow_execution_logs").insert({
            execution_id: exec.id,
            node_id: waitingNodeId,
            action: "timeout_expired",
            result: { advanced_to: timeoutNext, timeout_at: vars._timeout_at },
          });

          // Invoke executor to continue from timeout node
          supabase.functions.invoke("flow-executor", {
            body: { execution_id: exec.id },
          }).catch((err: unknown) => console.error(`[check-flow-timeouts] executor error:`, err));
        } else {
          // No timeout route → mark as failed
          await supabase.from("flow_executions").update({
            status: "failed",
            completed_at: now,
            variables: { ...cleanVars, _error: "timeout_no_reply" },
          }).eq("id", exec.id);

          await supabase.from("flow_execution_logs").insert({
            execution_id: exec.id,
            node_id: waitingNodeId,
            action: "timeout_failed",
            result: { reason: "no_timeout_route", timeout_at: vars._timeout_at },
          });
        }
      } else if (waitingFor === "reply_or_timeout") {
        // Delay node reply_or_timeout mode
        const timeoutNext = vars._timeout_next;
        const delayNodeId = exec.current_node_id;
        const { _waiting_for, _timeout_at, _replied_next, _timeout_next, ...cleanVars } = vars;

        if (timeoutNext) {
          await supabase.from("flow_executions").update({
            status: "in_progress",
            current_node_id: timeoutNext,
            variables: cleanVars,
          }).eq("id", exec.id);

          await supabase.from("flow_execution_logs").insert({
            execution_id: exec.id,
            node_id: delayNodeId,
            action: "delay_timeout_expired",
            result: { advanced_to: timeoutNext },
          });

          supabase.functions.invoke("flow-executor", {
            body: { execution_id: exec.id },
          }).catch((err: unknown) => console.error(`[check-flow-timeouts] executor error:`, err));
        } else {
          await supabase.from("flow_executions").update({
            status: "failed",
            completed_at: now,
            variables: { ...cleanVars, _error: "delay_timeout" },
          }).eq("id", exec.id);
        }
      } else {
        // Fixed delay resume
        const { _resume_at, _delay_node_id, ...cleanVars } = vars;

        await supabase.from("flow_executions").update({
          status: "in_progress",
          variables: cleanVars,
        }).eq("id", exec.id);

        await supabase.from("flow_execution_logs").insert({
          execution_id: exec.id,
          node_id: _delay_node_id || exec.current_node_id,
          action: "delay_resumed",
          result: { resume_at: _resume_at },
        });

        supabase.functions.invoke("flow-executor", {
          body: { execution_id: exec.id },
        }).catch((err: unknown) => console.error(`[check-flow-timeouts] executor error:`, err));
      }

      processed++;
    }

    return json({ ok: true, processed });
  } catch (error: unknown) {
    console.error("[check-flow-timeouts] Error:", error);
    return new Response(JSON.stringify({ error: errorMessage(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

function json(data: unknown) {
  return new Response(JSON.stringify(data), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
