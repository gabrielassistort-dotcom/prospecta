import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert, TablesUpdate } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { CadenceTemplate, templateToSequence, templateToSteps } from "@/components/followup/cadenceTemplates";

// Formas dos campos JSON da sequência (colunas `Json` no banco).
export interface FollowupTriggerConfig {
  delay_hours?: number;
  keywords?: string[];
  audience?: string;
  template?: string;
  [key: string]: unknown;
}

export interface FollowupSendWindow {
  days?: boolean[];
  start?: string;
  end?: string;
  [key: string]: unknown;
}

export interface FollowupPostActions {
  on_convert?: string;
  on_no_reply?: string;
  [key: string]: unknown;
}

export interface FollowupFilters {
  include_tags?: string[];
  exclude_tags?: string[];
  [key: string]: unknown;
}

export interface FollowupSequence {
  id: string;
  name: string;
  description: string;
  status: string;
  trigger_type: string;
  trigger_config: FollowupTriggerConfig;
  filters: FollowupFilters;
  send_window: FollowupSendWindow;
  on_reply_behavior: string;
  max_attempts: number;
  ttl_days: number;
  min_interval_hours: number;
  post_actions: FollowupPostActions;
  campaign_id: string | null;
  flow_id: string | null;
  timezone: string;
  created_at: string;
  updated_at: string;
}

export type StepChannel = "whatsapp" | "email" | "linkedin_task" | "call_task" | "instagram_task";

export const STEP_CHANNEL_LABELS: Record<StepChannel, string> = {
  whatsapp: "WhatsApp",
  email: "E-mail",
  linkedin_task: "Tarefa LinkedIn",
  call_task: "Tarefa de ligação",
  instagram_task: "Tarefa Instagram",
};

export function isTaskChannel(channel: string | null | undefined): boolean {
  return channel === "linkedin_task" || channel === "call_task" || channel === "instagram_task";
}

export interface FollowupStep {
  id: string;
  sequence_id: string;
  position: number;
  channel: StepChannel;
  /** Assunto do e-mail ou título da tarefa. */
  subject: string | null;
  delay_value: number;
  delay_unit: string;
  delay_type: string;
  content_type: string;
  content: string;
  media_urls: string[];
  voice_profile_id: string | null;
  instance_id: string | null;
  ab_variants: unknown[];
  created_at: string;
  updated_at: string;
}

export interface FollowupEnrollment {
  id: string;
  sequence_id: string;
  contact_id: string;
  current_step: number;
  status: string;
  enrolled_at: string;
  next_send_at: string | null;
  completed_at: string | null;
  trigger_data: Record<string, unknown>;
  variables: Record<string, unknown>;
}

export interface FollowupLog {
  id: string;
  enrollment_id: string;
  step_position: number;
  action: string;
  reason: string;
  sent_at: string;
  message_id: string | null;
}

export function useFollowupSequences() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["followup_sequences"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("followup_sequences")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as FollowupSequence[];
    },
  });

  const createSequence = useMutation({
    mutationFn: async (seq: Partial<FollowupSequence>) => {
      const { data, error } = await supabase
        .from("followup_sequences")
        .insert(seq as TablesInsert<"followup_sequences">)
        .select()
        .single();
      if (error) throw error;
      return data as unknown as FollowupSequence;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["followup_sequences"] });
      toast.success("Sequência criada com sucesso");
    },
    onError: (e: Error) => toastErro("criar a sequência", e),
  });

  const updateSequence = useMutation({
    mutationFn: async ({ id, ...updates }: Partial<FollowupSequence> & { id: string }) => {
      const { error } = await supabase
        .from("followup_sequences")
        .update(updates as TablesUpdate<"followup_sequences">)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["followup_sequences"] });
      toast.success("Sequência atualizada");
    },
    onError: (e: Error) => toastErro("salvar a sequência", e),
  });

  const deleteSequence = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("followup_sequences")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["followup_sequences"] });
      toast.success("Sequência removida");
    },
    onError: (e: Error) => toastErro("excluir a sequência", e),
  });

  return { ...query, createSequence, updateSequence, deleteSequence };
}

export function useFollowupSteps(sequenceId: string | null) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["followup_steps", sequenceId],
    enabled: !!sequenceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("followup_steps")
        .select("*")
        .eq("sequence_id", sequenceId!)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as FollowupStep[];
    },
  });

  const upsertSteps = useMutation({
    mutationFn: async (steps: Partial<FollowupStep>[]) => {
      // delete existing then insert fresh
      if (sequenceId) {
        await supabase.from("followup_steps").delete().eq("sequence_id", sequenceId);
      }
      if (steps.length > 0) {
        const { error } = await supabase.from("followup_steps").insert(steps as TablesInsert<"followup_steps">[]);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["followup_steps", sequenceId] });
    },
    onError: (e: Error) => toastErro("salvar as etapas", e),
  });

  return { ...query, upsertSteps };
}

