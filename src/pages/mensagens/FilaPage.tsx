// Fila: mensagens que falharam, com o motivo e o botão de reenviar.
// O reenvio atualiza a mesma linha; se der certo, ela sai daqui sozinha.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import PageHeader from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invokeOutreach, useFailedMessages } from "@/hooks/useOutreachMessages";
import { ChannelBadge } from "@/components/mensagens/MessageBadges";
import { recipientOf, timeAgo, type OutreachMessage } from "@/components/mensagens/outreach";

type RetryResult = { success: boolean; skipped?: boolean; error?: string | null };

export default function FilaPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useFailedMessages();
  const [retrying, setRetrying] = useState<Set<string>>(new Set());
  const [runningAll, setRunningAll] = useState(false);

  const messages = (data?.messages ?? []).filter((m) => m.channel === "whatsapp" || m.channel === "email");
  const total = data?.total ?? 0;

  const retry = async (m: OutreachMessage, quiet = false): Promise<boolean> => {
    setRetrying((prev) => new Set(prev).add(m.id));
    try {
      const fn = m.channel === "email" ? "email-send" : "outreach-send";
      const r = await invokeOutreach<RetryResult>(fn, {
        action: "send_single",
        retry_message_id: m.id,
        origin: "fila",
      });
      if (!quiet) {
        if (r.success) toast.success(`Reenviada para ${m.contact?.name || "o contato"}`);
        else toastErro("reenviar a mensagem", r.error);
      }
      return r.success;
    } catch (e) {
      if (!quiet) toastErro("reenviar a mensagem", e);
      return false;
    } finally {
      setRetrying((prev) => { const next = new Set(prev); next.delete(m.id); return next; });
      queryClient.invalidateQueries({ queryKey: ["outreach-messages"] });
    }
  };

  // Um por vez: respeita o ritmo do WhatsApp e não duplica nada se a pessoa clicar duas vezes.
  const retryAll = async () => {
    setRunningAll(true);
    let ok = 0;
    for (const m of messages) if (await retry(m, true)) ok += 1;
    setRunningAll(false);
    const failed = messages.length - ok;
    if (failed) toast.warning(`${ok} reenviada${ok === 1 ? "" : "s"}, ${failed} falh${failed === 1 ? "ou" : "aram"} de novo. Veja o motivo em cada linha.`);
    else toast.success(`${ok} reenviada${ok === 1 ? "" : "s"}`);
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Mensagens"
        title="Fila de falhas"
        description="Mensagens que não saíram. Corrija o motivo (número, conexão) e reenvie."
        actions={total > 0 ? (
          <>
            <span className="pill pill--danger tabular-nums">{total} falha{total === 1 ? "" : "s"}</span>
            <Button variant="outline" size="sm" onClick={retryAll} disabled={runningAll || retrying.size > 0} className="gap-1.5">
              {runningAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Reenviar todas
            </Button>
          </>
        ) : undefined}
      />

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : isError ? (
            <p className="py-12 text-center text-sm text-destructive">Não foi possível carregar a fila. Atualize a página.</p>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center py-12 gap-2 text-center">
              <CheckCircle2 className="h-10 w-10 text-success" strokeWidth={1.5} />
              <p className="text-sm text-muted-foreground">Nenhuma falha. Tudo que foi mandado saiu.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[210px]">Contato</TableHead>
                  <TableHead className="w-[110px]">Canal</TableHead>
                  <TableHead>Mensagem</TableHead>
                  <TableHead className="w-[240px]">Motivo</TableHead>
                  <TableHead className="w-[80px]">Quando</TableHead>
                  <TableHead className="w-[120px]" />
                </TableRow>
              </TableHeader>
              <TableBody data-via-mask>
                {messages.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <p className="text-sm font-medium truncate">{m.contact?.name || "Contato removido"}</p>
                      <p className="font-mono text-xs tabular-nums text-muted-foreground truncate">{recipientOf(m)}</p>
                    </TableCell>
                    <TableCell><ChannelBadge channel={m.channel} /></TableCell>
                    <TableCell><p className="text-xs text-muted-foreground truncate max-w-[280px]">{m.content}</p></TableCell>
                    <TableCell>
                      <p className="flex items-start gap-1.5 text-xs text-destructive">
                        <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" aria-hidden />
                        <span className="line-clamp-2">{m.error_message || "Motivo não informado"}</span>
                      </p>
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">{timeAgo(m.created_at)}</TableCell>
                    <TableCell>
                      <Button variant="outline" size="sm" className="gap-1 text-xs" disabled={retrying.has(m.id) || runningAll} onClick={() => retry(m)}>
                        {retrying.has(m.id) ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Reenviar
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {total > messages.length && (
        <p className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">Mostrando as {messages.length} mais recentes de {total}.</p>
      )}
    </div>
  );
}
