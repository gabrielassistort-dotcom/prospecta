import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { NinaTemplate, WarmupChoice } from "@/hooks/useNinaWarmup";

interface Props {
  /** Prefixo dos ids dos campos (uma lista ou uma pasta). */
  idPrefix: string;
  /** "lista" ou "pasta", para os textos. */
  scope: "lista" | "pasta";
  auto: boolean;
  templateId: string | null;
  templates: NinaTemplate[];
  /** A pasta desta lista já está marcada: a lista aquece mesmo com a chave dela desligada. */
  inheritedAuto?: boolean;
  disabled?: boolean;
  onChange: (choice: WarmupChoice) => void;
  /** Aquecer agora (só na lista). */
  onWarmNow?: () => void;
  warming?: boolean;
  compact?: boolean;
}

const DEFAULT = "default";

// Chave "aquecer com a Nina" e o modelo, para uma lista ou uma pasta.
export default function NinaWarmupControl({ idPrefix, scope, auto, templateId, templates, inheritedAuto, disabled, onChange, onWarmNow, warming, compact }: Props) {
  const known = templateId && templates.some((t) => t.id === templateId) ? templateId : DEFAULT;
  const on = auto || !!inheritedAuto;
  return (
    <div className={compact ? "flex flex-wrap items-center gap-x-4 gap-y-2" : "space-y-3"}>
      <div className="flex items-center gap-2">
        <Switch id={`${idPrefix}-auto`} checked={auto} disabled={disabled} onCheckedChange={(v) => onChange({ nina_auto: v })} />
        <Label htmlFor={`${idPrefix}-auto`} className="text-sm font-normal text-foreground">Aquecer com a Nina</Label>
      </div>
      {!compact && (
        <p className="text-[13px] text-muted-foreground">
          {inheritedAuto && !auto
            ? "A pasta desta lista já está marcada: os contatos daqui recebem o primeiro contato da Nina sozinhos."
            : `Ligado, cada contato novo com telefone desta ${scope} recebe o primeiro contato da Nina sozinho, dentro do teto diário. Quem já recebeu não recebe de novo.`}
        </p>
      )}
      <div className={compact ? "flex items-center gap-2" : "space-y-1.5"}>
        <Label htmlFor={`${idPrefix}-tpl`} className={compact ? "text-[13px] font-normal text-muted-foreground" : undefined}>Modelo</Label>
        <Select value={known} disabled={disabled} onValueChange={(v) => onChange({ nina_template_id: v === DEFAULT ? null : v })}>
          <SelectTrigger id={`${idPrefix}-tpl`} className={compact ? "h-8 w-[200px]" : undefined}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT}>{scope === "lista" ? "O da pasta, ou o texto padrão" : "Texto padrão"}</SelectItem>
            {templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {!compact && templates.length === 0 && (
        <p className="text-[13px] text-muted-foreground">Nenhum modelo criado. Crie em Configurações › Nina Zernio.</p>
      )}
      {onWarmNow && (
        <Button variant="outline" size="sm" className="gap-1.5" disabled={disabled || warming || !on} onClick={onWarmNow}>
          {warming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Aquecer agora
        </Button>
      )}
    </div>
  );
}
