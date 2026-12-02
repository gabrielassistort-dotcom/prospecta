import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export interface OwnerOption {
  id: string;
  name: string;
  email: string | null;
}

/** Usuários que podem ser donos de lead. A RPC list_team devolve a equipe para qualquer logado (só nome e e-mail). */
export function useContactOwners() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["contact-owners", user?.id],
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OwnerOption[]> => {
      const { data, error } = await supabase.rpc("list_team");
      if (error) throw error;
      return (data ?? []).map((p) => ({
        id: p.id,
        name: (p.full_name || "").trim() || (p.email ?? "").split("@")[0] || "Sem nome",
        email: p.email,
      }));
    },
  });
}

/** Nome curto do dono para a tabela: "você" quando é o próprio usuário. */
export function ownerName(ownerId: string | null | undefined, owners: readonly OwnerOption[], userId: string | null | undefined): string {
  if (!ownerId) return "";
  if (ownerId === userId) return "você";
  return owners.find((o) => o.id === ownerId)?.name ?? "outro usuário";
}
