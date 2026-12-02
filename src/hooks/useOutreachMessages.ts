// Mensagens da abordagem 1 a 1, lidas de conversation_messages (a mesma tabela do fluxo e do disparo).
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { sanitizeSearchTerm } from "@/lib/contactFields";
import {
  groupConversations,
  type OutreachChannel,
  type OutreachMessage,
  type OutreachStatus,
} from "@/components/mensagens/outreach";
import type { Json } from "@/integrations/supabase/types";

const SELECT = "*, contact:contacts(id, name, phone, company, custom_fields)";

function toMessages(rows: unknown[] | null): OutreachMessage[] {
  return (rows ?? []).map((r) => {
    const row = r as OutreachMessage & { metadata: Json };
    const meta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};
    return { ...row, metadata: meta };
  });
}

export interface OutreachFilters {
  direction?: "inbound" | "outbound";
  channel?: OutreachChannel;
  status?: OutreachStatus;
  source?: string;
  page?: number;
  pageSize?: number;
}

export function useOutreachMessages(filters: OutreachFilters = {}) {
  const { direction, channel, status, source, page = 1, pageSize = 25 } = filters;
  return useQuery({
    queryKey: ["outreach-messages", filters],
    queryFn: async () => {
      let q = supabase
        .from("conversation_messages")
        .select(SELECT, { count: "exact" })
        .order("created_at", { ascending: false })
        .range((page - 1) * pageSize, page * pageSize - 1);
      if (direction) q = q.eq("direction", direction);
      if (channel) q = q.eq("channel", channel);
      if (status) q = q.eq("status", status);
      if (source) q = q.eq("source", source);
      const { data, error, count } = await q;
      if (error) throw error;
      return { messages: toMessages(data), total: count ?? 0, page, pageSize };
    },
  });
}

// Enviados: tudo que saiu (abordagem, fluxo, disparo), filtrável por canal e origem.
export function useSentMessages(opts: { channel?: OutreachChannel; source?: string; page?: number }) {
  return useOutreachMessages({ direction: "outbound", ...opts });
}

// Fila: só o que falhou. Ao reenviar, a própria linha muda de status e sai daqui.
export function useFailedMessages(page = 1) {
  return useOutreachMessages({ direction: "outbound", status: "failed", page, pageSize: 50 });
}

// Caixa de entrada: as últimas respostas pelo WhatsApp, uma conversa por contato.
export function useInboxConversations() {
  return useQuery({
    queryKey: ["outreach-inbox"],
    queryFn: async () => {
      const { data: inbound, error } = await supabase
        .from("conversation_messages")
        .select(SELECT)
        .eq("direction", "inbound")
        .eq("channel", "whatsapp")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      const inRows = toMessages(inbound);
      const ids = [...new Set(inRows.map((m) => m.contact_id))];
      if (!ids.length) return [];

      // Nossas últimas mensagens para esses contatos, para saber o que ainda está sem resposta.
      const { data: outbound, error: outErr } = await supabase
        .from("conversation_messages")
        .select(SELECT)
        .eq("direction", "outbound")
        .eq("channel", "whatsapp")
        .in("contact_id", ids.slice(0, 200))
        .order("created_at", { ascending: false })
        .limit(600);
      if (outErr) throw outErr;

      const all = [...inRows, ...toMessages(outbound)].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return groupConversations(all);
    },
  });
}

export function useContactThread(contactId: string | null) {
  return useQuery({
    queryKey: ["outreach-thread", contactId],
    enabled: !!contactId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("conversation_messages")
        .select(SELECT)
        .eq("contact_id", contactId!)
        .eq("channel", "whatsapp")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return toMessages(data).reverse();
    },
  });
}

// Mensagem nova chegando pelo WhatsApp atualiza a lista e a conversa aberta.
export function useInboxRealtime() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("outreach-inbox"))
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversation_messages", filter: "direction=eq.inbound" },
        (payload) => {
          queryClient.invalidateQueries({ queryKey: ["outreach-inbox"] });
          const row = payload.new as { contact_id?: string };
          if (row?.contact_id) queryClient.invalidateQueries({ queryKey: ["outreach-thread", row.contact_id] });
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);
}

