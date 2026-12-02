import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  nome: string;
  email: string;
  onNome: (v: string) => void;
  onEmail: (v: string) => void;
}

// Remetente do Resend: só aparece depois de a pessoa ligar o e-mail como canal (passo E-mail).
export default function StepSender({ nome, email, onNome, onEmail }: Props) {
  return (
    <div className="space-y-2 rounded-xl border border-[var(--via-navy-08)] p-4">
      <p className="text-sm font-medium text-foreground">Quem assina os e-mails</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="wizard-sender-name">Nome do remetente</Label>
          <Input id="wizard-sender-name" placeholder="Ana da Clínica Sorriso" value={nome} onChange={(e) => onNome(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wizard-sender-email">E-mail do remetente</Label>
          <Input id="wizard-sender-email" type="email" placeholder="contato@seudominio.com.br" value={email} onChange={(e) => onEmail(e.target.value)} />
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground">
        O domínio precisa estar verificado no Resend. Sem isso o e-mail sai de onboarding@resend.dev, que só entrega para você mesmo.
      </p>
    </div>
  );
}
