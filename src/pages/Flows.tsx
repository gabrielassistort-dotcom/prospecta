import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, GitBranch, MoreHorizontal, Play, Pause, Trash2, Copy, Edit } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import PageHeader from "@/components/layout/PageHeader";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFlows, useCreateFlow, useDeleteFlow, useUpdateFlow, type Flow } from "@/hooks/useFlows";
import { format } from "date-fns";

// Pill canônica: minúscula, 11px; ponto só no status ao vivo.
const statusMap: Record<string, { label: string; className: string }> = {
  draft: { label: "rascunho", className: "pill" },
  active: { label: "ativo", className: "pill pill--soft" },
  paused: { label: "pausado", className: "pill border-dashed text-muted-foreground" },
};

const triggerMap: Record<string, string> = {
  manual: "Manual",
  post_dispatch: "Pós-disparo",
  keyword: "Palavra-chave",
  reply: "Resposta recebida",
};

export default function Flows() {
  const navigate = useNavigate();
  const { data: flows, isLoading } = useFlows();
  const createFlow = useCreateFlow();
  const deleteFlow = useDeleteFlow();
  const updateFlow = useUpdateFlow();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newTrigger, setNewTrigger] = useState("manual");

  const handleCreate = async () => {
    if (!newName.trim()) return;
    const flow = await createFlow.mutateAsync({
      name: newName,
      description: newDesc,
      trigger_type: newTrigger,
    });
    setShowCreate(false);
    setNewName("");
    setNewDesc("");
    setNewTrigger("manual");
    navigate(`/flows/${flow.id}/edit`);
  };

  const toggleStatus = (flow: Flow) => {
    const next = flow.status === "active" ? "paused" : "active";
    updateFlow.mutate({ id: flow.id, status: next });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Automação"
        title="Fluxos"
        description="Automações conversacionais que continuam após o disparo."
        meta={flows?.length ? `${flows.length} ${flows.length === 1 ? "fluxo" : "fluxos"}` : undefined}
        actions={
          // Lista vazia: o estado vazio vira a ação e o botão do topo recua (uma ação navy por tela).
          <Button variant={flows?.length ? "default" : "outline"} onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Novo fluxo
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="glass-card animate-pulse h-40" />
          ))}
        </div>
      ) : !flows?.length ? (
        <Card className="glass-card flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--via-navy-06)]">
            <GitBranch className="w-5 h-5 text-[var(--via-ink-3)]" />
          </div>
          <h3 className="text-lg font-medium tracking-[-0.02em] mb-1">Nenhum fluxo criado</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Crie seu primeiro fluxo para automatizar conversas após disparos.
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Criar fluxo
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {flows.map((flow) => {
            const st = statusMap[flow.status] || statusMap.draft;
            return (
              <Card
                key={flow.id}
                className="glass-card lift cursor-pointer group"
                onClick={() => navigate(`/flows/${flow.id}/edit`)}
              >
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-[var(--via-ink-3)] shrink-0" />
                      <h3 className="font-medium tracking-[-0.01em] truncate">{flow.name}</h3>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="icon" aria-label="Mais ações" className="h-7 w-7 opacity-0 group-hover:opacity-100">
                          <MoreHorizontal className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onClick={() => navigate(`/flows/${flow.id}/edit`)}>
                          <Edit className="w-4 h-4 mr-2" /> Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => toggleStatus(flow)}>
                          {flow.status === "active" ? (
                            <><Pause className="w-4 h-4 mr-2" /> Pausar</>
                          ) : (
                            <><Play className="w-4 h-4 mr-2" /> Ativar</>
                          )}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => deleteFlow.mutate(flow.id)}
                        >
                          <Trash2 className="w-4 h-4 mr-2" /> Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {flow.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{flow.description}</p>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={st.className}>{st.label}</span>
                    <span className="pill pill--soft text-muted-foreground">
                      {(triggerMap[flow.trigger_type] || flow.trigger_type || "").toLowerCase()}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--via-ink-3)]">
                    Atualizado em <span className="font-mono tabular-nums">{format(new Date(flow.updated_at), "dd/MM/yyyy HH:mm")}</span>
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo fluxo</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Nome</Label>
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex: Follow-up pós-venda"
                aria-label="Ex: Follow-up pós-venda"
              />
            </div>
            <div>
              <Label>Descrição (opcional)</Label>
              <Textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Descreva o objetivo deste fluxo..."
                rows={2}
              />
            </div>
            <div>
              <Label>Gatilho de ativação</Label>
              <Select value={newTrigger} onValueChange={setNewTrigger}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Manual</SelectItem>
                  <SelectItem value="post_dispatch">Pós-disparo</SelectItem>
                  <SelectItem value="reply">Resposta recebida</SelectItem>
                  <SelectItem value="keyword">Palavra-chave</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              Cancelar
            </Button>
            <Button data-via-event="criar_fluxo" onClick={handleCreate} disabled={!newName.trim() || createFlow.isPending}>
              Criar e editar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
