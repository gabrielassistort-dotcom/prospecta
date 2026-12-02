import { useEffect, useId, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAwaitingReply } from "@/hooks/useAwaitingReply";
import { cn } from "@/lib/utils";

type InboundRow = { id?: string; contact_id?: string; direction?: string; content?: string | null; channel?: string | null };

const PREVIEW_CHARS = 90;
// Uma rajada (fluxo, áudio + texto) vira um aviso só por contato.
const SAME_CONTACT_WINDOW_MS = 20_000;

function preview(text: string | null | undefined): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "Mandou um arquivo ou áudio.";
  return t.length > PREVIEW_CHARS ? `${t.slice(0, PREVIEW_CHARS)}…` : `“${t}”`;
}

/**
 * Aviso em tempo real quando um lead responde (conversation_messages INSERT inbound).
 * Não renderiza nada: monte uma vez dentro do Router e do AuthProvider (no AppLayout).
 * Quem não é admin só é avisado dos próprios leads e dos sem dono.
 */
export default function ReplyAlerts() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, role } = useAuth();
  const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const lastByContact = useRef(new Map<string, number>());
  const scopeRef = useRef({ userId: user?.id ?? null, isAdmin: role === "admin" });

  useEffect(() => {
    scopeRef.current = { userId: user?.id ?? null, isAdmin: role === "admin" };
  }, [user, role]);

  useEffect(() => {
    if (!user) return;
    const onInbound = async (row: InboundRow) => {
      const contactId = row.contact_id;
      if (!contactId) return;
      ["awaiting-reply", "contacts", "contact", "lead-status-board", "dashboard-prospecting", "outreach-inbox"].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      );

      const now = Date.now();
      const last = lastByContact.current.get(contactId) ?? 0;
      if (now - last < SAME_CONTACT_WINDOW_MS) return;
      lastByContact.current.set(contactId, now);

      const { data: contact } = await supabase
        .from("contacts")
        .select("id, name, phone, owner_id")
        .eq("id", contactId)
        .maybeSingle();
      const scope = scopeRef.current;
      if (!scope.isAdmin && contact?.owner_id && contact.owner_id !== scope.userId) return;

      const name = contact?.name?.trim() || contact?.phone || "Um lead";
      toast(`${name} respondeu`, {
        description: preview(row.content),
        duration: 10_000,
        action: { label: "Responder", onClick: () => navigate(`/mensagens/inbox?contato=${contactId}`) },
      });
    };

    const channel = supabase
      .channel(`reply-alerts-${channelId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversation_messages", filter: "direction=eq.inbound" },
        (payload) => { void onInbound(payload.new as InboundRow); },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [channelId, navigate, queryClient, user]);

  return null;
}

/** Contador "aguardando sua resposta" para o item Caixa de entrada do menu. Some quando é zero. */
export function AwaitingReplyBadge({ className }: { className?: string }) {
  const { data } = useAwaitingReply();
  const count = data?.count ?? 0;
  if (count === 0) return null;
  const label = data?.isTruncated ? `${count}+` : String(count);
  return (
    <span
      className={cn("pill pill--solid ml-auto min-w-[20px] justify-center px-1.5 font-mono tabular-nums", className)}
      aria-label={`${label} aguardando sua resposta`}
      title="Leads que responderam e esperam você"
    >
      {count > 99 ? "99+" : label}
    </span>
  );
}
