import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";

type State = "confirm" | "sending" | "done" | "invalid" | "error";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Página pública do link "sair da lista" dos e-mails. Abrir não descadastra (antivírus abre links sozinho):
// só o clique no botão, que faz POST na function unsubscribe.
export default function Unsubscribe() {
  const [params] = useSearchParams();
  const token = (params.get("t") || "").trim();
  const [state, setState] = useState<State>(UUID_RE.test(token) ? "confirm" : "invalid");

  const confirm = async () => {
    setState("sending");
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/unsubscribe?format=json`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        body: new URLSearchParams({ t: token }).toString(),
      });
      const body = (await res.json().catch(() => ({}))) as { state?: State };
      setState(body.state === "done" ? "done" : body.state === "invalid" ? "invalid" : "error");
    } catch {
      setState("error");
    }
  };

  const copy: Record<State, { title: string; text: string }> = {
    confirm: { title: "Sair da lista", text: "Você não vai mais receber nossas mensagens por e-mail, WhatsApp ou qualquer outro canal." },
    sending: { title: "Sair da lista", text: "Registrando o seu pedido." },
    done: { title: "Pronto, você saiu da lista", text: "O pedido vale para todos os canais. Se foi engano, responda a qualquer mensagem nossa." },
    invalid: { title: "Link inválido ou vencido", text: "Responda ao e-mail com a palavra SAIR e tiramos você da lista." },
    error: { title: "Não deu para registrar agora", text: "Tente de novo em alguns minutos ou responda ao e-mail com a palavra SAIR." },
  };

  // Página pública na moldura de acesso do DS Viver de IA, sem palco: quem abre é o destinatário, não quem usa o app.
  return (
    <AuthShell produto="" eyebrow="Descadastro" title={copy[state].title} lead={copy[state].text} trocaKey={state}>
      {state === "done" && <CheckCircle2 className="mb-2 h-6 w-6 text-foreground" strokeWidth={1.75} aria-hidden />}
      {(state === "confirm" || state === "sending") && (
        <button type="button" className="lsf-btn" onClick={confirm} disabled={state === "sending"}>
          {state === "sending" && <Loader2 className="h-4 w-4 animate-spin" />}
          Confirmar saída
        </button>
      )}
    </AuthShell>
  );
}
