import { useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { Ban, ChevronLeft, ChevronRight, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { sourceLabel } from "@/lib/providers";
import { SELECTABLE_LEAD_STATUSES, contactExtras, hasPhone, isAwaitingReply, type LeadStatus } from "@/lib/contactFields";
import { OptOutButton } from "@/components/contacts/OptOutButton";
import { BOARD_CARDS_PER_COLUMN, useLeadStatusBoard, type BoardContact } from "@/hooks/useLeadStatusBoard";
import { useContactActions } from "@/hooks/useContactActions";
import { explicarErro } from "@/lib/erros";

const DRAG_TYPE = "text/x-contact-id";

type CardProps = {
  contact: BoardContact;
  index: number;
  onMove: (id: string, status: LeadStatus) => void;
  isBusy: boolean;
};

function LeadCard({ contact, index, onMove, isBusy }: CardProps) {
  const x = contactExtras(contact);
  const prev = SELECTABLE_LEAD_STATUSES[index - 1];
  const next = SELECTABLE_LEAD_STATUSES[index + 1];

  const onDragStart = (e: DragEvent<HTMLLIElement>) => {
    e.dataTransfer.setData(DRAG_TYPE, contact.id);
    e.dataTransfer.effectAllowed = "move";
  };

  return (
    <li
      draggable={!isBusy}
      onDragStart={onDragStart}
      className="lift group cursor-grab rounded-xl border border-[var(--via-navy-08)] bg-card p-3 shadow-card hover:border-[var(--via-navy-14)] active:cursor-grabbing"
    >
      <Link to={`/contacts/${contact.id}`} className="block text-sm font-medium leading-tight tracking-[-0.01em] text-foreground hover:underline">
        {contact.name || "Sem nome"}
      </Link>
      {(x.title || contact.company) && (
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{[x.title, contact.company].filter(Boolean).join(" · ")}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
        <span className="badge-status bg-[var(--via-navy-04)] text-muted-foreground">{sourceLabel(contact.source || "manual")}</span>
        <span>{hasPhone(contact.phone) ? "com telefone" : "sem telefone"}</span>
        {x.email && <span>· com e-mail</span>}
        {isAwaitingReply(contact) && <span className="pill pill--solid">aguardando resposta</span>}
        <span className="ml-auto font-mono font-medium tabular-nums text-foreground">{contact.score}</span>
      </div>
      <div className="mt-2 flex justify-between border-t border-[var(--via-navy-06)] pt-2">
        <Button
          variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" disabled={!prev || isBusy}
          onClick={() => prev && onMove(contact.id, prev.value)}
          aria-label={prev ? `Mover ${contact.name} para ${prev.label}` : "Já está na primeira coluna"}
        >
          <ChevronLeft className="h-3 w-3" />{prev?.label}
        </Button>
        <OptOutButton
          contactId={contact.id}
          contactName={contact.name}
          trigger={(open, isPending) => (
            <Button
              variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive"
              onClick={open} disabled={isBusy || isPending}
              aria-label={`Marcar ${contact.name} como opt-out`} title="Marcar opt-out"
            >
              <Ban className="h-3 w-3" />
            </Button>
          )}
        />
        <Button
          variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" disabled={!next || isBusy}
          onClick={() => next && onMove(contact.id, next.value)}
          aria-label={next ? `Mover ${contact.name} para ${next.label}` : "Já está na última coluna"}
        >
          {next?.label}<ChevronRight className="h-3 w-3" />
        </Button>
      </div>
    </li>
  );
}

/** Aba "Status dos leads": kanban por contacts.status, arrastando ou pelos botões. */
export function LeadStatusBoard() {
  const { data: columns, isLoading, error, refetch } = useLeadStatusBoard();
  const { updateStatus } = useContactActions();
  const [filter, setFilter] = useState("");
  const [dropTarget, setDropTarget] = useState<LeadStatus | null>(null);

  const move = (id: string, status: LeadStatus) => updateStatus.mutate({ ids: [id], status });

  const onDrop = (e: DragEvent<HTMLElement>, status: LeadStatus) => {
    e.preventDefault();
    setDropTarget(null);
    const id = e.dataTransfer.getData(DRAG_TYPE);
    const from = columns?.find((c) => c.contacts.some((x) => x.id === id));
    if (id && from && from.status !== status) move(id, status);
  };

  if (error) {
    return (
      <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-6 text-center">
        <p className="text-sm text-destructive">Não deu para carregar os leads. {explicarErro(error)}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>Tentar de novo</Button>
      </div>
    );
  }

  const term = filter.trim().toLowerCase();
  const matches = (c: BoardContact) =>
    !term || c.name.toLowerCase().includes(term) || (c.company ?? "").toLowerCase().includes(term);
  const totalLeads = columns?.reduce((acc, c) => acc + c.total, 0) ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Arraste o card para outra coluna ou use as setas. Mostramos os {BOARD_CARDS_PER_COLUMN} mais recentes de cada etapa.
          Opt-out não é coluna: use o botão do card, que tira o contato de todo envio.
        </p>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar por nome ou empresa..." aria-label="Filtrar leads" className="pl-9" />
        </div>
      </div>

      {!isLoading && totalLeads === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--via-navy-14)] p-10 text-center">
          <Users className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">Nenhum lead com status ainda. Os contatos das suas buscas aparecem aqui como “Novo”.</p>
        </div>
      ) : (
        <div className="-mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2">
          {SELECTABLE_LEAD_STATUSES.map((s, index) => {
            const column = columns?.find((c) => c.status === s.value);
            const cards = (column?.contacts ?? []).filter(matches);
            return (
              <section
                key={s.value}
                aria-label={`Coluna ${s.label}`}
                onDragOver={(e) => { e.preventDefault(); setDropTarget(s.value); }}
                onDragLeave={() => setDropTarget((t) => (t === s.value ? null : t))}
                onDrop={(e) => onDrop(e, s.value)}
                className={cn(
                  "flex min-h-[320px] w-[272px] shrink-0 snap-start flex-col rounded-2xl border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] transition-colors",
                  dropTarget === s.value && "border-[var(--via-navy-20)] bg-[var(--via-navy-06)]",
                )}
              >
                <header className="flex items-center justify-between border-b border-[var(--via-navy-08)] p-3">
                  <h3 className="flex items-center gap-2 text-[13px] font-medium tracking-[-0.01em] text-foreground">
                    <span className={cn("h-2 w-2 rounded-full", s.dot)} aria-hidden="true" />{s.label}
                  </h3>
                  <span className="badge-status border border-[var(--via-navy-08)] bg-card font-mono tabular-nums text-muted-foreground">
                    {isLoading ? "…" : column?.total ?? 0}
                  </span>
                </header>
                <ul className="flex-1 space-y-2 overflow-y-auto p-2" style={{ maxHeight: "65vh" }}>
                  {isLoading ? (
                    [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-24 w-full" /></li>)
                  ) : cards.length === 0 ? (
                    <li className="py-6 text-center text-xs text-muted-foreground">
                      {term ? "Nenhum lead com esse filtro" : "Solte um card aqui"}
                    </li>
                  ) : (
                    cards.map((c) => (
                      <LeadCard key={c.id} contact={c} index={index} onMove={move} isBusy={updateStatus.isPending} />
                    ))
                  )}
                </ul>
                {column && column.total > column.contacts.length && (
                  <p className="border-t border-[var(--via-navy-08)] p-2 text-center text-[11px] text-muted-foreground">
                    E mais {column.total - column.contacts.length} contatos neste status. Use a busca nas listas para achar um específico.
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
