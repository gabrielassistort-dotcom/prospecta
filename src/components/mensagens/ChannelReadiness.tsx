// Aviso de canal que ainda não está pronto para enviar, com o caminho para resolver.
import { Link } from "react-router-dom";
import { AlertTriangle, Smartphone, Mail } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { OutreachChannels } from "@/hooks/useOutreachMessages";

type Props = {
  channel: "whatsapp" | "email";
  channels: OutreachChannels;
};

export function ChannelReadiness({ channel, channels }: Props) {
  if (channel === "whatsapp") {
    if (channels.connectedInstances.length > 0) return null;
    const hasAny = channels.instances.length > 0;
    return (
      <Alert variant="destructive">
        <Smartphone className="h-4 w-4" />
        <AlertTitle>{hasAny ? "Nenhum WhatsApp conectado" : "Nenhum WhatsApp cadastrado"}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>
            {hasAny
              ? "Os números cadastrados estão desconectados. Leia o QR Code de novo para voltar a enviar."
              : "Cadastre um número de WhatsApp para enviar mensagens."}
          </span>
          <Button asChild size="sm" variant="outline"><Link to="/instances">Abrir instâncias</Link></Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!channels.resendConnected) {
    return (
      <Alert variant="destructive">
        <Mail className="h-4 w-4" />
        <AlertTitle>E-mail ainda não conectado</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>Conecte o Resend em Configurações → Integrações (um administrador faz isso uma vez).</span>
          <Button asChild size="sm" variant="outline"><Link to="/settings">Abrir Configurações</Link></Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!channels.resendFromEmail) {
    return (
      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Falta o e-mail remetente</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>Sem ele, o e-mail sai pelo endereço de teste do Resend, que só entrega para o dono da conta.</span>
          <Button asChild size="sm" variant="outline"><Link to="/settings">Definir remetente</Link></Button>
        </AlertDescription>
      </Alert>
    );
  }
  return null;
}
