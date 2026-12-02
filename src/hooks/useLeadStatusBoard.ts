import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { SELECTABLE_LEAD_STATUSES, type LeadStatus } from "@/lib/contactFields";

export type BoardContact = Pick<
  Tables<"contacts">,
  "id" | "name" | "phone" | "company" | "city" | "status" | "score" | "source" | "list_id" | "custom_fields" | "created_at" | "owner_id" | "last_inbound_at" | "last_outbound_at"
>;

export interface BoardColumn {
  status: LeadStatus;
  total: number;
  contacts: BoardContact[];
}

export const BOARD_CARDS_PER_COLUMN = 50;

const BOARD_COLUMNS =
  "id, name, phone, company, city, status, score, source, list_id, custom_fields, created_at, owner_id, last_inbound_at, last_outbound_at";

/** Kanban por contacts.status (as etapas do funil, sem opt-out): total real de cada coluna e os 50 mais recentes. */
export function useLeadStatusBoard() {
  return useQuery({
    queryKey: ["lead-status-board"],
    queryFn: async (): Promise<BoardColumn[]> => {
      const results = await Promise.all(
        SELECTABLE_LEAD_STATUSES.map((s) =>
          supabase
            .from("contacts")
            .select(BOARD_COLUMNS, { count: "exact" })
            .eq("status", s.value)
            .order("updated_at", { ascending: false })
            .limit(BOARD_CARDS_PER_COLUMN),
        ),
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;
      return SELECTABLE_LEAD_STATUSES.map((s, i) => ({
        status: s.value,
        total: results[i].count ?? 0,
        contacts: results[i].data ?? [],
      }));
    },
  });
}
