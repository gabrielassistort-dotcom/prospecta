import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type LeadSearchRow = Tables<"lead_searches">;

export const RUNNING_SEARCH_STATUSES: readonly string[] = ["pending", "running", "enriching"];

/** Histórico das buscas que alimentaram uma lista (mais recente primeiro). */
export function useSearchesByList(listId: string | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!listId) return;
    const channel = supabase
      .channel(`list-searches-${listId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_searches", filter: `target_list_id=eq.${listId}` }, () => {
        queryClient.invalidateQueries({ queryKey: ["lead-searches", "by-list", listId] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [listId, queryClient]);

  return useQuery({
    queryKey: ["lead-searches", "by-list", listId],
    enabled: !!listId,
    queryFn: async (): Promise<LeadSearchRow[]> => {
      const { data, error } = await supabase
        .from("lead_searches")
        .select("*")
        .eq("target_list_id", listId as string)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
}
