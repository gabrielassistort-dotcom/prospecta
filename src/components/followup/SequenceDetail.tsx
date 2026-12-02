import { useState } from "react";
import {
  FollowupSequence,
  isTaskChannel,
  STEP_CHANNEL_LABELS,
  StepChannel,
  useEnrollList,
  useFollowupSteps,
  useFollowupSequences,
} from "@/hooks/useFollowup";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/layout/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Clock,
  Calendar,
  Target,
  Zap,
  Pencil,
  Timer,
  Shield,
  ChevronRight,
  Play,
  Pause,
  RotateCw,
  Reply,
  Link2,
  Megaphone,
  Workflow,
  Layers,
  UserPlus,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface Props {
  sequence: FollowupSequence;
  onBack: () => void;
  onEdit?: (seq: FollowupSequence) => void;
  onManualEdit?: (seq: FollowupSequence) => void;
}

const triggerLabels: Record<string, string> = {
  manual: "Matrícula por lista",
  no_reply: "Sem resposta",
  delivered_not_read: "Entregue, não lido",
  read_no_reply: "Lido, sem resposta",
  pipeline_inactivity: "Inatividade no pipeline",
  deal_created: "Deal criado",
  deal_stage_change: "Mudança de etapa",
  deal_lost: "Deal perdido",
  keyword_reply: "Palavra-chave",
};

const statusConfig: Record<string, { label: string; className: string }> = {
  draft: { label: "rascunho", className: "pill text-muted-foreground" },
  active: { label: "ativa", className: "pill pill--soft" },
  paused: { label: "pausada", className: "pill border-dashed text-muted-foreground" },
};

const contentTypeLabels: Record<string, string> = {
  text: "Texto",
  spintax: "Spintax",
  ai_rewrite: "IA Rewrite",
  media: "Mídia",
  audio_tts: "Áudio TTS",
  ai_prompt: "IA Contextual",
};

const delayUnitLabels: Record<string, string> = {
  minutes: "minutos",
  hours: "horas",
  days: "dias",
};

const postActionLabels: Record<string, string> = {
  move_pipeline: "Mover no pipeline",
  add_tag: "Adicionar tag",
  notify: "Notificar",
  create_task: "Criar tarefa",
  tag_cold: "Marcar como frio",
  winback_list: "Lista de winback",
  nothing: "Nenhuma ação",
};

function InfoRow({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <div className="w-8 h-8 rounded-[10px] bg-[var(--via-navy-05)] flex items-center justify-center shrink-0 mt-0.5">
        <Icon className="w-4 h-4 text-muted-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm text-foreground mt-0.5">{value}</div>
      </div>
    </div>
  );
}

