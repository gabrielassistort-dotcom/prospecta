// Contatos que o Compor não deixa marcar, com o motivo: opt-out, perdido, bloqueado (fora da lista principal)
// e, entre os carregados, telefone geral da empresa ou número na supressão.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeSearchTerm } from "@/lib/contactFields";
import type { ComposeContact } from "@/hooks/useOutreachMessages";
import { fetchSuppressedPhones } from "./suppression";

const BLOCKED_LIMIT = 25;
const COLUMNS = "id, name, phone, company, city, status, score, tags, list_id, is_blacklisted, custom_fields";

export function useComposeBlocked(filters: { listId?: string; status?: string; search?: string }) {
  const { listId, status, search } = filters;
  return useQuery({
    queryKey: ["outreach-compose-blocked", listId ?? null, status ?? null, search ?? ""],
    queryFn: async (): Promise<ComposeContact[]> => {
      const term = sanitizeSearchTerm(search || "");
      // O filtro de status da tela (padrão "novo") não vale para a busca por status barrado:
      // opt-out e perdido têm status próprio e sumiriam sempre.
      const base = (withStatus = true) => {
        let q = supabase.from("contacts").select(COLUMNS).order("updated_at", { ascending: false }).limit(BLOCKED_LIMIT);
        if (listId) q = q.eq("list_id", listId);
        if (withStatus && status) q = q.eq("status", status);
        if (term) q = q.or(`name.ilike.%${term}%,company.ilike.%${term}%,city.ilike.%${term}%,phone.ilike.%${term}%`);
        return q;
      };
      // Duas consultas (status e bloqueio) para não misturar dois filtros "ou" na mesma chamada.
      const [byStatus, byBlacklist] = await Promise.all([
        base(false).in("status", ["optout", "perdido"]),
        base().eq("is_blacklisted", true),
      ]);
      if (byStatus.error) throw byStatus.error;
      if (byBlacklist.error) throw byBlacklist.error;
      const map = new Map<string, ComposeContact>();
      for (const c of [...(byStatus.data ?? []), ...(byBlacklist.data ?? [])]) map.set(c.id, c as ComposeContact);
      return [...map.values()];
    },
  });
}

// Números carregados que estão na supressão (só o canal WhatsApp confere por telefone).
export function useSuppressedPhones(phones: string[], enabled: boolean) {
  const key = phones.slice().sort().join(",");
  return useQuery({
    queryKey: ["outreach-compose-suppressed", key],
    enabled: enabled && phones.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchSuppressedPhones(phones),
  });
}