export function useFollowupEnrollments(sequenceId?: string) {
  return useQuery({
    queryKey: ["followup_enrollments", sequenceId],
    queryFn: async () => {
      let q = supabase.from("followup_enrollments").select("*").order("enrolled_at", { ascending: false });
      if (sequenceId) q = q.eq("sequence_id", sequenceId);
      const { data, error } = await q.limit(500);
      if (error) throw error;
      return (data || []) as unknown as FollowupEnrollment[];
    },
  });
}

export function useFollowupLogs(filters?: { sequenceId?: string; action?: string }) {
  return useQuery({
    queryKey: ["followup_logs", filters],
    queryFn: async () => {
      let q = supabase.from("followup_logs").select("*, followup_enrollments!inner(sequence_id, contact_id)").order("sent_at", { ascending: false });
      if (filters?.sequenceId) {
        q = q.eq("followup_enrollments.sequence_id", filters.sequenceId);
      }
      if (filters?.action) {
        q = q.eq("action", filters.action);
      }
      const { data, error } = await q.limit(200);
      if (error) throw error;
      return (data || []) as unknown as (FollowupLog & { followup_enrollments: { sequence_id: string; contact_id: string } })[];
    },
  });
}

// Cria a sequência de um modelo pronto (rascunho) com os passos. Se os passos falharem, desfaz a sequência.
export function useCreateFromTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ template, provaSocial }: { template: CadenceTemplate; provaSocial?: string }): Promise<FollowupSequence> => {
      const { data, error } = await supabase
        .from("followup_sequences")
        .insert(templateToSequence(template) as TablesInsert<"followup_sequences">)
        .select()
        .single();
      if (error) throw error;
      const seq = data as unknown as FollowupSequence;
      const steps = templateToSteps(template, { provaSocial }).map((s) => ({ ...s, sequence_id: seq.id }));
      const { error: stepsErr } = await supabase.from("followup_steps").insert(steps as TablesInsert<"followup_steps">[]);
      if (stepsErr) {
        await supabase.from("followup_sequences").delete().eq("id", seq.id);
        throw stepsErr;
      }
      return seq;
    },
    onSuccess: (seq) => {
      queryClient.invalidateQueries({ queryKey: ["followup_sequences"] });
      toast.success(`"${seq.name}" criada como rascunho. Revise, matricule uma lista e ative.`);
    },
    onError: (e: Error) => toastErro("criar a sequência pelo modelo", e),
  });
}

const PAGE = 1000;

// Matricula os contatos de uma lista (quem pode receber e ainda não passou pela sequência).
export function useEnrollList(sequenceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (listId: string): Promise<{ enrolled: number; skipped: number }> => {
      const contactIds: string[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("contacts")
          .select("id")
          .eq("list_id", listId)
          .eq("is_blacklisted", false)
          .not("status", "in", "(optout,perdido)")
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw error;
        contactIds.push(...(data || []).map((c) => c.id));
        if (!data || data.length < PAGE) break;
      }
      const already = new Set<string>();
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("followup_enrollments")
          .select("contact_id")
          .eq("sequence_id", sequenceId)
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw error;
        for (const r of data || []) already.add(r.contact_id);
        if (!data || data.length < PAGE) break;
      }
      const fresh = contactIds.filter((id) => !already.has(id));
      const now = new Date().toISOString();
      for (let i = 0; i < fresh.length; i += 200) {
        const rows = fresh.slice(i, i + 200).map((contact_id) => ({
          sequence_id: sequenceId, contact_id, current_step: 0, status: "active", next_send_at: now,
          trigger_data: { source: "lista", list_id: listId }, variables: {},
        }));
        const { error } = await supabase.from("followup_enrollments").insert(rows);
        if (error) throw error;
      }
      return { enrolled: fresh.length, skipped: contactIds.length - fresh.length };
    },
    onSuccess: ({ enrolled, skipped }) => {
      queryClient.invalidateQueries({ queryKey: ["followup_enrollments"] });
      toast.success(`${enrolled} contato${enrolled === 1 ? "" : "s"} matriculado${enrolled === 1 ? "" : "s"}${skipped ? ` · ${skipped} já estavam na sequência` : ""}.`);
    },
    onError: (e: Error) => toastErro("matricular a lista", e),
  });
}
