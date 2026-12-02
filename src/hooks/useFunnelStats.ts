import { useQuery } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import {
  funnelSourceRows, parseFunnelStats, summarizeProviderUsage,
  type FunnelSourceRow, type FunnelStats, type ProviderCostSummary, type ProviderUsageRow,
} from "@/lib/contactFields";

export const FUNNEL_PERIODS = [7, 30, 90] as const;
export type FunnelPeriod = (typeof FUNNEL_PERIODS)[number];

export interface FunnelReport extends FunnelStats {
  rows: FunnelSourceRow[];
  from: string;
  to: string;
}

function periodRange(days: number): { from: string; to: string } {
  const to = new Date();
  return { from: subDays(to, days).toISOString(), to: to.toISOString() };
}

/** Contatos com telefone por fonte, no mesmo recorte do funil (criados no período). */
async function countWithPhone(sources: string[], from: string, to: string): Promise<Record<string, number>> {
  const results = await Promise.all(
    sources.map(async (source) => {
      let query = supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .gte("created_at", from)
        .lt("created_at", to)
        .neq("phone", "");
      // funnel_stats junta fonte vazia em "manual"
      query = source === "manual" ? query.or('source.eq.manual,source.eq.""') : query.eq("source", source);
      const { count, error } = await query;
      if (error) throw error;
      return [source, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(results);
}

/**
 * Funil por contato (funnel_stats): abordados, responderam, reunião, venda, opt-out, mediana até a
 * 1ª resposta e custo por fonte. A base são os contatos criados no período.
 */
export function useFunnelStats(days: number) {
  return useQuery({
    queryKey: ["funnel-stats", days],
    staleTime: 60_000,
    queryFn: async (): Promise<FunnelReport> => {
      const { from, to } = periodRange(days);
      const { data, error } = await supabase.rpc("funnel_stats", { p_from: from, p_to: to });
      if (error) throw error;
      const stats = parseFunnelStats(data);
      const withPhone = await countWithPhone(stats.bySource.map((s) => s.source), from, to);
      return { ...stats, rows: funnelSourceRows(stats, withPhone), from, to };
    },
  });
}

const USAGE_PAGE = 1000;
const USAGE_MAX_PAGES = 20;

export interface ProviderCostReport extends ProviderCostSummary {
  rowsRead: number;
  /** Passou de 20 mil chamadas no período: a soma é parcial. */
  isTruncated: boolean;
}

/** Custo por provedor e operação a partir de provider_usage, paginado (o PostgREST corta em 1.000). */
export function useProviderCosts(days: number) {
  return useQuery({
    queryKey: ["provider-costs", days],
    staleTime: 60_000,
    queryFn: async (): Promise<ProviderCostReport> => {
      const { from, to } = periodRange(days);
      const rows: ProviderUsageRow[] = [];
      for (let page = 0; page < USAGE_MAX_PAGES; page += 1) {
        const start = page * USAGE_PAGE;
        const { data, error } = await supabase
          .from("provider_usage")
          .select("provider, operation, units, hits, est_usd")
          .gte("created_at", from)
          .lt("created_at", to)
          .order("created_at", { ascending: false })
          .range(start, start + USAGE_PAGE - 1);
        if (error) throw error;
        rows.push(...(data ?? []));
        if ((data ?? []).length < USAGE_PAGE) {
          return { ...summarizeProviderUsage(rows), rowsRead: rows.length, isTruncated: false };
        }
      }
      return { ...summarizeProviderUsage(rows), rowsRead: rows.length, isTruncated: true };
    },
  });
}
