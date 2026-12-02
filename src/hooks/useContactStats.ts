import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { summarizeContacts, type ContactStatsInput, type ContactSummary } from "@/lib/contactFields";

const PAGE = 1000;
export const STATS_MAX_ROWS = 50000;

interface StatsRow {
  source: string;
  status: string;
  score: number;
  phone: string;
  created_at: string;
  email: string | null;
}

// Tipo explícito: o parser de tipos do supabase-js estoura com o caminho json "->>".
const STATS_COLUMNS = "source, status, score, phone, created_at, email:custom_fields->>email";

export interface ContactStatsResult {
  summary: ContactSummary;
  /** true quando a base passou de STATS_MAX_ROWS e os números são de uma amostra */
  isTruncated: boolean;
}

/** Lê só as colunas leves de todos os contatos e monta os números da aba Contatos. */
export function useContactStats() {
  return useQuery({
    queryKey: ["contacts", "stats"],
    staleTime: 60_000,
    queryFn: async (): Promise<ContactStatsResult> => {
      const pages: ContactStatsInput[][] = [];
      let isTruncated = false;
      for (let from = 0; ; from += PAGE) {
        if (from >= STATS_MAX_ROWS) { isTruncated = true; break; }
        const { data, error } = await supabase
          .from("contacts")
          .select<string, StatsRow>(STATS_COLUMNS)
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = (data ?? []).map((r): ContactStatsInput => ({
          source: r.source,
          status: r.status,
          score: r.score,
          phone: r.phone,
          created_at: r.created_at,
          email: typeof r.email === "string" ? r.email : null,
        }));
        pages.push(rows);
        if (rows.length < PAGE) break;
      }
      return { summary: summarizeContacts(pages.flat()), isTruncated };
    },
  });
}
