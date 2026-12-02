import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import type { ProviderConnection, ProviderId } from "@/lib/providers";

type ConnectAction =
  | { action: "save"; provider: ProviderId; api_key: string }
  | { action: "test"; provider: ProviderId }
  | { action: "toggle"; provider: ProviderId; enabled: boolean }
  | { action: "remove"; provider: ProviderId }
  | { action: "priority"; order: ProviderId[] };

interface ConnectResult {
  ok: boolean;
  message?: string;
  connection?: ProviderConnection;
}

async function callProviderConnect(body: ConnectAction): Promise<ConnectResult> {
  const { data, error } = await supabase.functions.invoke("provider-connect", { body });
  if (error) {
    // A função devolve { ok:false, message } com status 4xx; o SDK põe isso em error.context.
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const parsed = await ctx.json().catch(() => null);
      if (parsed?.message) return { ok: false, message: parsed.message };
    }
    return { ok: false, message: error.message };
  }
  return data as ConnectResult;
}

export function useProviders() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["provider-connections"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_connections")
        .select("provider, enabled, status, key_hint, account_info, phone_priority, last_tested_at, last_error");
      if (error) throw error;
      return (data ?? []) as unknown as ProviderConnection[];
    },
  });

  const mutation = useMutation({
    mutationFn: callProviderConnect,
    onSuccess: (result, vars) => {
      queryClient.invalidateQueries({ queryKey: ["provider-connections"] });
      if (vars.action === "priority") return;
      if (result.ok) toast.success(result.message || "Integração atualizada");
      else toastErro("atualizar a integração", result.message);
    },
    onError: (err: Error) => toastErro("atualizar a integração", err),
  });

  const byId = (id: ProviderId) => query.data?.find((c) => c.provider === id);

  return {
    connections: query.data ?? [],
    isLoading: query.isLoading,
    byId,
    run: mutation.mutateAsync,
    isRunning: mutation.isPending,
    runningVars: mutation.variables,
  };
}
