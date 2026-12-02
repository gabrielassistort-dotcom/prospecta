import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { Audience } from "@/lib/providers";
import type { SearchConfig } from "@/lib/playbooks";

// ICP salvo (icp_presets): público, fontes e filtros da Nova busca, para reusar com um clique.
export interface IcpPreset {
  id: string;
  name: string;
  audience: Audience;
  sources: string[];
  config: SearchConfig;
  is_playbook: boolean;
  created_at: string;
}

export interface SaveIcpInput {
  name: string;
  audience: Audience;
  sources: string[];
  config: SearchConfig;
}

const KEY = ["icp-presets"];

// Volume, enriquecimento e nome da busca são da execução, não do ICP: ficam de fora.
export function presetConfig(config: SearchConfig): SearchConfig {
  const { volume: _v, enrichment: _e, ...rest } = config;
  return rest;
}

export function useIcpPresets() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<IcpPreset[]> => {
      const { data, error } = await supabase
        .from("icp_presets")
        .select("id, name, audience, sources, config, is_playbook, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []).map((r) => ({
        ...r,
        audience: r.audience === "b2c" ? "b2c" : "b2b",
        config: (r.config || {}) as SearchConfig,
      }));
    },
  });

  const save = useMutation({
    mutationFn: async (input: SaveIcpInput) => {
      const name = input.name.trim();
      if (!name) throw new Error("Dê um nome ao ICP.");
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from("icp_presets").insert({
        name: name.slice(0, 120),
        audience: input.audience,
        sources: input.sources,
        config: presetConfig(input.config) as Json,
        created_by: auth.user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY });
      toast.success("ICP salvo");
    },
    onError: (e: Error) => toastErro("salvar o ICP", e),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("icp_presets").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
    onError: (e: Error) => toastErro("remover o ICP", e),
  });

  return { presets: query.data || [], isLoading: query.isLoading, save, remove };
}
