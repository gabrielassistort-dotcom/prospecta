import { useState } from "react";
import { BookmarkPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PLAYBOOKS, playbookCadence, type Playbook, type SearchConfig } from "@/lib/playbooks";
import { useIcpPresets } from "@/hooks/useIcpPresets";
import { scheduleLabel } from "@/lib/searchSchedule";
import SuggestedCadence from "./SuggestedCadence";
import type { Audience } from "@/lib/providers";
import { cn } from "@/lib/utils";

export interface PresetSelection {
  audience: Audience;
  sources: string[];
  config: SearchConfig;
  label: string;
  /** Repetição sugerida (só playbook); ICP salvo não traz agendamento. */
  scheduleMinutes: number | null;
}

interface Props {
  // Config atual da tela, para "Salvar como ICP".
  current: () => { audience: Audience; sources: string[]; config: SearchConfig };
  onApply: (p: PresetSelection) => void;
  activeLabel: string | null;
}

// Playbooks prontos e ICPs salvos: um clique preenche a Nova busca.
export default function PresetBar({ current, onApply, activeLabel }: Props) {
  const { presets, save, remove } = useIcpPresets();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");

  const applyPlaybook = (p: Playbook) =>
    onApply({ audience: p.audience, sources: p.sources, config: p.config, label: p.name, scheduleMinutes: p.schedule_minutes });

  const applySaved = (id: string) => {
    const p = presets.find((x) => x.id === id);
    if (p) onApply({ audience: p.audience, sources: p.sources, config: p.config, label: p.name, scheduleMinutes: null });
  };

  const activePlaybook = PLAYBOOKS.find((p) => p.name === activeLabel);
  const cadence = activePlaybook ? playbookCadence(activePlaybook) : undefined;

  const handleSave = async () => {
    await save.mutateAsync({ name, ...current() });
    setSaving(false);
    setName("");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Começar de um modelo</CardTitle>
        <CardDescription>Playbooks prontos ou um ICP que você salvou. Preenche público, fontes, filtros e a orientação da abertura.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {PLAYBOOKS.map((p) => {
            const on = activeLabel === p.name;
            return (
              <button key={p.id} type="button" onClick={() => applyPlaybook(p)} aria-pressed={on}
                className={cn(
                  "lift flex flex-col items-start gap-1 rounded-2xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "border-[var(--via-navy)] bg-card text-foreground shadow-[inset_0_0_0_1px_var(--via-navy)]"
                    : "border-[var(--via-border-soft)] bg-card hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02)]",
                )}>
                <span className="text-[11px] font-medium lowercase text-[var(--via-ink-3)]">{p.audience}</span>
                <span className="text-sm font-medium text-foreground">{p.name}</span>
                <span className="text-xs text-muted-foreground leading-snug">{p.summary}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {presets.length > 0 && (
            <Select onValueChange={applySaved}>
              <SelectTrigger className="w-[240px]" aria-label="Usar ICP salvo"><SelectValue placeholder="Usar ICP salvo" /></SelectTrigger>
              <SelectContent>
                {presets.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} · {p.audience}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {saving ? (
            <div className="flex items-center gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do ICP" className="w-[220px]" aria-label="Nome do ICP" autoFocus />
              <Button size="sm" onClick={handleSave} disabled={!name.trim() || save.isPending}>Salvar</Button>
              <Button size="sm" variant="ghost" onClick={() => setSaving(false)}>Cancelar</Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="gap-2" onClick={() => setSaving(true)}>
              <BookmarkPlus className="w-4 h-4" /> Salvar como ICP
            </Button>
          )}
          {activeLabel && presets.some((p) => p.name === activeLabel) && (
            <Button size="sm" variant="ghost" className="gap-2 text-muted-foreground"
              onClick={() => { const p = presets.find((x) => x.name === activeLabel); if (p) remove.mutate(p.id); }}>
              <Trash2 className="w-4 h-4" /> Remover este ICP
            </Button>
          )}
        </div>
        {activeLabel && (
          <p className="text-xs text-muted-foreground">
            Usando <span className="font-medium text-foreground">{activeLabel}</span>. {activePlaybook?.fill || "Confira os campos abaixo antes de executar."}
            {scheduleLabel(activePlaybook?.schedule_minutes) && <> A busca vai repetir {scheduleLabel(activePlaybook?.schedule_minutes)} (mude em "Repetir esta busca").</>}
          </p>
        )}
        {cadence && <SuggestedCadence cadence={cadence} />}
      </CardContent>
    </Card>
  );
}
