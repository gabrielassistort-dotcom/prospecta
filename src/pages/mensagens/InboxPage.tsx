// Caixa de entrada: respostas que chegam pelo WhatsApp (gravadas pelo flow-webhook), uma conversa por contato.
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Inbox, Loader2, MessageSquare, Send, User } from "lucide-react";
import { toastErro } from "@/lib/erros";
import PageHeader from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  invokeOutreach, useContactThread, useInboxConversations, useInboxRealtime, useOutreachChannels,
} from "@/hooks/useOutreachMessages";
import { lastInstanceId, timeAgo, type Conversation } from "@/components/mensagens/outreach";
import { BrandIcon } from "@/components/brand/brand-icon";

export default function InboxPage() {
  // ?contato=<id> (alerta de resposta, "aguardando resposta") abre direto na conversa.
  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get("contato"));
  const { data: conversations = [], isLoading, isError } = useInboxConversations();
  const { data: channels } = useOutreachChannels();
  useInboxRealtime();

  const connected = (channels?.connectedInstances.length ?? 0) > 0;
  const selected = conversations.find((c) => c.contact_id === selectedId) ?? null;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Mensagens"
        title="Caixa de entrada"
        description="Respostas pelo WhatsApp. Chegam aqui na hora, sem recarregar."
        actions={
          <>
            {channels && (connected ? (
              <span className="pill">
                {/* conta conectada com o logo oficial; a bolinha verde é a presença ao vivo */}
                <span aria-hidden className="inline-flex"><BrandIcon id="whatsapp" size={12} /></span>
                <span className="pulse-dot h-1.5 w-1.5" aria-hidden /> WhatsApp conectado
              </span>
            ) : (
              <Button asChild size="sm" variant="outline" className="text-destructive border-destructive/30">
                <Link to="/instances">WhatsApp desconectado · conectar</Link>
              </Button>
            ))}
            {conversations.length > 0 && (
              <span className="pill pill--soft tabular-nums">{conversations.length} conversa{conversations.length === 1 ? "" : "s"}</span>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 h-[calc(100vh-220px)] min-h-[480px]">
        <Card className={cn("lg:col-span-1 overflow-hidden", selectedId && "hidden lg:block")}>
          <CardContent className="p-0 h-full">
            {isLoading ? (
              <div className="flex items-center justify-center h-full"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : isError ? (
              <p className="p-6 text-center text-sm text-destructive">Não foi possível carregar as conversas.</p>
            ) : conversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-3 px-6 text-center">
                <Inbox className="h-10 w-10 text-[var(--via-navy-20)]" strokeWidth={1.5} />
                <p className="text-sm text-muted-foreground">Nenhuma resposta ainda</p>
                <p className="text-xs text-[var(--via-ink-3)]">Quando um contato responder no WhatsApp, a conversa aparece aqui.</p>
              </div>
            ) : (
              <ScrollArea className="h-full">
                <ul data-via-mask className="divide-y divide-[var(--via-navy-06)]">
                  {conversations.map((conv) => (
                    <ConversationItem key={conv.contact_id} conv={conv} active={conv.contact_id === selectedId} onSelect={() => setSelectedId(conv.contact_id)} />
                  ))}
                </ul>
              </ScrollArea>
            )}
          </CardContent>
        </Card>

        <Card className={cn("lg:col-span-2 overflow-hidden", !selectedId && "hidden lg:flex lg:items-center lg:justify-center")}>
          {selected ? (
            <ThreadView conv={selected} canReply={connected} onBack={() => setSelectedId(null)} />
          ) : (
            <div className="flex flex-col items-center gap-3 text-center px-6">
              <MessageSquare className="h-10 w-10 text-[var(--via-navy-20)]" strokeWidth={1.5} />
              <p className="text-sm text-muted-foreground">Escolha uma conversa para ler e responder.</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function ConversationItem({ conv, active, onSelect }: { conv: Conversation; active: boolean; onSelect: () => void }) {
  const name = conv.last.contact?.name || conv.last.contact?.phone || "Contato";
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        data-selected={active}
        className="row-wash w-full text-left px-4 py-3 focus-visible:outline-none focus-visible:bg-[var(--via-navy-06)]"
      >
        <div className="flex items-start gap-3">
          <span className="h-8 w-8 rounded-full bg-[var(--via-navy-06)] flex items-center justify-center shrink-0 mt-0.5">
            <User className="h-4 w-4 text-foreground" strokeWidth={1.75} aria-hidden />
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className={cn("text-sm truncate", conv.unreplied > 0 ? "font-semibold" : "font-medium")}>{name}</p>
              <span className="font-mono text-[11px] tabular-nums text-[var(--via-ink-3)] shrink-0">{timeAgo(conv.last.created_at)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              <p className="text-xs text-muted-foreground truncate">{conv.last.content || "(mídia)"}</p>
              {conv.unreplied > 0 && (
                <span data-slot="badge" className="shrink-0 rounded-full bg-primary px-1.5 font-mono text-[11px] font-medium tabular-nums text-primary-foreground" aria-label={`${conv.unreplied} sem resposta`}>
                  {conv.unreplied}
                </span>
              )}
            </div>
          </div>
        </div>
      </button>
    </li>
  );
}

function ThreadView({ conv, canReply, onBack }: { conv: Conversation; canReply: boolean; onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data: thread = [], isLoading } = useContactThread(conv.contact_id);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [thread.length]);

  const name = conv.last.contact?.name || "Contato";
  const phone = conv.last.contact?.phone || "";

  const send = async () => {
    const text = reply.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const instanceId = lastInstanceId(thread);
      const r = await invokeOutreach<{ success: boolean; error?: string | null }>("outreach-send", {
        action: "send_single",
        contacts: [{ contact_id: conv.contact_id, text }],
        origin: "inbox",
        ...(instanceId ? { instance_id: instanceId } : {}),
      });
      if (!r.success) throw new Error(r.error || "Não foi possível enviar");
      setReply("");
    } catch (e) {
      toastErro("enviar a resposta", e);
    } finally {
      setSending(false);
      queryClient.invalidateQueries({ queryKey: ["outreach-thread", conv.contact_id] });
      queryClient.invalidateQueries({ queryKey: ["outreach-inbox"] });
    }
  };

  return (
    <CardContent className="p-0 h-full flex flex-col">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--via-navy-06)] shrink-0">
        <Button variant="ghost" size="icon" className="h-7 w-7 lg:hidden" onClick={onBack} aria-label="Voltar para a lista">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <span className="h-8 w-8 rounded-full bg-[var(--via-navy-06)] flex items-center justify-center"><User className="h-4 w-4 text-foreground" strokeWidth={1.75} aria-hidden /></span>
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">{name}</p>
          <p className="text-xs text-muted-foreground truncate tabular-nums">{[phone, conv.last.contact?.company].filter(Boolean).join(" · ")}</p>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-4 py-4 space-y-3" aria-live="polite">
        {isLoading ? (
          <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          thread.map((m) => {
            const mine = m.direction === "outbound";
            return (
              <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[75%] rounded-2xl px-3 py-2 text-sm", mine ? "bg-primary text-primary-foreground rounded-br-sm" : "bg-[var(--via-navy-05)] rounded-bl-sm")}>
                  <p className="whitespace-pre-wrap break-words">{m.content || "(mídia)"}</p>
                  <p className={cn("font-mono text-[13px] tabular-nums mt-1 text-right", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>
                    {new Date(m.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    {mine && <span className="ml-1">{tick(m.status)}</span>}
                  </p>
                  {mine && m.status === "failed" && m.error_message && (
                    <p className="text-[10px] mt-1 opacity-90">Não saiu: {m.error_message}</p>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-[var(--via-navy-06)] px-4 py-3 shrink-0">
        {!canReply && <p className="text-xs text-destructive mb-2">Sem WhatsApp conectado: a resposta não vai sair. <Link to="/instances" className="underline">Conectar</Link></p>}
        <div className="flex gap-2">
          <Textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder="Escreva a resposta. Enter envia, Shift+Enter quebra a linha."
            className="text-sm min-h-[40px] max-h-[120px]"
            aria-label="Resposta"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <Button size="icon" className="shrink-0 h-10 w-10" disabled={!reply.trim() || sending || !canReply} onClick={send} aria-label="Enviar resposta">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </CardContent>
  );
}

function tick(status: string): string {
  if (status === "read") return "✓✓ lida";
  if (status === "delivered") return "✓✓";
  if (status === "sent") return "✓";
  if (status === "failed") return "✕";
  return "";
}