/* ── canais: o que está pronto para enviar ─────────────────────── */

export interface OutreachInstance {
  id: string;
  name: string;
  instance_name: string;
  phone_number: string | null;
  status: string;
  is_default: boolean;
}

export interface OutreachChannels {
  instances: OutreachInstance[];
  connectedInstances: OutreachInstance[];
  resendConnected: boolean;
  resendFromEmail: string;
  resendFromName: string;
}

// Lê só tabelas que qualquer usuário logado enxerga (nada de chave nem tela de admin).
export function useOutreachChannels() {
  return useQuery({
    queryKey: ["outreach-channels"],
    queryFn: async (): Promise<OutreachChannels> => {
      const [inst, conn, prefs] = await Promise.all([
        supabase
          .from("whatsapp_instances")
          .select("id, name, instance_name, phone_number, status, is_default")
          .eq("is_active", true)
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: true }),
        supabase.from("provider_connections").select("enabled, status").eq("provider", "resend").maybeSingle(),
        supabase.from("app_settings").select("key, value").in("key", ["resend_from_email", "resend_from_name"]),
      ]);
      if (inst.error) throw inst.error;
      const instances = (inst.data ?? []) as OutreachInstance[];
      const pref = new Map((prefs.data ?? []).map((r) => [r.key, (r.value || "").trim()]));
      return {
        instances,
        connectedInstances: instances.filter((i) => i.status === "connected"),
        resendConnected: !!conn.data?.enabled && conn.data?.status === "connected",
        resendFromEmail: pref.get("resend_from_email") || "",
        resendFromName: pref.get("resend_from_name") || "",
      };
    },
  });
}

export function isChannelReady(channel: "whatsapp" | "email", channels: OutreachChannels | undefined): boolean {
  if (!channels) return false;
  return channel === "whatsapp" ? channels.connectedInstances.length > 0 : channels.resendConnected;
}

/* ── contatos para compor ──────────────────────────────────────── */

export interface ComposeContact {
  id: string;
  name: string;
  phone: string;
  company: string | null;
  city: string | null;
  status: string;
  score: number;
  tags: string[] | null;
  list_id: string | null;
  is_blacklisted: boolean;
  custom_fields: Json;
}

export const COMPOSE_LIMIT = 500;

export function useComposeContacts(filters: { listId?: string; status?: string; search?: string }) {
  const { listId, status, search } = filters;
  return useQuery({
    queryKey: ["outreach-compose-contacts", listId ?? null, status ?? null, search ?? ""],
    queryFn: async () => {
      let q = supabase
        .from("contacts")
        .select("id, name, phone, company, city, status, score, tags, list_id, is_blacklisted, custom_fields")
        .eq("is_blacklisted", false)
        // Mesma regra do servidor: opt-out, bloqueado e descartado não aparecem para abordar.
        .not("status", "in", "(optout,perdido)")
        .order("score", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(COMPOSE_LIMIT);
      if (listId) q = q.eq("list_id", listId);
      if (status) q = q.eq("status", status);
      const term = sanitizeSearchTerm(search || "");
      if (term) q = q.or(`name.ilike.%${term}%,company.ilike.%${term}%,city.ilike.%${term}%,phone.ilike.%${term}%`);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as ComposeContact[];
    },
  });
}

export function useContactListOptions() {
  return useQuery({
    queryKey: ["outreach-contact-lists"],
    queryFn: async () => {
      const { data, error } = await supabase.from("contact_lists").select("id, name").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/* ── chamada das edge functions ───────────────────────────────── */

// A função responde { error } com status 4xx; o SDK põe o corpo em error.context.
export async function invokeOutreach<T = Record<string, unknown>>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const parsed = await ctx.json().catch(() => null);
      if (parsed?.error) throw new Error(parsed.error);
    }
    throw new Error(error.message || "Erro ao falar com o servidor");
  }
  return data as T;
}
