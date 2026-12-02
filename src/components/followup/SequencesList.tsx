import { useState } from "react";
import { Plus, Play, Pause, Trash2, Layers, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FollowupSequence, STEP_CHANNEL_LABELS, useCreateFromTemplate, useFollowupSequences } from "@/hooks/useFollowup";
import { CADENCE_TEMPLATES, CadenceTemplate, templateUsesProvaSocial } from "./cadenceTemplates";
import ProvaSocialDialog from "./ProvaSocialDialog";

interface Props {
  onNewSequence: () => void;
  onSelectSequence: (seq: FollowupSequence) => void;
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

export default function SequencesList({ onNewSequence, onSelectSequence }: Props) {
  const { data: sequences = [], isLoading, updateSequence, deleteSequence } = useFollowupSequences();
  const createFromTemplate = useCreateFromTemplate();

  const [picked, setPicked] = useState<CadenceTemplate | null>(null);

  const create = (t: CadenceTemplate, proof: string) => {
    createFromTemplate.mutate({ template: t, provaSocial: proof }, {
      onSuccess: (seq) => { setPicked(null); onSelectSequence(seq); },
    });
  };

  const applyTemplate = (t: CadenceTemplate) => {
    if (templateUsesProvaSocial(t)) { setPicked(t); return; }
    create(t, "");
  };

  const toggleStatus = (e: React.MouseEvent, seq: FollowupSequence) => {
    e.stopPropagation();
    const newStatus = seq.status === "active" ? "paused" : "active";
    updateSequence.mutate({ id: seq.id, status: newStatus });
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    deleteSequence.mutate(id);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          <span className="font-mono tabular-nums">{sequences.length}</span> sequência{sequences.length !== 1 ? "s" : ""} configurada{sequences.length !== 1 ? "s" : ""}
        </p>
        <Button variant={sequences.length ? "default" : "outline"} onClick={onNewSequence}>
          <Layers className="w-4 h-4 mr-1" /> Nova sequência com IA
        </Button>
      </div>

      <section aria-labelledby="cadence-templates" className="space-y-2">
        <h3 id="cadence-templates" className="eyebrow">Modelos prontos</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {CADENCE_TEMPLATES.map((t) => {
            const channels = [...new Set(t.steps.map((s) => STEP_CHANNEL_LABELS[s.channel].replace(/^Tarefa (de )?/, "").toLowerCase()))];
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => applyTemplate(t)}
                disabled={createFromTemplate.isPending}
                className="lift text-left rounded-[20px] border border-[var(--via-navy-10)] bg-card shadow-card p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium tracking-[-0.012em] text-foreground">{t.name}</p>
                    <p className="text-[13px] text-muted-foreground mt-0.5">{t.summary}</p>
                  </div>
                  <span className="font-mono text-[12px] tabular-nums text-[var(--via-ink-3)] shrink-0">{t.steps.length} passos</span>
                </div>
                <div className="flex flex-wrap gap-1 mt-3">
                  {channels.map((c) => <span key={c} className="pill">{c}</span>)}
                  <span className="pill pill--soft">{t.audience}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <ProvaSocialDialog
        template={picked}
        pending={createFromTemplate.isPending}
        onCancel={() => setPicked(null)}
        onConfirm={create}
      />

      {isLoading ? (
        <Card className="glass-card"><CardContent className="py-8 text-center text-muted-foreground">Carregando...</CardContent></Card>
      ) : sequences.length === 0 ? (
        <Card className="glass-card">
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground mb-4">Nenhuma sequência de follow-up criada ainda.</p>
            <Button onClick={onNewSequence}>
              <Plus className="w-4 h-4 mr-1" /> Criar primeira sequência
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="glass-card overflow-hidden">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Gatilho</TableHead>
                  <TableHead>Etapas</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>TTL</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sequences.map((seq) => {
                  const sc = statusConfig[seq.status] || statusConfig.draft;
                  return (
                    <TableRow
                      key={seq.id}
                      className="row-wash cursor-pointer"
                      onClick={() => onSelectSequence(seq)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div>
                            <p className="font-medium text-foreground">{seq.name}</p>
                            {seq.description && <p className="text-xs text-muted-foreground truncate max-w-[200px]">{seq.description}</p>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="pill pill--soft">
                          {(triggerLabels[seq.trigger_type] || seq.trigger_type || "").toLowerCase()}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-muted-foreground">{seq.max_attempts}</TableCell>
                      <TableCell>
                        <span className={sc.className}>{sc.label}</span>
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-muted-foreground">{seq.ttl_days}d</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="icon" aria-label={seq.status === "active" ? "Pausar sequência" : "Ativar sequência"} onClick={(e) => toggleStatus(e, seq)}>
                            {seq.status === "active" ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                          </Button>
                          <Button variant="ghost" size="icon" aria-label="Excluir sequência" onClick={(e) => handleDelete(e, seq.id)}>
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                          <ChevronRight className="w-4 h-4 text-muted-foreground ml-1" />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
