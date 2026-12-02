import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AlertTriangle, ArrowLeft, BadgeCheck, Building2, ChevronLeft, ChevronRight, Download, Layers, Loader2, Search, Users, X,
  Bot,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import CnpjEnrichDialog from "@/components/contacts/CnpjEnrichDialog";
import FlowCrmSendButton from "@/components/contacts/FlowCrmSendButton";
import NinaWarmupControl from "@/components/contacts/NinaWarmupControl";
import { useNinaWarmup } from "@/hooks/useNinaWarmup";
import { useListFolders } from "@/hooks/useListFolders";
import NinaSendButton from "@/components/contacts/NinaSendButton";
import NinaFailedNotice from "@/components/contacts/NinaFailedNotice";
import VerifyContactsButton from "@/components/contacts/VerifyContactsButton";
import { toast } from "sonner";
import { toastErro, explicarErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LeadStatusSelect } from "@/components/contacts/LeadStatusSelect";
import { AssignOwnerSelect, OwnerFilterSelect } from "@/components/contacts/OwnerControls";
import PageHeader from "@/components/layout/PageHeader";
import { SearchHistory } from "@/components/contacts/SearchHistory";
import { cn } from "@/lib/utils";
import { sourceLabel } from "@/lib/providers";
import {
  KNOWN_CONTACT_SOURCES, LEAD_STATUSES, OWNER_ALL, buildContactsCsv, contactExtras, csvFileName, defaultOwnerFilter, hasPhone,
} from "@/lib/contactFields";
import { useAuth } from "@/hooks/useAuth";
import { useModules } from "@/hooks/useModules";
import { ownerName, useContactOwners } from "@/hooks/useContactOwners";
import { downloadCsv } from "@/lib/downloadCsv";
import { fetchContactIdsByList, useContactList, useContactsByList, type ContactRow } from "@/hooks/useContactsByList";
import { DeleteContactsButton, MoveContactsButton } from "@/components/contacts/BulkMoveDelete";
import { useSearchesByList } from "@/hooks/useSearchesByList";
import { useContactActions } from "@/hooks/useContactActions";
import { fetchContactsForExport } from "@/hooks/useContactExport";
import SourceName from "@/components/brand/SourceName";
import { viaValor } from "@/lib/via";

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;

function scoreTone(score: number): string {
  // Intensidade pela tinta, sem semáforo.
  if (score >= 80) return "font-semibold text-foreground";
  if (score >= 50) return "font-medium text-muted-foreground";
  return "text-[var(--via-ink-3)]";
}

