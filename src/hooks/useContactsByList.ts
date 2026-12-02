import { useEffect } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { ownerClause, sanitizeSearchTerm } from "@/lib/contactFields";

export type ContactRow = Tables<"contacts">;
export type ContactListRow = Tables<"contact_lists">;

export interface ContactFilters {
  search?: string;
  status?: string;
  source?: string;
  /** "all", "mine", "none" ou o id do usuário */
  owner?: string;
  userId?: string | null;
  page?: number;
  pageSize?: number;
}

export interface ContactPage {
  contacts: ContactRow[];
  total: number;
}

const ALL = "all";

export function useContactList(listId: string | undefined) {
  return useQuery({
    queryKey: ["contact-list", listId],
    enabled: !!listId,
    queryFn: async (): Promise<ContactListRow | null> => {
      const { data, error } = await supabase.from("contact_lists").select("*").eq("id", listId as string).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

const ID_PAGE = 1000;

/** Ids de todos os contatos da lista que passam nos filtros (todas as páginas, não só a visível). */
export async function fetchContactIdsByList(listId: string, filters: ContactFilters = {}): Promise<string[]> {
  const { search = "", status = ALL, source = ALL, owner = ALL, userId = null } = filters;
  const ownerFilter = ownerClause(owner, userId);
  const term = sanitizeSearchTerm(search);
  const ids: string[] = [];
  for (let from = 0; ; from += ID_PAGE) {
    // Mesmos filtros de useContactsByList: o "selecionar todos" pega o que a tela está mostrando.
    let query = supabase
      .from("contacts")
      .select("id")
      .eq("list_id", listId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + ID_PAGE - 1);
    if (status !== ALL) query = query.eq("status", status);
    if (source !== ALL) query = query.eq("source", source);
    if (ownerFilter?.kind === "null") query = query.is("owner_id", null);
    if (ownerFilter?.kind === "eq") query = query.eq("owner_id", ownerFilter.id);
    if (term) query = query.or(`name.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term}%,city.ilike.%${term}%`);

    const { data, error } = await query;
    if (error) throw error;
    const rows = data ?? [];
    ids.push(...rows.map((r) => r.id));
    if (rows.length < ID_PAGE) return ids;
  }
}

/** Contatos de uma lista, paginados e filtrados no banco. */
export function useContactsByList(listId: string | undefined, filters: ContactFilters = {}) {
  const queryClient = useQueryClient();
  const { search = "", status = ALL, source = ALL, owner = ALL, userId = null, page = 1, pageSize = 25 } = filters;
  const ownerFilter = ownerClause(owner, userId);
  const ownerKey = ownerFilter ? (ownerFilter.kind === "null" ? "none" : ownerFilter.id) : ALL;

  useEffect(() => {
    if (!listId) return;
    const channel = supabase
      .channel(`list-contacts-${listId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts", filter: `list_id=eq.${listId}` }, () => {
        queryClient.invalidateQueries({ queryKey: ["contacts", "by-list", listId] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [listId, queryClient]);

  return useQuery({
    queryKey: ["contacts", "by-list", listId, { search, status, source, owner: ownerKey, page, pageSize }],
    enabled: !!listId,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ContactPage> => {
      const from = (page - 1) * pageSize;
      let query = supabase
        .from("contacts")
        .select("*", { count: "exact" })
        .eq("list_id", listId as string)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);

      if (status !== ALL) query = query.eq("status", status);
      if (source !== ALL) query = query.eq("source", source);
      if (ownerFilter?.kind === "null") query = query.is("owner_id", null);
      if (ownerFilter?.kind === "eq") query = query.eq("owner_id", ownerFilter.id);
      const term = sanitizeSearchTerm(search);
      if (term) query = query.or(`name.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term}%,city.ilike.%${term}%`);

      const { data, error, count } = await query;
      if (error) throw error;
      return { contacts: data ?? [], total: count ?? 0 };
    },
  });
}

/** Todas as listas (só id, nome e origem), para seletores. */
export function useContactListOptions() {
  return useQuery({
    queryKey: ["contact-lists", "options"],
    queryFn: async (): Promise<Array<Pick<ContactListRow, "id" | "name" | "source" | "created_at" | "folder_id">>> => {
      const { data, error } = await supabase
        .from("contact_lists")
        .select("id, name, source, created_at, folder_id")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}
