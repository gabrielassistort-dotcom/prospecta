// Histórico do que saiu: abordagem, fluxo e disparo, com status de entrega.
import { useState, type ReactNode } from "react";
import { CheckCheck, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import PageHeader from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BrandIcon } from "@/components/brand/brand-icon";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSentMessages } from "@/hooks/useOutreachMessages";
import { ChannelBadge, MessageStatusBadge } from "@/components/mensagens/MessageBadges";
import { SOURCE_LABELS, metaString, recipientOf, timeAgo, type OutreachChannel, type OutreachMessage } from "@/components/mensagens/outreach";

const ALL = "__all__";

export default function EnviadosPage() {
  const [channel, setChannel] = useState<"all" | OutreachChannel>("all");
  const [source, setSource] = useState<string>("abordagem");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<OutreachMessage | null>(null);

  const { data, isLoading, isError } = useSentMessages({
    channel: channel === "all" ? undefined : channel,
    source: source === ALL ? undefined : source,
    page,
  });
  const messages = data?.messages ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / (data?.pageSize ?? 25)));

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Mensagens"
        title="Enviados"
        description="Tudo que saiu, com o status de entrega que o WhatsApp devolve."
        actions={<span className="pill pill--soft tabular-nums">{total} mensage{total === 1 ? "m" : "ns"}</span>}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={channel} onValueChange={(v) => { setChannel(v as typeof channel); setPage(1); }}>
          <TabsList>
            <TabsTrigger value="all">Todos</TabsTrigger>
            <TabsTrigger value="whatsapp"><span aria-hidden className="inline-flex"><BrandIcon id="whatsapp" size={14} /></span>WhatsApp</TabsTrigger>
            <TabsTrigger value="email">E-mail</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select value={source} onValueChange={(v) => { setSource(v); setPage(1); }}>
          <SelectTrigger className="w-[180px]" aria-label="Origem"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="abordagem">Só abordagem</SelectItem>
            <SelectItem value="flow">Fluxos</SelectItem>
            <SelectItem value="broadcast">Disparos</SelectItem>
            <SelectItem value={ALL}>Todas as origens</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : isError ? (
            <p className="py-12 text-center text-sm text-destructive">Não foi possível carregar as mensagens. Atualize a página.</p>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center py-12 gap-2 text-center">
              <CheckCheck className="h-10 w-10 text-[var(--via-navy-20)]" strokeWidth={1.5} />
              <p className="text-sm text-muted-foreground">Nada enviado com esse filtro ainda.</p>
              <p className="text-xs text-[var(--via-ink-3)]">As mensagens mandadas em Compor aparecem aqui.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[220px]">Contato</TableHead>
                  <TableHead className="w-[110px]">Canal</TableHead>
                  <TableHead>Mensagem</TableHead>
                  <TableHead className="w-[100px]">Status</TableHead>
                  <TableHead className="w-[90px] text-right">Quando</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody data-via-mask>
                {messages.map((m) => {
                  const subject = metaString(m.metadata, "subject");
                  return (
                    <TableRow key={m.id} className="row-wash cursor-pointer" onClick={() => setOpen(m)}>
                      <TableCell>
                        <button type="button" className="text-left w-full" onClick={(e) => { e.stopPropagation(); setOpen(m); }}>
                          <p className="text-sm font-medium truncate">{m.contact?.name || "Contato removido"}</p>
                          <p className="font-mono text-xs tabular-nums text-muted-foreground truncate">{recipientOf(m)}</p>
                        </button>
                      </TableCell>
                      <TableCell><ChannelBadge channel={m.channel} /></TableCell>
                      <TableCell>
                        <p className="text-xs text-muted-foreground truncate max-w-[360px]">
                          {subject && <span className="font-medium text-foreground">{subject} · </span>}
                          {m.content}
                        </p>
                      </TableCell>
                      <TableCell><MessageStatusBadge status={m.status} /></TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums text-[var(--via-ink-3)]" title={new Date(m.created_at).toLocaleString("pt-BR")}>
                        {timeAgo(m.created_at)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">Página {page} de {totalPages}</p>
          <div className="flex gap-1">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior"><ChevronLeft className="h-3.5 w-3.5" /></Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Próxima página"><ChevronRight className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      )}

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent className="sm:max-w-lg">
          {open && <MessageDetail msg={open} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function MessageDetail({ msg }: { msg: OutreachMessage }) {
  const subject = metaString(msg.metadata, "subject");
  const instance = metaString(msg.metadata, "instance_name");
  return (
    <>
      <SheetHeader>
        <SheetTitle className="flex items-center gap-2">
          <ChannelBadge channel={msg.channel} /> <MessageStatusBadge status={msg.status} />
        </SheetTitle>
      </SheetHeader>
      <dl className="mt-6 space-y-4 text-sm">
        <Field label="Contato">{msg.contact?.name || "Contato removido"}{msg.contact?.company ? ` · ${msg.contact.company}` : ""}</Field>
        <Field label="Para">{recipientOf(msg)}</Field>
        {subject && <Field label="Assunto">{subject}</Field>}
        <Field label="Mensagem"><div className="rounded-xl bg-[var(--via-navy-04)] p-3 whitespace-pre-wrap">{msg.content}</div></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Enviada em"><span className="font-mono tabular-nums">{new Date(msg.created_at).toLocaleString("pt-BR")}</span></Field>
          <Field label="Origem">{SOURCE_LABELS[msg.source] ?? msg.source}{instance ? ` · ${instance}` : ""}</Field>
        </div>
        {msg.error_message && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/[0.06] p-3">
            <p className="text-xs font-medium text-destructive mb-1">Por que falhou</p>
            <p className="text-xs text-destructive/90">{msg.error_message}</p>
          </div>
        )}
      </dl>
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="eyebrow mb-1">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