function TableSkeleton() {
  return (
    <div className="glass-card space-y-2 p-4">
      {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  );
}

type RowProps = {
  contact: ContactRow;
  isSelected: boolean;
  onToggle: (id: string) => void;
  onStatus: (id: string, status: string) => void;
  isBusy: boolean;
  owner: string;
};

function ContactTableRow({ contact, isSelected, onToggle, onStatus, isBusy, owner }: RowProps) {
  const x = contactExtras(contact);
  return (
    <TableRow data-state={isSelected ? "selected" : undefined} data-selected={isSelected} className="row-wash">
      <TableCell className="w-10">
        <Checkbox checked={isSelected} onCheckedChange={() => onToggle(contact.id)} aria-label={`Selecionar ${contact.name}`} />
      </TableCell>
      <TableCell>
        <Link to={`/contacts/${contact.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
          {contact.name || "Sem nome"}
        </Link>
        {(x.title || contact.company) && (
          <p className="text-xs text-muted-foreground">{[x.title, contact.company].filter(Boolean).join(" · ")}</p>
        )}
      </TableCell>
      <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
        {hasPhone(contact.phone) ? (
          <span className="inline-flex items-center gap-1">
            {contact.phone}
            {x.whatsappVerified && <BadgeCheck className="h-3.5 w-3.5 text-success" aria-label="WhatsApp verificado" />}
          </span>
        ) : <span className="font-sans text-[var(--via-ink-3)]">sem telefone</span>}
      </TableCell>
      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
        {x.email ? (
          <span className="inline-flex items-center gap-1">
            {x.email}
            {x.emailVerified && <BadgeCheck className="h-3.5 w-3.5 text-success" aria-label="E-mail verificado" />}
          </span>
        ) : "-"}
      </TableCell>
      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{contact.city || "-"}</TableCell>
      <TableCell className="hidden lg:table-cell">
        <span className="pill pill--soft text-muted-foreground">{sourceLabel(contact.source || "manual")}</span>
      </TableCell>
      <TableCell className={cn("text-center font-mono text-sm tabular-nums", scoreTone(contact.score))}>{contact.score}</TableCell>
      <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">{owner || "-"}</TableCell>
      <TableCell>
        <LeadStatusSelect value={contact.status} onChange={(s) => onStatus(contact.id, s)} disabled={isBusy} />
      </TableCell>
    </TableRow>
  );
}

export default function ListDetailPage() {
  const { listId } = useParams<{ listId: string }>();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const { user, role } = useAuth();
  const modules = useModules();
  const warmup = useNinaWarmup(modules.state.entrega_nina);
  const { folders } = useListFolders();
  const [ownerChoice, setOwnerChoice] = useState<string | null>(null);
  const owner = ownerChoice ?? defaultOwnerFilter(role);
  const { data: owners = [] } = useContactOwners();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [isExporting, setIsExporting] = useState(false);
  const [isSelectingAll, setIsSelectingAll] = useState(false);
  const [cnpjOpen, setCnpjOpen] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => { setSearch(searchInput); setPage(1); }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [searchInput]);

  const listQuery = useContactList(listId);
  const contactsQuery = useContactsByList(listId, { search, status, source, owner, userId: user?.id, page, pageSize: PAGE_SIZE });
  const searchesQuery = useSearchesByList(listId);
  const { updateStatus, assignOwner, enrich, enrichProgress } = useContactActions();

  const contacts = contactsQuery.data?.contacts ?? [];
  const total = contactsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Depois de mover ou excluir, a página atual pode deixar de existir.
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  const hasFilters = !!search || status !== "all" || source !== "all" || owner !== OWNER_ALL;
  const sourceOptions = [...new Set([...KNOWN_CONTACT_SOURCES, ...contacts.map((c) => c.source).filter(Boolean)])];
  const allOnPageSelected = contacts.length > 0 && contacts.every((c) => selected.has(c.id));

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const togglePage = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const c of contacts) {
        if (allOnPageSelected) next.delete(c.id); else next.add(c.id);
      }
      return next;
    });
  };

  // "Selecionar todos" do cabeçalho marca só a página; este pega a lista (ou o filtro) inteira.
  const selectAllInList = async () => {
    if (!listId) return;
    setIsSelectingAll(true);
    try {
      const ids = await fetchContactIdsByList(listId, { search, status, source, owner, userId: user?.id });
      setSelected(new Set(ids));
    } catch (err) {
      toastErro("selecionar todos os contatos", err);
    } finally {
      setIsSelectingAll(false);
    }
  };

  const changeFilter = (setter: (v: string) => void) => (value: string) => { setter(value); setPage(1); };

  const handleBulkStatus = async (newStatus: string) => {
    try {
      await updateStatus.mutateAsync({ ids: [...selected], status: newStatus });
      setSelected(new Set());
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };

  const handleBulkAssign = async (ownerId: string | null, ownerLabel: string) => {
    try {
      await assignOwner.mutateAsync({ ids: [...selected], ownerId, ownerLabel });
      setSelected(new Set());
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };

  const handleBulkEnrich = async () => {
    try {
      await enrich.mutateAsync([...selected]);
      setSelected(new Set());
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };

  const handleExport = async () => {
    if (!listId) return;
    setIsExporting(true);
    try {
      const rows = await fetchContactsForExport({ listId, status, source });
      if (rows.length === 0) { toast.info("Nenhum contato com esses filtros para exportar"); return; }
      downloadCsv(csvFileName(listQuery.data?.name ?? "lista"), buildContactsCsv(rows, sourceLabel));
      viaValor('lista_exportada');
      toast.success(`${rows.length} contatos exportados`);
    } catch (err) {
      toastErro("exportar a lista", err);
    } finally {
      setIsExporting(false);
    }
  };

  if (listQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <TableSkeleton />
      </div>
    );
  }

  if (listQuery.error || !listQuery.data) {
    return (
      <div className="glass-card mx-auto max-w-md p-8 text-center">
        <p className="eyebrow mb-1">Lista de contatos</p>
        <h1 className="text-[30px] font-medium tracking-[-0.025em] text-foreground">{listQuery.error ? "Não deu para abrir a lista" : "Lista não encontrada"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {listQuery.error ? explicarErro(listQuery.error) : "Ela pode ter sido excluída ou você não tem acesso."}
        </p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/contacts"><ArrowLeft className="mr-2 h-4 w-4" />Voltar para contatos</Link>
        </Button>
      </div>
    );
  }

  const list = listQuery.data;
  const folderAuto = !!list?.folder_id && folders.find((f) => f.id === list.folder_id)?.nina_auto === true;
  const isBusy = updateStatus.isPending || enrich.isPending || assignOwner.isPending;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div>
        <Link to="/contacts" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Contatos
        </Link>
        <PageHeader
          className="mb-0 mt-2"
          eyebrow="Lista de contatos"
          title={list.name}
          meta={
            <span className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{hasFilters ? `${total} no filtro` : `${total} contatos`}</span>
              <span>origem: {sourceLabel(list.source)}</span>
              <span>criada em {format(new Date(list.created_at), "dd MMM yyyy", { locale: ptBR })}</span>
            </span>
          }
          actions={
            <>
              {modules.state.b2b && (
                <Button variant="outline" className="gap-2" onClick={() => setCnpjOpen(true)}>
                  <Building2 className="h-4 w-4" /> Completar por CNPJ
                </Button>
              )}
              {modules.state.entrega_flowcrm && listId && (
                <FlowCrmSendButton listId={listId} selectedIds={[...selected]} disabled={total === 0} />
              )}
              {modules.state.entrega_nina && listId && (
                <NinaSendButton listId={listId} selectedIds={[...selected]} disabled={total === 0} />
              )}
              {modules.state.entrega_nina && listId && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="gap-2">
                      <Bot className="h-4 w-4" /> Aquecimento
                      <span className="pill pill--soft font-normal text-muted-foreground">{list.nina_auto || folderAuto ? "ligado" : "desligado"}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-[340px]">
                    <NinaWarmupControl
                      idPrefix="list-warm" scope="lista" auto={list.nina_auto === true} templateId={list.nina_template_id ?? null}
                      templates={warmup.templates} inheritedAuto={folderAuto} disabled={warmup.setListWarmup.isPending}
                      onChange={(choice) => warmup.setListWarmup.mutate({ listId, ...choice })}
                      onWarmNow={() => warmup.warmNow.mutate(listId)} warming={warmup.warmNow.isPending}
                    />
                  </PopoverContent>
                </Popover>
              )}
              <Button variant="outline" className="gap-2" data-via-event="exportar_lista" onClick={handleExport} disabled={isExporting || total === 0}>
                {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Exportar CSV
              </Button>
            </>
          }
        />
      </div>
      {modules.state.entrega_nina && listId && <NinaFailedNotice listId={listId} />}
      {listId && <CnpjEnrichDialog open={cnpjOpen} onOpenChange={setCnpjOpen} listId={listId} selectedIds={[...selected]} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar por nome, empresa, telefone ou cidade..."
            aria-label="Buscar contatos da lista"
            className="bg-card pl-10"
          />
        </div>
        <Select value={status} onValueChange={changeFilter(setStatus)}>
          <SelectTrigger className="w-40" aria-label="Filtrar por status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            {LEAD_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={source} onValueChange={changeFilter(setSource)}>
          <SelectTrigger className="w-44" aria-label="Filtrar por fonte"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as fontes</SelectItem>
            {sourceOptions.map((s) => <SelectItem key={s} value={s}><SourceName source={s} /></SelectItem>)}
          </SelectContent>
        </Select>
        <OwnerFilterSelect value={owner} onChange={(v) => { setOwnerChoice(v); setPage(1); }} />
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={() => { setSearchInput(""); setSearch(""); setStatus("all"); setSource("all"); setOwnerChoice(OWNER_ALL); setPage(1); }}>
            <X className="mr-1 h-4 w-4" />Limpar filtros
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="glass-card flex flex-wrap items-center gap-3 px-4 py-2" role="region" aria-label="Ações em lote">
          <span className="text-sm font-medium tabular-nums text-foreground">
            {selected.size} selecionado{selected.size > 1 ? "s" : ""}
          </span>
          {allOnPageSelected && selected.size < total && (
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void selectAllInList()} disabled={isSelectingAll || isBusy}>
              {isSelectingAll && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
              Selecionar os {total} contatos {hasFilters ? "do filtro" : "da lista"}
            </Button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <AssignOwnerSelect onAssign={handleBulkAssign} disabled={isBusy} />
            <LeadStatusSelect value="" placeholder="Mudar status para..." onChange={handleBulkStatus} disabled={isBusy} className="w-44" />
            <VerifyContactsButton contactIds={[...selected]} disabled={isBusy} />
            {modules.state.enriquecimento && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={handleBulkEnrich} disabled={isBusy}>
                {enrich.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
                {enrichProgress ? `Enriquecendo ${enrichProgress.done}/${enrichProgress.total}` : "Enriquecer"}
              </Button>
            )}
            <MoveContactsButton ids={[...selected]} onDone={() => setSelected(new Set())} disabled={isBusy} currentListId={listId} />
            <DeleteContactsButton ids={[...selected]} onDone={() => setSelected(new Set())} disabled={isBusy} />
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())} disabled={isBusy}>Limpar seleção</Button>
          </div>
        </div>
      )}

      {contactsQuery.isLoading ? (
        <TableSkeleton />
      ) : contactsQuery.error ? (
        <div className="rounded-[20px] border border-destructive/20 bg-destructive/[0.06] p-6 text-center">
          <p className="text-sm text-destructive">Não deu para carregar os contatos. {explicarErro(contactsQuery.error)}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => contactsQuery.refetch()}>Tentar de novo</Button>
        </div>
      ) : contacts.length === 0 ? (
        <div className="glass-card p-8 text-center">
          <Users className="mx-auto mb-3 h-10 w-10 text-[var(--via-navy-20)]" strokeWidth={1.5} />
          <p className="text-muted-foreground">
            {hasFilters ? "Nenhum contato com esses filtros. Tente limpar a busca ou trocar o status." : "Esta lista ainda não tem contatos. Rode uma busca ou importe um CSV para preenchê-la."}
          </p>
          {!hasFilters && (
            <Button asChild variant="outline" size="sm" className="mt-3"><Link to="/scraping">Fazer uma busca</Link></Button>
          )}
        </div>
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox checked={allOnPageSelected} onCheckedChange={togglePage} aria-label="Selecionar todos desta página" />
                  </TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead className="hidden md:table-cell">E-mail</TableHead>
                  <TableHead className="hidden lg:table-cell">Cidade</TableHead>
                  <TableHead className="hidden lg:table-cell">Fonte</TableHead>
                  <TableHead className="text-center">Score</TableHead>
                  <TableHead className="hidden xl:table-cell">Dono</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody data-via-mask className={cn(contactsQuery.isFetching && "opacity-60 transition-opacity")}>
                {contacts.map((c) => (
                  <ContactTableRow
                    key={c.id}
                    contact={c}
                    isSelected={selected.has(c.id)}
                    onToggle={toggleOne}
                    onStatus={(id, s) => updateStatus.mutate({ ids: [id], status: s })}
                    isBusy={isBusy}
                    owner={ownerName(c.owner_id, owners, user?.id)}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <nav className="flex items-center justify-between" aria-label="Paginação">
          <p className="font-mono text-xs text-[var(--via-ink-3)] tabular-nums">
            {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} de {total} contatos
          </p>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior">
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="px-2 font-mono text-xs font-medium tabular-nums">{page} / {totalPages}</span>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Próxima página">
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </nav>
      )}

      <SearchHistory
        searches={searchesQuery.data ?? []}
        isLoading={searchesQuery.isLoading}
        error={searchesQuery.error}
      />
    </div>
  );
}
