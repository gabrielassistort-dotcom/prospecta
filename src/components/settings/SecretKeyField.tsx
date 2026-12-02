import { useState, type ReactNode } from "react";
import { Eye, EyeOff, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { describeSecret, type AppSecretStatus } from "@/hooks/useAppSecrets";

interface SecretKeyFieldProps {
  id: string;
  label: ReactNode;
  /** O que o usuário está digitando agora. Nunca o valor salvo: esse não sai do servidor. */
  value: string;
  onChange: (value: string) => void;
  status: AppSecretStatus;
  onRemove?: () => Promise<void> | void;
  placeholder?: string;
  hint?: ReactNode;
}

// Campo de chave do cofre: mostra "configurada · ••••1234", aceita uma chave nova e
// só apaga a atual pelo botão "Remover chave". Campo vazio mantém a chave salva.
export default function SecretKeyField({ id, label, value, onChange, status, onRemove, placeholder, hint }: SecretKeyFieldProps) {
  const [showValue, setShowValue] = useState(false);
  const [removing, setRemoving] = useState(false);
  const statusId = `${id}-status`;

  const handleRemove = async () => {
    if (!onRemove) return;
    setRemoving(true);
    try {
      await onRemove();
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="flex items-center gap-2">{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={showValue ? "text" : "password"}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={status.configured ? "Deixe em branco para manter a chave atual" : placeholder}
          aria-describedby={statusId}
          className="pr-10 font-mono"
        />
        <button
          type="button"
          onClick={() => setShowValue((v) => !v)}
          aria-label={showValue ? "Ocultar chave digitada" : "Mostrar chave digitada"}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          {showValue ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={statusId} className="flex items-center gap-1.5 font-mono text-[12px] text-[var(--via-ink-3)]">
          <KeyRound className={`w-3.5 h-3.5 ${status.configured ? "text-success" : "text-muted-foreground"}`} />
          {describeSecret(status)}
        </p>
        {status.configured && onRemove && (
          <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-destructive hover:text-destructive" onClick={handleRemove} disabled={removing}>
            {removing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            Remover chave
          </Button>
        )}
      </div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
