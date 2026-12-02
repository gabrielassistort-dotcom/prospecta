// Passo 1 do Compor: filtrar e marcar os contatos da abordagem.
import { Loader2, Search } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LEAD_STATUSES } from "@/lib/contactFields";
import { COMPOSE_LIMIT, type ComposeContact } from "@/hooks/useOutreachMessages";
import { BLOCK_REASON_LABEL, type BlockReason } from "./sendCompliance";

const ALL = "__all__";

type Props = {
  lists: Array<{ id: string; name: string }>;
  listId: string;
  status: string;
  search: string;
  onListChange: (v: string) => void;
  onStatusChange: (v: string) => void;
  onSearchChange: (v: string) => void;
  contacts: ComposeContact[];
  totalLoaded: number;
  isLoading: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  channelLabel: string;
  addressOf: (c: ComposeContact) => string;
  // Barrados (opt-out, perdido, bloqueado, telefone da empresa, supressão): aparecem desabilitados com o motivo.
  blocked?: Array<{ contact: ComposeContact; reason: BlockReason }>;
};

export function ContactPicker({
  lists, listId, status, search, onListChange, onStatusChange, onSearchChange,
  contacts, totalLoaded, isLoading, selected, onToggle, onToggleAll, channelLabel, addressOf, blocked = [],
}: Props) {
  const allChecked = contacts.length > 0 && contacts.every((c) => selected.has(c.id));
  const hidden = totalLoaded - contacts.length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium" htmlFor="compor-lista">Lista</label>
          <Select value={listId || ALL} onValueChange={(v) => onListChange(v === ALL ? "" : v)}>
            <SelectTrigger id="compor-lista"><SelectValue placeholder="Todas as listas" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas as listas</SelectItem>
              {lists.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium" htmlFor="compor-status">Status do contato</label>
          <Select value={status || ALL} onValueChange={(v) => onStatusChange(v === ALL ? "" : v)}>
            <SelectTrigger id="compor-status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos</SelectItem>
              {LEAD_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium" htmlFor="compor-busca">Buscar</label>
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="compor-busca" value={search} onChange={(e) => onSearchChange(e.target.value)} placeholder="Nome, empresa, cidade..." className="pl-8" />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--via-navy-06)] pt-3">
        <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
          <Checkbox checked={allChecked} onCheckedChange={onToggleAll} disabled={!contacts.length} aria-label="Marcar todos" />
          {selected.size} de {contacts.length} marcados
        </label>
        <div className="font-mono text-[11px] tabular-nums text-[var(--via-ink-3)]">
          {hidden > 0 && <span>{hidden} sem {channelLabel} ficaram de fora. </span>}
          {blocked.length > 0 && <span>{blocked.length} não podem receber. </span>}
          {totalLoaded >= COMPOSE_LIMIT && <span>Mostrando os {COMPOSE_LIMIT} de maior score; refine o filtro para ver outros.</span>}
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando contatos...
        </div>
      ) : contacts.length === 0 && !blocked.length ? (
        <p className="text-sm text-muted-foreground text-center py-10">
          Nenhum contato com {channelLabel} neste filtro. Troque a lista ou o status.
        </p>
      ) : (
        <ScrollArea className="h-[320px] pr-2">
          <ul className="space-y-0.5">
            {contacts.map((c) => (
              <li key={c.id}>
                <label className="row-wash flex items-center gap-3 rounded-lg px-2 py-2 cursor-pointer">
                  <Checkbox checked={selected.has(c.id)} onCheckedChange={() => onToggle(c.id)} aria-label={`Marcar ${c.name}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{c.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {[c.company, c.city, addressOf(c)].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {c.score > 0 && <span className="pill pill--soft shrink-0 font-mono tabular-nums">score {c.score}</span>}
                </label>
              </li>
            ))}
            {blocked.map(({ contact: c, reason }) => (
              <li key={`blocked-${c.id}`}>
                <div className="flex items-center gap-3 rounded-lg px-2 py-2 opacity-60" aria-disabled="true">
                  <Checkbox checked={false} disabled aria-label={`${c.name} não pode receber: ${BLOCK_REASON_LABEL[reason]}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{c.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{[c.company, c.city].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className="pill pill--soft shrink-0">{BLOCK_REASON_LABEL[reason]}</span>
                </div>
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </div>
  );
}
