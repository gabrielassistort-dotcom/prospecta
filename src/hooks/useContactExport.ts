import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type ExportContact = Tables<"contacts">;

export interface ExportFilters {
  /** "all", "none" (sem lista) ou o id da lista */
  listId: string;
  status: string;
  source: string;
  /** Só quem tem WhatsApp verificado ou e-mail válido (ZeroBounce ou domínio com MX). */
  verifiedOnly?: boolean;
  /** Pasta escolhida: ids das listas dela. Vale quando listId é "all". Vazio = pasta sem lista, nada a exportar. */
  folderListIds?: string[] | null;
}

// Filtro PostgREST do "só verificados": qualquer uma das três marcas em custom_fields.
export const VERIFIED_OR =
  "custom_fields->whatsapp_check->>status.eq.verificado,custom_fields->email_check->>verdict.eq.valid,custom_fields->email_domain_check->>status.eq.valido_dominio";

// O PostgREST corta em 1.000 linhas sem avisar; por isso a leitura é paginada.
const PAGE = 1000;
export const EXPORT_MAX_ROWS = 50000;

interface FilterStep {
  column: "list_id" | "status" | "source";
  value: string | null;
}

/** Traduz os filtros da tela em passos eq/is (null = "sem lista"). */
function filterSteps(f: ExportFilters): FilterStep[] {
  const steps: FilterStep[] = [];
  if (f.listId === "none") steps.push({ column: "list_id", value: null });
  else if (f.listId !== "all") steps.push({ column: "list_id", value: f.listId });
  if (f.status !== "all") steps.push({ column: "status", value: f.status });
  if (f.source !== "all") steps.push({ column: "source", value: f.source });
  return steps;
}

/** Listas da pasta, só quando a tela pediu a pasta inteira ("Todas as listas" dentro de uma pasta). */
const folderIds = (f: ExportFilters): string[] | null => (f.listId === "all" && f.folderListIds ? f.folderListIds : null);

export function useExportCount(filters: ExportFilters) {
  return useQuery({
    queryKey: ["contacts", "export-count", filters],
    queryFn: async (): Promise<number> => {
      const folder = folderIds(filters);
      if (folder && folder.length === 0) return 0;
      let query = supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        // Quem pediu para sair (opt-out, descadastro, bloqueio) nunca vai para o arquivo, qualquer que seja o filtro.
        .neq("status", "optout")
        .not("is_blacklisted", "is", true);
      for (const step of filterSteps(filters)) {
        query = step.value === null ? query.is(step.column, null) : query.eq(step.column, step.value);
      }
      if (folder) query = query.in("list_id", folder);
      if (filters.verifiedOnly) query = query.or(VERIFIED_OR);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** Busca todos os contatos do filtro, de 1.000 em 1.000, até EXPORT_MAX_ROWS. */
export async function fetchContactsForExport(filters: ExportFilters): Promise<ExportContact[]> {
  const folder = folderIds(filters);
  if (folder && folder.length === 0) return [];
  const pages: ExportContact[][] = [];
  for (let from = 0; from < EXPORT_MAX_ROWS; from += PAGE) {
    let query = supabase.from("contacts").select("*").neq("status", "optout").not("is_blacklisted", "is", true);
    for (const step of filterSteps(filters)) {
      query = step.value === null ? query.is(step.column, null) : query.eq(step.column, step.value);
    }
    if (folder) query = query.in("list_id", folder);
    if (filters.verifiedOnly) query = query.or(VERIFIED_OR);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    pages.push(rows);
    if (rows.length < PAGE) break;
  }
  return pages.flat();
}