export default function SequenceDetail({ sequence, onBack, onEdit, onManualEdit }: Props) {
  const { data: steps = [], isLoading: stepsLoading } = useFollowupSteps(sequence.id);
  const { updateSequence } = useFollowupSequences();
  const [toggling, setToggling] = useState(false);
  const [running, setRunning] = useState(false);
  const sc = statusConfig[sequence.status] || statusConfig.draft;

  // Fetch linked campaign name
  const { data: linkedCampaign } = useQuery({
    queryKey: ["campaign_name", sequence.campaign_id],
    enabled: !!sequence.campaign_id,
    queryFn: async () => {
      const { data } = await supabase
        .from("broadcast_campaigns")
        .select("name, status")
        .eq("id", sequence.campaign_id!)
        .single();
      return data;
    },
  });

  // Fetch linked flow name
  const { data: linkedFlow } = useQuery({
    queryKey: ["flow_name", sequence.flow_id],
    enabled: !!sequence.flow_id,
    queryFn: async () => {
      const { data } = await supabase
        .from("flows")
        .select("name, status")
        .eq("id", sequence.flow_id!)
        .single();
      return data;
    },
  });

  const enrollList = useEnrollList(sequence.id);
  const [listId, setListId] = useState("");
  const { data: lists = [] } = useQuery({
    queryKey: ["contact_lists_enroll"],
    queryFn: async () => {
      const { data, error } = await supabase.from("contact_lists").select("id, name").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const sendWindow = sequence.send_window;
  const postActions = sequence.post_actions;
  const triggerConfig = sequence.trigger_config;
  const filters = sequence.filters;

  const dayNames = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const activeDays = (sendWindow?.days as boolean[])
    ?.map((active: boolean, i: number) => (active ? dayNames[i] : null))
    .filter(Boolean);

  const toggleStatus = async () => {
    setToggling(true);
    try {
      const newStatus = sequence.status === "active" ? "paused" : "active";
      await updateSequence.mutateAsync({ id: sequence.id, status: newStatus });
      toast.success(newStatus === "active" ? "Sequência ativada" : "Sequência pausada");
    } catch (e: unknown) {
      toastErro(sequence.status === "active" ? "pausar a sequência" : "ativar a sequência", e);
    } finally {
      setToggling(false);
    }
  };

  const runEnrollerAndProcessor = async () => {
    setRunning(true);
    try {
      const { data: d1, error: e1 } = await supabase.functions.invoke("followup-enroller");
      console.log("[followup] Enroller result:", d1, e1);
      const { data: d2, error: e2 } = await supabase.functions.invoke("followup-processor");
      console.log("[followup] Processor result:", d2, e2);
      toast.success(`Enroller: ${d1?.enrolled || 0} matriculados${d1?.reactivated ? ` · ${d1.reactivated} reativados` : ""} · Processor: ${d2?.processed || 0} processados`);
    } catch (e: unknown) {
      toastErro("rodar a sequência agora", e);
    } finally {
      setRunning(false);
    }
  };

  const [resetting, setResetting] = useState(false);
  const resetFollowupData = async () => {
    if (!confirm("Tem certeza? Isso vai apagar todos os enrollments e logs desta sequência. Essa ação é irreversível.")) return;
    setResetting(true);
    try {
      // Delete logs first (they reference enrollments)
      const { data: enrollments } = await supabase
        .from("followup_enrollments")
        .select("id")
        .eq("sequence_id", sequence.id);
      
      const enrollmentIds = (enrollments || []).map((e) => e.id);
      
      if (enrollmentIds.length > 0) {
        await supabase
          .from("followup_logs")
          .delete()
          .in("enrollment_id", enrollmentIds);
      }
      
      await supabase
        .from("followup_enrollments")
        .delete()
        .eq("sequence_id", sequence.id);
      
      toast.success(`${enrollmentIds.length} enrollments e logs removidos`);
    } catch (e: unknown) {
      toastErro("limpar as matrículas", e);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0 mt-5" aria-label="Voltar">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <PageHeader
          className="mb-0 flex-1 min-w-0"
          eyebrow="Sequência de follow-up"
          title={
            <span className="flex items-center gap-2 min-w-0">
              <span className="truncate">{sequence.name}</span>
              <span className={sc.className}>{sc.label}</span>
            </span>
          }
          description={sequence.description || undefined}
          actions={
        <div className="flex items-center gap-2">
          {onManualEdit && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onManualEdit(sequence)}
            >
              <Pencil className="w-4 h-4 mr-1" /> Editar manual
            </Button>
          )}
          {onEdit && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onEdit(sequence)}
            >
              <Layers className="w-4 h-4 mr-1" /> Editar com IA
            </Button>
          )}
          <Button
            variant={sequence.status === "active" ? "outline" : "default"}
            size="sm"
            onClick={toggleStatus}
            disabled={toggling}
          >
            {sequence.status === "active" ? (
              <><Pause className="w-4 h-4 mr-1" /> Pausar</>
            ) : (
              <><Play className="w-4 h-4 mr-1" /> Ativar</>
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={runEnrollerAndProcessor}
            disabled={running}
          >
            <RotateCw className={`w-4 h-4 mr-1 ${running ? "animate-spin" : ""}`} />
            Executar agora
          </Button>
           <Button
            variant="ghost"
            size="sm"
            onClick={resetFollowupData}
            disabled={resetting}
            className="text-destructive hover:text-destructive"
          >
            <RotateCw className={`w-4 h-4 mr-1 ${resetting ? "animate-spin" : ""}`} />
            Resetar dados
          </Button>
        </div>
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Config */}
        <Card className="glass-card">
          <CardContent className="p-5 space-y-1">
            <h3 className="eyebrow mb-3">Configuração</h3>

            <InfoRow
              icon={Zap}
              label="Gatilho"
              value={
                <div className="flex items-center gap-2">
                  <span className="pill pill--soft">
                    {(triggerLabels[sequence.trigger_type] || sequence.trigger_type || "").toLowerCase()}
                  </span>
                  {triggerConfig?.delay_hours && (
                    <span className="text-xs text-muted-foreground">após <span className="font-mono tabular-nums">{triggerConfig.delay_hours}h</span></span>
                  )}
                </div>
              }
            />

            {/* Associations */}
            {sequence.campaign_id && (
              <InfoRow
                icon={Megaphone}
                label="Campanha vinculada"
                value={
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{linkedCampaign?.name || sequence.campaign_id.slice(0, 8)}</span>
                    {linkedCampaign?.status && (
                      <span className="pill">{linkedCampaign.status}</span>
                    )}
                  </div>
                }
              />
            )}
            {sequence.flow_id && (
              <InfoRow
                icon={Workflow}
                label="Fluxo vinculado"
                value={
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{linkedFlow?.name || sequence.flow_id.slice(0, 8)}</span>
                    {linkedFlow?.status && (
                      <span className="pill">{linkedFlow.status}</span>
                    )}
                  </div>
                }
              />
            )}

            <InfoRow
              icon={Calendar}
              label="Janela de envio"
              value={
                <span>
                  {activeDays?.join(", ") || "Todos os dias"} · {sendWindow?.start || "08:00"} às {sendWindow?.end || "18:00"}
                </span>
              }
            />

            <InfoRow icon={Timer} label="Validade" value={`${sequence.ttl_days} dias`} />

            <InfoRow icon={Clock} label="Intervalo mínimo" value={`${sequence.min_interval_hours}h entre mensagens`} />

            <InfoRow icon={Target} label="Máx. tentativas" value={String(sequence.max_attempts)} />

            <InfoRow
              icon={Reply}
              label="Ao responder"
              value={
                <span className="text-[13px] text-foreground">
                  Sai da cadência na hora
                  <span className="block text-[12px] text-muted-foreground">Quem respondeu é conversa: segue 1 a 1, sem mensagem automática.</span>
                </span>
              }
            />
            <InfoRow
              icon={UserPlus}
              label="Matricular uma lista"
              value={
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={listId} onValueChange={setListId}>
                    <SelectTrigger className="h-8 w-full max-w-[220px] text-xs" aria-label="Lista para matricular">
                      <SelectValue placeholder="Escolha a lista" />
                    </SelectTrigger>
                    <SelectContent>
                      {lists.map((l: { id: string; name: string }) => (
                        <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" variant="outline" disabled={!listId || enrollList.isPending} onClick={() => enrollList.mutate(listId)}>
                    {enrollList.isPending ? "Matriculando..." : "Matricular"}
                  </Button>
                  <p className="w-full text-[11px] text-muted-foreground">
                    Entra quem pode receber e ainda não passou por esta sequência. Os envios começam quando a sequência estiver ativa.
                  </p>
                </div>
              }
            />

            {(filters?.include_tags?.length > 0 || filters?.exclude_tags?.length > 0) && (
              <InfoRow
                icon={Shield}
                label="Filtros"
                value={
                  <div className="flex flex-wrap gap-1">
                    {filters.include_tags?.map((t: string) => (
                      <span key={t} className="pill pill--soft">+{t}</span>
                    ))}
                    {filters.exclude_tags?.map((t: string) => (
                      <span key={t} className="pill pill--danger">−{t}</span>
                    ))}
                  </div>
                }
              />
            )}

            <Separator className="my-3" />

            <h3 className="eyebrow mb-2">Ações pós-sequência</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[10px] bg-[var(--via-navy-04)] border border-[var(--via-navy-06)] p-3">
                <p className="text-xs text-muted-foreground">Ao converter</p>
                <p className="text-sm font-medium text-foreground mt-0.5">
                  {postActionLabels[postActions?.on_convert] || postActions?.on_convert || "-"}
                </p>
              </div>
              <div className="rounded-[10px] bg-[var(--via-navy-04)] border border-[var(--via-navy-06)] p-3">
                <p className="text-xs text-muted-foreground">Sem resposta</p>
                <p className="text-sm font-medium text-foreground mt-0.5">
                  {postActionLabels[postActions?.on_no_reply] || postActions?.on_no_reply || "-"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right: Steps */}
        <Card className="glass-card">
          <CardContent className="p-5">
            <h3 className="eyebrow mb-4">
              Etapas <span className="tabular-nums">({steps.length})</span>
            </h3>

            {stepsLoading ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Carregando...</p>
            ) : steps.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Nenhuma etapa configurada</p>
            ) : (
              <div className="space-y-0">
                {steps.map((step, i) => (
                  <div key={step.id}>
                    {/* Connector line */}
                    {i > 0 && (
                      <div className="flex items-center gap-3 py-1.5 pl-[15px]">
                        <div className="w-px h-6 bg-[var(--via-navy-14)]" />
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="w-3 h-3" />
                          <span className="font-mono tabular-nums">{step.delay_value}</span> {delayUnitLabels[step.delay_unit] || step.delay_unit}
                        </div>
                      </div>
                    )}

                    {/* Step card */}
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-[var(--via-navy-06)] border border-[var(--via-navy-14)] flex items-center justify-center shrink-0 font-mono text-xs font-medium tabular-nums text-foreground">
                        {i + 1}
                      </div>
                      <div className="flex-1 min-w-0 rounded-[14px] border border-[var(--via-navy-10)] bg-card shadow-card p-3">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          <span className="pill pill--soft">
                            {(STEP_CHANNEL_LABELS[(step.channel || "whatsapp") as StepChannel] || step.channel).toLowerCase()}
                          </span>
                          <span className="pill">
                            {(contentTypeLabels[step.content_type] || step.content_type || "").toLowerCase()}
                          </span>
                          {i === 0 && (
                            <span className="text-[10px] text-muted-foreground">
                              sai logo após a matrícula, dentro da janela
                            </span>
                          )}
                        </div>
                        {step.subject && (
                          <p className="text-[13px] font-medium text-foreground mb-1 truncate">
                            {step.channel === "email" ? "Assunto: " : isTaskChannel(step.channel) ? "Tarefa: " : ""}
                            {step.subject}
                          </p>
                        )}
                        <p className="text-sm text-foreground/80 leading-relaxed line-clamp-3">
                          {step.content_type === "ai_prompt" && (
                            <span className="font-medium text-foreground mr-1">Prompt:</span>
                          )}
                          {step.content || <span className="text-[var(--via-ink-3)]">Sem conteúdo</span>}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
