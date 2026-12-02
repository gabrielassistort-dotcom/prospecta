// Atalho "Criar a cadência sugerida" do playbook: cria o modelo como rascunho no Follow-up.
// Usado na Nova busca (PresetBar) e no chat da busca com IA (LeadSearchChat).
import { useState } from "react";
import { Link } from "react-router-dom";
import { ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCreateFromTemplate } from "@/hooks/useFollowup";
import { templateUsesProvaSocial, type CadenceTemplate } from "@/components/followup/cadenceTemplates";
import ProvaSocialDialog from "@/components/followup/ProvaSocialDialog";
import { cn } from "@/lib/utils";

interface Props {
  cadence: CadenceTemplate;
  className?: string;
}

export default function SuggestedCadence({ cadence, className }: Props) {
  const createFromTemplate = useCreateFromTemplate();
  const [askProof, setAskProof] = useState<CadenceTemplate | null>(null);
  // Modelo já criado nesta tela (evita criar o mesmo rascunho duas vezes).
  const [created, setCreated] = useState<string | null>(null);

  const createCadence = (t: CadenceTemplate, provaSocial: string) =>
    createFromTemplate.mutate({ template: t, provaSocial }, { onSuccess: () => { setAskProof(null); setCreated(t.id); } });

  const startCadence = (t: CadenceTemplate) => {
    if (templateUsesProvaSocial(t)) { setAskProof(t); return; }
    createCadence(t, "");
  };

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--via-navy-08)] bg-[var(--via-navy-02)] p-3", className)}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">Cadência sugerida: {cadence.name}</p>
        <p className="text-xs text-muted-foreground">{cadence.summary} Entra como rascunho no Follow-up; você matricula a lista e ativa.</p>
      </div>
      {created === cadence.id ? (
        <Button size="sm" variant="outline" asChild><Link to="/followup">Abrir no Follow-up</Link></Button>
      ) : (
        <Button size="sm" variant="outline" className="gap-2" onClick={() => startCadence(cadence)} disabled={createFromTemplate.isPending}>
          <ListChecks className="w-4 h-4" /> Criar a cadência sugerida
        </Button>
      )}
      <ProvaSocialDialog
        template={askProof}
        pending={createFromTemplate.isPending}
        onCancel={() => setAskProof(null)}
        onConfirm={createCadence}
      />
    </div>
  );
}
