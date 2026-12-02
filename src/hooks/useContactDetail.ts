import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type ContactDetail = Tables<"contacts"> & { list: Pick<Tables<"contact_lists">, "id" | "name"> | null };
export type ContactMessage = Pick<
  Tables<"conversation_messages">,
  "id" | "direction" | "content" | "channel" | "status" | "created_at" | "error_message" | "media_url"
>;

export const MESSAGES_LIMIT = 200;

export function useContactDetail(contactId: string | undefined) {
  return useQuery({
    queryKey: ["contact", contactId],
    enabled: !!contactId,
    queryFn: async (): Promise<ContactDetail | null> => {
      const { data, error } = await supabase.from("contacts").select("*").eq("id", contactId as string).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      if (!data.list_id) return { ...data, list: null };
      const { data: list } = await supabase.from("contact_lists").select("id, name").eq("id", data.list_id).maybeSingle();
      return { ...data, list: list ?? null };
    },
  });
}

/** Histórico de mensagens do contato, da mais antiga para a mais nova. */
export function useContactMessages(contactId: string | undefined) {
  return useQuery({
    queryKey: ["contact", contactId, "messages"],
    enabled: !!contactId,
    queryFn: async (): Promise<ContactMessage[]> => {
      const { data, error } = await supabase
        .from("conversation_messages")
        .select("id, direction, content, channel, status, created_at, error_message, media_url")
        .eq("contact_id", contactId as string)
        .order("created_at", { ascending: false })
        .limit(MESSAGES_LIMIT);
      if (error) throw error;
      return [...(data ?? [])].reverse();
    },
  });
}
