import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { useEffect, useCallback } from "react";
import type { Json } from "@/integrations/supabase/types";
import type { SearchConfig } from "@/lib/playbooks";
import { scheduleFields } from "@/lib/searchSchedule";
import { splitResults } from "@/lib/searchResults";

/** Um contato achado pela busca (item de lead_searches.result_data). */
export interface LeadSearchResult {
  name?: string;
  title?: string;
  seniority?: string;
  phone?: string;
  email?: string;
  city?: string;
  company?: string;
  organization_name?: string;
  linkedin_url?: string;
  instagram?: string;
  website?: string;
  industry?: string;
  revenue?: string;
  employees_count?: string;
  company_description?: string;
  company_linkedin?: string;
  company_phone?: string;
  company_email?: string;
  company_address?: string;
  company_services?: string;
  whatsapp_site?: string;
  facebook?: string;
  founding_year?: string;
  ai_score?: number;
  ai_summary?: string;
  ai_insights?: string;
  ai_tags?: string[];
  _source?: string;
  _lead_company_id?: string;
  /** Contato que a busca gravou na base (contacts.id). */
  _contact_id?: string;
  [key: string]: unknown;
}

export interface LeadSearch {
  id: string;
  name: string;
  source: string;
  config: SearchConfig;
  status: string;
  target_list_id: string | null;
  contacts_found: number;
  contacts_new: number;
  contacts_enriched: number;
  result_data: LeadSearchResult[] | Record<string, unknown> | null;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  created_at: string;
  updated_at: string;
  enrich_step: string | null;
  enrich_cursor: number | null;
  enrich_run_id: string | null;
  enrich_heartbeat: string | null;
  audience?: string;
  source_reports?: { source: string; found: number; error?: string | null }[];
  schedule_minutes?: number | null;
  next_run_at?: string | null;
  last_run_at?: string | null;
  runs_count?: number;
}

