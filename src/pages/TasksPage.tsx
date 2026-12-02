import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, ExternalLink, Phone, SkipForward, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { explicarErro } from "@/lib/erros";
import PageHeader from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/useAuth";
import {
  defaultOutcome,
  groupTasks,
  outcomeLabel,
  outcomesFor,
  SdrTask,
  SdrTaskType,
  SUPPRESS_OUTCOMES,
  TASK_OUTCOME_HINTS,
  TaskBucket,
  TaskOutcome,
  taskMessage,
  taskProfileUrl,
  taskTelHref,
  useSdrTasks,
} from "@/hooks/useSdrTasks";

const TYPE_LABEL: Record<SdrTaskType, string> = {
  linkedin_connect: "linkedin · convite",
  linkedin_message: "linkedin · mensagem",
  call: "ligação",
  instagram_dm: "instagram",
  custom: "tarefa",
};

const BUCKETS: { key: TaskBucket; title: string; empty: string }[] = [
  { key: "overdue", title: "Atrasadas", empty: "Nada atrasado." },
  { key: "today", title: "Hoje", empty: "Nenhuma tarefa para hoje." },
  { key: "upcoming", title: "Próximas", empty: "Nada agendado para os próximos dias." },
];

function dueLabel(dueAt: string, bucket: TaskBucket): string {
  const d = new Date(dueAt);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (bucket === "today") return time;
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${time}`;
}

interface RowProps {
  task: SdrTask;
  bucket: TaskBucket;
  busy: boolean;
  onDone: (task: SdrTask, outcome: TaskOutcome) => void;
  onSkip: (task: SdrTask) => void;
}

function TaskRow({ task, bucket, busy, onDone, onSkip }: RowProps) {
  const [expanded, setExpanded] = useState(false);
  const profile = taskProfileUrl(task);
  const tel = task.type === "call" ? taskTelHref(task) : null;
  const message = taskMessage(task.body);
  const contactName = task.contacts?.name || "Contato";
  const quick = defaultOutcome(task.type);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success("Mensagem copiada");
    } catch {
      toast.error("Não deu para copiar. Selecione o texto e copie à mão.");
    }
  };

  return (
    <li className="row-wash px-4 py-3 border-b border-[var(--via-navy-06)] last:border-b-0">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pill pill--soft">{TYPE_LABEL[task.type] || task.type}</span>
            <span className={`font-mono text-[12px] tabular-nums ${bucket === "overdue" ? "text-destructive" : "text-[var(--via-ink-3)]"}`}>
              {dueLabel(task.due_at, bucket)}
            </span>
          </div>
          <p className="text-[14px] font-medium tracking-[-0.012em] text-foreground mt-1 truncate">{task.title}</p>
          <p className="text-[13px] text-muted-foreground truncate">
            <Link to={`/contacts/${task.contact_id}`} className="hover:underline focus-visible:underline">{contactName}</Link>
            {task.contacts?.company ? ` · ${task.contacts.company}` : ""}
          </p>
          {message && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className={`mt-2 block w-full text-left text-[13.5px] leading-relaxed text-foreground/80 whitespace-pre-line rounded-[10px] bg-[var(--via-navy-04)] border border-[var(--via-navy-06)] px-3 py-2 ${expanded ? "" : "line-clamp-2"}`}
            >
              {message}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {profile && (
            <Button asChild variant="outline" size="sm">
              <a href={profile} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-4 h-4 mr-1" /> Abrir perfil</a>
            </Button>
          )}
          {tel && (
            <Button asChild variant="outline" size="sm">
              <a href={tel}><Phone className="w-4 h-4 mr-1" /> Ligar</a>
            </Button>
          )}
          {message && (
            <Button variant="ghost" size="sm" onClick={copy} aria-label={`Copiar mensagem para ${contactName}`}>
              <Copy className="w-4 h-4 mr-1" /> Copiar
            </Button>
          )}
          {quick && (
            <Button size="sm" disabled={busy} onClick={() => onDone(task, quick)} aria-label={`Concluir tarefa de ${contactName}: ${outcomeLabel(task.type, quick)}`}>
              <Check className="w-4 h-4 mr-1" /> Feito
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant={quick ? "outline" : "default"} disabled={busy} aria-label={quick ? `Outro desfecho para ${contactName}` : undefined}>
                {quick ? "Outro desfecho" : <><Check className="w-4 h-4 mr-1" /> Concluir</>} <ChevronDown className="w-3.5 h-3.5 ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Como foi? Fica no histórico do lead.</DropdownMenuLabel>
              {outcomesFor(task.type).map((o) => (
                <DropdownMenuItem key={o} onSelect={() => onDone(task, o)} className="flex-col items-start gap-0">
                  <span>{outcomeLabel(task.type, o)}</span>
                  <span className="text-[12px] text-muted-foreground">{TASK_OUTCOME_HINTS[o]}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onSkip(task)} aria-label={`Pular tarefa de ${contactName}`}>
            <SkipForward className="w-4 h-4 mr-1" /> Pular
          </Button>
        </div>
      </div>
    </li>
  );
}

export default function TasksPage() {
  const { user } = useAuth();
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const { data: tasks = [], isLoading, error, finish, suppress } = useSdrTasks({ mine: scope === "mine", userId: user?.id ?? null });
  const [pendingSuppress, setPendingSuppress] = useState<{ task: SdrTask; outcome: TaskOutcome } | null>(null);

  const groups = useMemo(() => groupTasks(tasks), [tasks]);
  const busy = finish.isPending || suppress.isPending;

  const handleDone = (task: SdrTask, outcome: TaskOutcome) => {
    finish.mutate({ id: task.id, status: "done", outcome }, {
      onSuccess: () => { if (SUPPRESS_OUTCOMES[outcome]) setPendingSuppress({ task, outcome }); },
    });
  };

  const confirmSuppress = () => {
    if (!pendingSuppress) return;
    suppress.mutate({ contactId: pendingSuppress.task.contact_id, outcome: pendingSuppress.outcome });
    setPendingSuppress(null);
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Cadência"
        title="Tarefas"
        description="LinkedIn, ligação e Instagram que as cadências deixaram para você fazer à mão, com a mensagem pronta. Concluir a tarefa registra o toque no histórico do lead; Respondeu encerra a cadência dele."
        meta={isLoading ? "carregando" : `${groups.overdue.length} atrasadas · ${groups.today.length} hoje · ${groups.upcoming.length} próximas`}
        actions={
          <ToggleGroup type="single" value={scope} onValueChange={(v) => v && setScope(v as "mine" | "all")} aria-label="Quais tarefas mostrar">
            <ToggleGroupItem value="mine" className="rounded-full px-4">Minhas</ToggleGroupItem>
            <ToggleGroupItem value="all" className="rounded-full px-4">Todas</ToggleGroupItem>
          </ToggleGroup>
        }
      />

      {error ? (
        <Card><CardContent className="py-8 text-center text-sm text-destructive">Não deu para carregar as tarefas. {explicarErro(error)}</CardContent></Card>
      ) : isLoading ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Carregando...</CardContent></Card>
      ) : tasks.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <p className="text-[14px] font-medium text-foreground">Nenhuma tarefa aberta</p>
            <p className="text-[13.5px] text-muted-foreground max-w-md mx-auto">
              {scope === "mine"
                ? "Você não tem tarefas. Veja as da equipe em Todas, ou ative uma cadência com passos de LinkedIn ou ligação em Follow-up."
                : "As tarefas aparecem quando uma cadência chega num passo de LinkedIn, ligação ou Instagram."}
            </p>
          </CardContent>
        </Card>
      ) : (
        BUCKETS.filter((b) => b.key !== "upcoming" || groups.upcoming.length > 0).map((b) => (
          <section key={b.key} aria-labelledby={`tasks-${b.key}`} className="space-y-2">
            <h2 id={`tasks-${b.key}`} className="eyebrow">
              {b.title} <span className="tabular-nums">({groups[b.key].length})</span>
            </h2>
            <Card className="overflow-hidden">
              <CardContent className="p-0">
                {groups[b.key].length === 0 ? (
                  <p className="px-4 py-5 text-[13.5px] text-muted-foreground">{b.empty}</p>
                ) : (
                  <ul>
                    {groups[b.key].map((t) => (
                      <TaskRow key={t.id} task={t} bucket={b.key} busy={busy} onDone={handleDone} onSkip={(task) => finish.mutate({ id: task.id, status: "skipped" })} />
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>
        ))
      )}

      <AlertDialog open={!!pendingSuppress} onOpenChange={(open) => { if (!open) setPendingSuppress(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tirar {pendingSuppress?.task.contacts?.name || "o contato"} de tudo?</AlertDialogTitle>
            <AlertDialogDescription>
              Com o número errado, o contato vai para a supressão: sai de todas as cadências e não recebe mais WhatsApp nem e-mail. Se o e-mail dele estiver certo, prefira corrigir o telefone no contato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Agora não</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSuppress} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Tirar de tudo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
