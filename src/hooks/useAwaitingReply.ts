import { useEffect, useId } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { isAwaitingReply } from "@/lib/contactFields";

export interface AwaitingContact {
  id: string;
  name: string;
  phone: string;
  company: string | null;
  owner_id: string | null;
  last_inbound_at: string;
  last_outbound_at: string | null;
}

export interface AwaitingReply {
  count: number;
  /** Os mais antigos esperando primeiro (quem espera há mais tempo). */
  contacts: AwaitingContact[];
  /** A janela lida bateu no teto: o número real pode ser maior. */
  isTruncated: boolean;
}

// O PostgREST não compara duas colunas: a lista sai das últimas entradas; o total, da RPC awaiting_reply_count.
const SCAN_LIMIT = 1000;

/**
 * Contatos que responderam e ainda não tiveram resposta (last_inbound_at > coalesce(last_outbound_at, -infinito)).
 * Quem não é admin vê os próprios leads e os sem dono. Atualiza a cada mensagem nova (realtime) e a cada minuto.
 */
export function useAwaitingReply() {
  const queryClient = useQueryClient();
  const { user, role } = useAuth();
  const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const isScoped = !!role && role !== "admin";

  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`awaiting-reply-${channelId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "conversation_messages" }, () => {
        queryClient.invalidateQueries({ queryKey: ["awaiting-reply"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [channelId, queryClient, user]);

  return useQuery({
    queryKey: ["awaiting-reply", isScoped ? user?.id : "all"],
    enabled: !!user,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AwaitingReply> => {
      let query = supabase
        .from("contacts")
        .select("id, name, phone, company, owner_id, last_inbound_at, last_outbound_at")
        .not("last_inbound_at", "is", null)
        .neq("status", "optout")
        .order("last_inbound_at", { ascending: false })
        .limit(SCAN_LIMIT);
      if (isScoped && user) query = query.or(`owner_id.eq.${user.id},owner_id.is.null`);
      // O total vem do banco (sem teto); a lista para o menu sai da janela recente.
      const [{ data, error }, countRes] = await Promise.all([
        query,
        supabase.rpc("awaiting_reply_count", isScoped && user ? { p_owner: user.id } : {}),
      ]);
      if (error) throw error;
      const rows = (data ?? []) as AwaitingContact[];
      const waiting = rows.filter(isAwaitingReply).reverse();
      const count = !countRes.error && typeof countRes.data === "number" ? countRes.data : waiting.length;
      return { count, contacts: waiting.slice(0, 50), isTruncated: countRes.error ? rows.length >= SCAN_LIMIT : false };
    },
  });
}
