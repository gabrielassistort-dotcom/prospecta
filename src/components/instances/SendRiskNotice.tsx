// Aviso de risco antes de disparo frio: teto atual por número e quanto já saiu hoje.
import { ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useInstanceSendStatus } from "./useInstanceSendStatus";
import { remainingToday } from "./sendStatus";

type Props = {
  instances: Array<{ id: string; name: string }>;
  // Quantas mensagens este envio pretende mandar (para avisar quando passa do que resta hoje).
  planned?: number;
};

export function SendRiskNotice({ instances, planned }: Props) {
  const { data: status } = useInstanceSendStatus(instances.map((i) => i.id));
  if (!instances.length) return null;

  const caps = instances.map((i) => status?.get(i.id)?.cap).filter((c): c is number => typeof c === "number");
  const capText = caps.length ? (Math.min(...caps) === Math.max(...caps) ? `${caps[0]}` : `${Math.min(...caps)} a ${Math.max(...caps)}`) : "…";
  const remaining = instances.reduce((acc, i) => acc + (remainingToday(status?.get(i.id)) ?? 0), 0);
  const overflow = status && planned !== undefined && planned > remaining;

  return (
    <Alert>
      <ShieldAlert className="h-4 w-4" />
      <AlertTitle>Disparo frio por número comum pode ser banido</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          Teto atual <span className="font-mono tabular-nums">{capText}</span>/dia por número. Quem pede para sair, está bloqueado ou na supressão não recebe.
          Fora da janela de envio a mensagem espera o próximo horário.
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {instances.map((i) => {
            const s = status?.get(i.id);
            return (
              <li key={i.id} className="pill pill--soft">
                {i.name}: <span className="font-mono tabular-nums">{s ? `${s.sentToday} de ${s.cap ?? "?"}` : "…"}</span> hoje
              </li>
            );
          })}
        </ul>
        {overflow && (
          <p className="text-foreground">
            Este envio tem <span className="font-mono tabular-nums">{planned}</span> mensagens e restam <span className="font-mono tabular-nums">{remaining}</span> hoje. O que passar do teto sai nos próximos dias.
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
}
