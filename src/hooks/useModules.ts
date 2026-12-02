import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ALL_ENABLED, moduleStateFromRows, type ModuleKey, type ModuleState } from "@/lib/modules";
import { useAuth } from "@/hooks/useAuth";

export const MODULES_QUERY_KEY = ["app-modules"] as const;

export function useModules() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const query = useQuery({
    queryKey: MODULES_QUERY_KEY,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("app_modules").select("key, enabled");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Falha na leitura (tabela ainda não existe) não esconde nada: tudo ligado.
  const state: ModuleState = useMemo(() => (query.isError ? ALL_ENABLED : moduleStateFromRows(query.data)), [query.data, query.isError]);
  const enabled = useCallback((key: ModuleKey) => state[key], [state]);

  const set = useCallback(async (patch: Partial<ModuleState>) => {
    const rows = (Object.entries(patch) as [ModuleKey, boolean][]).map(([key, value]) => ({
      key, enabled: value, updated_at: new Date().toISOString(), updated_by: user?.id ?? null,
    }));
    if (!rows.length) return;
    const { error } = await supabase.from("app_modules").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);
    await queryClient.invalidateQueries({ queryKey: MODULES_QUERY_KEY });
  }, [queryClient, user?.id]);

  return { state, enabled, set, isLoading: query.isLoading };
}
