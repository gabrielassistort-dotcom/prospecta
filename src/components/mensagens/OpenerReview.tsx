// Passo 2 do Compor: as 3 sugestões da IA por contato, edição livre e envio individual.
import { CheckCircle2, Loader2, Send, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ComposeContact } from "@/hooks/useOutreachMessages";

// rowId: linha gravada em conversation_messages, para reenviar a mesma em vez de criar outra.
export type SendState = { state: "sending" | "sent" | "failed" | "skipped"; error?: string; rowId?: string | null };

type Props = {
  contact: ComposeContact;
  address: string;
  openers: string[];
  error?: string;
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  sendState?: SendState;
  isBusy: boolean;
  // Canal sem envio automático (Instagram): o botão cria a tarefa em vez de enviar.
  actionLabel?: string;
  doneLabel?: string;
};

export function OpenerReview({ contact, address, openers, error, value, onChange, onSend, sendState, isBusy, actionLabel, doneLabel }: Props) {
  const done = sendState?.state === "sent";
  return (
    <article className={cn("rounded-xl border border-[var(--via-navy-08)] bg-card p-3 space-y-2", done && "bg-[var(--via-navy-03)]")}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">{contact.name}</p>
          <p className="text-xs text-muted-foreground truncate">{[contact.company, address].filter(Boolean).join(" · ")}</p>
        </div>
        <SendButton sendState={sendState} disabled={!value.trim() || isBusy || done} onClick={onSend} actionLabel={actionLabel} doneLabel={doneLabel} />
      </header>

      {sendState?.error && sendState.state !== "sent" && (
        <p className={cn("text-xs", sendState.state === "skipped" ? "text-muted-foreground" : "text-destructive")}>{sendState.error}</p>
      )}
      {error && !openers.length && <p className="text-xs text-warning">{error} Escreva a mensagem abaixo.</p>}

      {openers.length > 0 && (
        <div className="space-y-1" role="radiogroup" aria-label={`Sugestões para ${contact.name}`}>
          {openers.map((opener, idx) => {
            const active = value === opener;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={active}
                key={idx}
                onClick={() => onChange(opener)}
                disabled={done}
                className={cn(
                  "w-full text-left flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors active:scale-[0.995]",
                  active ? "border-transparent bg-card shadow-card ring-1 ring-[var(--via-navy-20)]" : "border-transparent hover:bg-[var(--via-navy-04)]",
                )}
              >
                <span className={cn("mt-0.5 h-3 w-3 rounded-full border shrink-0", active ? "border-primary bg-primary" : "border-[var(--via-navy-25)]")} />
                <span className="whitespace-pre-wrap">{opener}</span>
              </button>
            );
          })}
        </div>
      )}

      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={done}
        className="text-xs min-h-[72px]"
        placeholder="Edite a mensagem antes de enviar..."
        aria-label={`Mensagem para ${contact.name}`}
      />
    </article>
  );
}

type SendButtonProps = { sendState?: SendState; disabled: boolean; onClick: () => void; actionLabel?: string; doneLabel?: string };

function SendButton({ sendState, disabled, onClick, actionLabel = "Enviar", doneLabel = "Enviada" }: SendButtonProps) {
  if (sendState?.state === "sending") {
    return <Button size="sm" variant="outline" disabled><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Enviando</Button>;
  }
  if (sendState?.state === "sent") {
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="h-3.5 w-3.5" /> {doneLabel}</span>;
  }
  return (
    <Button size="sm" variant="outline" disabled={disabled} onClick={onClick}>
      {sendState?.state === "failed" ? <XCircle className="h-3 w-3 mr-1 text-destructive" /> : <Send className="h-3 w-3 mr-1" />}
      {sendState?.state === "failed" ? "Tentar de novo" : actionLabel}
    </Button>
  );
}
