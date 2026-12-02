import { useQuery } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type RecentSearch = Pick<
  Tables<"lead_searches">,
  "id" | "name" | "source" | "status" | "audience" | "contacts_found" | "contacts_new" | "target_list_id" | "created_at" | "error_message"
>;

export interface ProspectingOverview {
  total: number;
  newThisWeek: number;
  enriched: number;
  enrichedPct: number;
  /** Contatos que já receberam ao menos uma mensagem (first_outbound_at). */
  contacted: number;
  /** Contatos que já responderam ao menos uma vez (first_reply_at), não mensagens. */
  replies: number;
  /** Contatos em reunião/visita ou venda. */
  meetings: number;
  recentSearches: RecentSearch[];
  /** Últimos 7 dias × os 7 anteriores, por contato: a home compara cada indicador com o período anterior. */
  periodo: Record<"replies" | "meetings" | "contacted" | "novos", { atual: number; anterior: number }>;
}

// Coluna de data que marca cada passo do funil.
const MARCOS = { replies: "first_reply_at", meetings: "first_meeting_at", contacted: "first_outbound_at", novos: "created_at" } as const;

const RECENT_SEARCHES = 5;

/** KPIs de prospecção do painel, por CONTATO: novos na semana, % enriquecidos, abordados, responderam e reuniões. */
export function useProspectingOverview() {
  return useQuery({
    queryKey: ["dashboard-prospecting"],
    refetchInterval: 30000,
    queryFn: async (): Promise<ProspectingOverview> => {
      const weekAgo = subDays(new Date(), 7).toISOString();
      const twoWeeksAgo = subDays(new Date(), 14).toISOString();
      const marcos = Object.entries(MARCOS) as Array<[keyof typeof MARCOS, string]>;
      const contar = (coluna: string, de: string, ate?: string) => {
        const q = supabase.from("contacts").select("id", { count: "exact", head: true }).gte(coluna, de);
        return ate ? q.lt(coluna, ate) : q;
      };
      const periodoRes = await Promise.all(marcos.flatMap(([, coluna]) => [contar(coluna, weekAgo), contar(coluna, twoWeeksAgo, weekAgo)]));
      const [totalRes, weekRes, enrichedRes, searchesRes, contactedRes, repliesRes, meetingsRes] = await Promise.all([
        supabase.from("contacts").select("id", { count: "exact", head: true }),
        supabase.from("contacts").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
        supabase.from("contacts").select("id", { count: "exact", head: true }).not("custom_fields->>enriched_at", "is", null),
        supabase
          .from("lead_searches")
          .select("id, name, source, status, audience, contacts_found, contacts_new, target_list_id, created_at, error_message")
          .order("created_at", { ascending: false })
          .limit(RECENT_SEARCHES),
        supabase.from("contacts").select("id", { count: "exact", head: true }).not("first_outbound_at", "is", null),
        supabase.from("contacts").select("id", { count: "exact", head: true }).not("first_reply_at", "is", null),
        supabase.from("contacts").select("id", { count: "exact", head: true }).in("status", ["reuniao", "venda"]),
      ]);
      const failed = [totalRes, weekRes, enrichedRes, searchesRes, contactedRes, repliesRes, meetingsRes, ...periodoRes].find((r) => r.error);
      if (failed?.error) throw failed.error;

      const total = totalRes.count ?? 0;
      const enriched = enrichedRes.count ?? 0;
      return {
        total,
        newThisWeek: weekRes.count ?? 0,
        enriched,
        enrichedPct: total > 0 ? Math.round((enriched / total) * 100) : 0,
        contacted: contactedRes.count ?? 0,
        replies: repliesRes.count ?? 0,
        meetings: meetingsRes.count ?? 0,
        recentSearches: searchesRes.data ?? [],
        periodo: Object.fromEntries(
          marcos.map(([k], i) => [k, { atual: periodoRes[2 * i].count ?? 0, anterior: periodoRes[2 * i + 1].count ?? 0 }]),
        ) as ProspectingOverview["periodo"],
      };
    },
  });
}