export function useLeadSearches() {
  const queryClient = useQueryClient();

  const searchesQuery = useQuery({
    queryKey: ["lead-searches"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lead_searches")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as LeadSearch[];
    },
  });

  // Realtime — invalidate on any change to lead_searches
  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("lead-searches-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_searches" }, () => {
        queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  // Also subscribe to lead_companies changes for enrichment detail updates
  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("lead-companies-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_companies" }, () => {
        queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const createSearch = useMutation({
    mutationFn: async (params: {
      name: string;
      source: string;
      audience?: "b2b" | "b2c";
      config: SearchConfig;
      target_list_id?: string | null;
      autoExecute?: boolean;
      /** Repetir a busca a cada N minutos (15..10080). Vazio: roda uma vez. */
      scheduleMinutes?: number | null;
    }) => {
      const { data, error } = await supabase
        .from("lead_searches")
        .insert({
          name: params.name,
          source: params.source,
          audience: params.audience || "b2b",
          config: params.config as Json,
          target_list_id: params.target_list_id || null,
          status: params.autoExecute ? "pending" : "draft",
          ...scheduleFields(params.scheduleMinutes ?? null),
        })
        .select()
        .single();
      if (error) throw error;

      const search = data as unknown as LeadSearch;

      if (params.autoExecute) {
        supabase.functions
          .invoke("lead-search-execute", { body: { searchId: search.id } })
          .then((res) => {
            if (res.error) console.error("Lead search execution error:", res.error);
          });
      }

      return search;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      toast.success("Busca criada!");
    },
    onError: (err: Error) => toastErro("criar a busca", err),
  });

  const executeSearch = useMutation({
    mutationFn: async (id: string) => {
      await supabase.from("lead_searches").update({ status: "pending" }).eq("id", id);
      const { error } = await supabase.functions.invoke("lead-search-execute", { body: { searchId: id } });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      toast.success("Busca iniciada!");
    },
    onError: (err: Error) => toastErro("rodar a busca", err),
  });

  // Parar a repetição: a busca e os leads ficam; só deixa de rodar sozinha.
  const stopSchedule = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("lead_searches").update(scheduleFields(null)).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      toast.success("A busca não repete mais. Os leads que ela trouxe continuam na base.");
    },
    onError: (err: Error) => toastErro("parar a repetição", err),
  });

  const deleteSearch = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("lead_searches").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      toast.success("Busca removida");
    },
    onError: (err: Error) => toastErro("excluir a busca", err),
  });

  // Exclui itens do resultado e, junto, os contatos que a busca gravou na base. É definitivo.
  const removeResults = useMutation({
    mutationFn: async ({ searchId, keys }: { searchId: string; keys: string[] }): Promise<number> => {
      // Lê de novo: o resultado na tela pode estar atrás do banco.
      const { data: row, error: readError } = await supabase
        .from("lead_searches").select("status, result_data").eq("id", searchId).single();
      if (readError) throw readError;
      if (row.status === "running" || row.status === "enriching" || row.status === "pending") {
        throw new Error("a busca ainda está rodando; espere ela terminar para excluir resultados");
      }
      const results = (Array.isArray(row.result_data) ? row.result_data : []) as LeadSearchResult[];
      const { keep, removed, contactIds } = splitResults(results, new Set(keys));
      if (removed === 0) return 0;
      // Contatos primeiro: se falhar no meio, o item continua no resultado e dá para tentar de novo.
      for (let i = 0; i < contactIds.length; i += 200) {
        const { error } = await supabase.from("contacts").delete().in("id", contactIds.slice(i, i + 200));
        if (error) throw error;
      }
      const { error } = await supabase.from("lead_searches")
        .update({ result_data: keep as unknown as Json, contacts_found: keep.length }).eq("id", searchId);
      if (error) throw error;
      return removed;
    },
    onSuccess: (removed) => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
      if (removed === 0) toast.info("Esses resultados já não estavam mais na busca.");
      else toast.success(removed === 1 ? "1 contato excluído da busca e da base" : `${removed} contatos excluídos da busca e da base`);
    },
    onError: (err: Error) => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      toastErro("excluir os resultados", err);
    },
  });

  const enrichSearch = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.functions.invoke("lead-enrich-ai", { body: { searchId: id } });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      toast.success("Enriquecimento iniciado!");
    },
    onError: (err: Error) => toastErro("enriquecer os leads", err),
  });

  // Resume enrichment from last checkpoint (same as enrich but explicitly for stale/stuck searches)
  const resumeEnrichment = useMutation({
    mutationFn: async (id: string) => {
      // Reset heartbeat to signal a fresh attempt, keep cursor/step intact
      await supabase.from("lead_searches").update({
        enrich_heartbeat: new Date().toISOString(),
      }).eq("id", id);
      const { error } = await supabase.functions.invoke("lead-enrich-ai", { body: { searchId: id } });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-searches"] });
      toast.success("Enriquecimento retomado do último checkpoint!");
    },
    onError: (err: Error) => toastErro("retomar o enriquecimento", err),
  });

  const searches = searchesQuery.data ?? [];
  const stats = {
    totalFound: searches.reduce((s, j) => s + j.contacts_found, 0),
    totalNew: searches.reduce((s, j) => s + j.contacts_new, 0),
    activeSearches: searches.filter((j) => j.status === "running" || j.status === "pending" || j.status === "enriching").length,
    totalSearches: searches.length,
  };

  // Helper to check if a search is stuck
  const isSearchStuck = useCallback((search: LeadSearch): boolean => {
    if (search.status !== "enriching") return false;
    if (!search.enrich_heartbeat) return true;
    return (Date.now() - new Date(search.enrich_heartbeat).getTime()) > 3 * 60 * 1000;
  }, []);

  return {
    searches, stats, isLoading: searchesQuery.isLoading,
    createSearch, executeSearch, deleteSearch, removeResults, enrichSearch, resumeEnrichment, stopSchedule,
    isSearchStuck,
  };
}
