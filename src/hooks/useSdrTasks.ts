import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";

export type SdrTaskType = "linkedin_connect" | "linkedin_message" | "call" | "instagram_dm" | "custom";

export type TaskOutcome = "feito" | "conectou" | "respondeu" | "sem_resposta" | "numero_errado" | "pediu_sair";

export const TASK_OUTCOME_LABELS: Record<TaskOutcome, string> = {
  feito: "Feito, sem resposta ainda",
  conectou: "Conectou",
  respondeu: "Respondeu",
  sem_resposta: "Sem resposta",
  numero_errado: "Número errado",
  pediu_sair: "Pediu para sair",
};

// O que cada desfecho faz no histórico do lead (o banco grava a mensagem quando a tarefa é concluída).
export const TASK_OUTCOME_HINTS: Record<TaskOutcome, string> = {
  feito: "Registra o toque; a cadência segue",
  conectou: "Registra o toque; a cadência segue",
  respondeu: "Registra a resposta e encerra a cadência",
  sem_resposta: "Registra a tentativa; a cadência segue",
  numero_errado: "Não registra toque",
  pediu_sair: "Tira o contato de tudo (feito pelo banco)",
};

const OUTCOMES_BY_TYPE: Record<SdrTaskType, TaskOutcome[]> = {
  instagram_dm: ["feito", "respondeu", "pediu_sair"],
  linkedin_message: ["feito", "respondeu", "pediu_sair"],
  linkedin_connect: ["feito", "conectou", "respondeu", "pediu_sair"],
  call: ["conectou", "sem_resposta", "respondeu", "numero_errado", "pediu_sair"],
  custom: ["feito", "conectou", "respondeu", "sem_resposta", "numero_errado", "pediu_sair"],
};

export const CALL_OUTCOME_LABELS: Partial<Record<TaskOutcome, string>> = { conectou: "Atendeu" };

// Desfechos possíveis por tipo de tarefa, o padrão primeiro.
export function outcomesFor(type: SdrTaskType): TaskOutcome[] {
  return OUTCOMES_BY_TYPE[type] ?? OUTCOMES_BY_TYPE.custom;
}

// DM do Instagram e mensagem no LinkedIn: concluir com um clique registra "feito".
export function defaultOutcome(type: SdrTaskType): TaskOutcome | null {
  return type === "instagram_dm" || type === "linkedin_message" ? "feito" : null;
}

export function outcomeLabel(type: SdrTaskType, outcome: TaskOutcome): string {
  return (type === "call" && CALL_OUTCOME_LABELS[outcome]) || TASK_OUTCOME_LABELS[outcome];
}

// Desfechos que oferecem tirar o contato de tudo (supressão). "Pediu para sair" o banco já suprime
// na conclusão da tarefa; "número errado" não, então a tela pergunta.
export const SUPPRESS_OUTCOMES: Partial<Record<TaskOutcome, { reason: "optout" | "manual"; note: string }>> = {
  numero_errado: { reason: "manual", note: "número errado (tarefa do SDR)" },
};

export interface SdrTaskContact {
  id: string;
  name: string;
  phone: string;
  company: string | null;
  custom_fields: Record<string, unknown> | null;
}

export interface SdrTask {
  id: string;
  contact_id: string;
  enrollment_id: string | null;
  type: SdrTaskType;
  title: string;
  body: string;
  due_at: string;
  status: "open" | "done" | "skipped";
  outcome: string | null;
  owner_id: string | null;
  created_at: string;
  contacts: SdrTaskContact | null;
}

export type TaskBucket = "overdue" | "today" | "upcoming";

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function taskBucket(dueAt: string, now = new Date()): TaskBucket {
  const due = new Date(dueAt).getTime();
  const today = startOfDay(now);
  if (due < today) return "overdue";
  if (due < today + 86_400_000) return "today";
  return "upcoming";
}

export function groupTasks(tasks: SdrTask[], now = new Date()): Record<TaskBucket, SdrTask[]> {
  const out: Record<TaskBucket, SdrTask[]> = { overdue: [], today: [], upcoming: [] };
  for (const t of tasks) out[taskBucket(t.due_at, now)].push(t);
  return out;
}

const SHORTCUT_LINE = /^(Perfil:|Telefone:|Perfil não cadastrado)/;

// A mensagem para colar, sem a linha do atalho (perfil/telefone) que o processador acrescenta.
export function taskMessage(body: string): string {
  return body.split(/\n\n/).filter((p) => !SHORTCUT_LINE.test(p.trim())).join("\n\n").trim();
}

function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const v = raw.trim();
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function taskProfileUrl(task: Pick<SdrTask, "type" | "contacts">): string | null {
  const cf = task.contacts?.custom_fields || {};
  if (task.type === "instagram_dm") {
    const ig = cf.instagram || cf.instagram_url;
    if (typeof ig === "string" && ig.trim() && !/^https?:/i.test(ig.trim()) && !ig.includes("/")) {
      return `https://instagram.com/${ig.trim().replace(/^@/, "")}`;
    }
    return safeHttpUrl(ig);
  }
  if (task.type === "linkedin_connect" || task.type === "linkedin_message") return safeHttpUrl(cf.linkedin || cf.linkedin_url);
  return null;
}

export function taskTelHref(task: Pick<SdrTask, "contacts">): string | null {
  const digits = String(task.contacts?.phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? `tel:+${digits.length <= 11 ? `55${digits}` : digits}` : null;
}

const TASKS_KEY = ["sdr_tasks"];

export function useSdrTasks(filter: { mine: boolean; userId: string | null }) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: [...TASKS_KEY, filter.mine ? filter.userId : "all"],
    queryFn: async (): Promise<SdrTask[]> => {
      let q = supabase
        .from("sdr_tasks")
        .select("id, contact_id, enrollment_id, type, title, body, due_at, status, outcome, owner_id, created_at, contacts(id, name, phone, company, custom_fields)")
        .eq("status", "open")
        .order("due_at", { ascending: true })
        .limit(500);
      if (filter.mine && filter.userId) q = q.eq("owner_id", filter.userId);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []) as unknown as SdrTask[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("sdr-tasks-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "sdr_tasks" }, () => {
        queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const finish = useMutation({
    mutationFn: async ({ id, status, outcome }: { id: string; status: "done" | "skipped"; outcome?: TaskOutcome }) => {
      const { error } = await supabase
        .from("sdr_tasks")
        .update({ status, outcome: outcome ?? null, done_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      if (v.status === "skipped") toast.success("Tarefa pulada");
      else if (v.outcome === "pediu_sair") toast.success("Tarefa concluída. O contato saiu de todas as cadências e da base de envio.");
      else if (v.outcome === "respondeu") toast.success("Resposta registrada no histórico. A cadência deste lead foi encerrada.");
      else toast.success("Tarefa concluída e registrada no histórico do lead");
      if (v.outcome === "pediu_sair") queryClient.invalidateQueries({ queryKey: ["contacts"] });
    },
    onError: (e: Error) => toastErro("concluir a tarefa", e),
  });

  const suppress = useMutation({
    mutationFn: async ({ contactId, outcome }: { contactId: string; outcome: TaskOutcome }) => {
      const cfg = SUPPRESS_OUTCOMES[outcome];
      if (!cfg) return;
      const { error } = await supabase.rpc("suppress_contact", {
        p_contact_id: contactId, p_reason: cfg.reason, p_source: "sdr-task", p_note: cfg.note,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      toast.success("Contato tirado de todas as cadências e da base de envio.");
    },
    onError: (e: Error) => toastErro("tirar o contato das cadências", e),
  });

  return { ...query, finish, suppress };
}
