import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { Switch } from "@/components/ui/switch";
import { Link } from "react-router-dom";
import { MODULES_VISIVEIS, type ModuleKey } from "@/lib/modules";
import { useModules } from "@/hooks/useModules";
import { cn } from "@/lib/utils";

interface Props {
  /** Dentro do assistente: menos texto, sem cabeçalho. */
  compact?: boolean;
  canEdit?: boolean;
}

// Liga e desliga recursos. Desligado some do menu, da busca Cmd+K e das etapas do assistente.
export default function ModulesPanel({ compact = false, canEdit = true }: Props) {
  const modules = useModules();
  const [saving, setSaving] = useState<ModuleKey | null>(null);

  const toggle = async (key: ModuleKey, enabled: boolean) => {
    setSaving(key);
    try {
      await modules.set({ [key]: enabled });
      toast.success(enabled ? "Recurso ligado." : "Recurso desligado.");
    } catch (e) {
      toastErro("mudar o recurso", e);
    } finally {
      setSaving(null);
    }
  };

  if (modules.isLoading) {
    return <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  }

  const list = MODULES_VISIVEIS.filter((m) => !m.audience);

  return (
    <div className="space-y-3">
      {!compact && (
        <p className="text-sm text-muted-foreground">
          Empresas e Pessoas são escolhidos em <Link to="/settings" className="underline-offset-4 underline">Geral › Quem você prospecta</Link>. Os recursos abaixo somem do menu quando desligados; nada é apagado.
        </p>
      )}
      {list.map((m) => {
        const on = modules.state[m.key];
        return (
          <div
            key={m.key}
            className={cn(
              "flex items-start justify-between gap-4 rounded-xl border p-3",
              on ? "border-[var(--via-navy-10)] bg-card" : "border-[var(--via-navy-08)] bg-[var(--via-navy-02)]",
            )}
          >
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-foreground">{m.label}</p>
              <p className="text-xs text-muted-foreground">{m.desc}</p>
              {!compact && <p className="text-[11px] font-mono text-[var(--via-ink-3)]">precisa de: {m.requires}</p>}
              {m.warning && on && (
                <p className="flex items-start gap-1.5 text-xs text-warning"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{m.warning}</p>
              )}
            </div>
            <Switch
              checked={on}
              disabled={!canEdit || saving === m.key}
              onCheckedChange={(v) => toggle(m.key, v)}
              aria-label={`${on ? "Desligar" : "Ligar"} ${m.label}`}
            />
          </div>
        );
      })}
    </div>
  );
}
