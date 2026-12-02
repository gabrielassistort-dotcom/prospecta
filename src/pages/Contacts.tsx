import { useEffect, useState } from "react";
import { Plus, Search, Upload, Download, Tag, MoreVertical, Trash2, Edit, Loader2, Users, X, List, ChevronDown, ExternalLink, Folder, FolderOpen } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useContacts, CONTACTS_MAX_ROWS, Contact } from "@/hooks/useContacts";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import ContactImportDialog from "@/components/contacts/ContactImportDialog";
import PageHeader from "@/components/layout/PageHeader";
import { sourceLabel } from "@/lib/providers";
import { KNOWN_CONTACT_SOURCES, buildContactsCsv, contactExtras, defaultOwnerFilter, statusLabel, statusPill } from "@/lib/contactFields";
import { Checkbox } from "@/components/ui/checkbox";
import { LeadStatusSelect } from "@/components/contacts/LeadStatusSelect";
import { AssignOwnerSelect, OwnerFilterSelect } from "@/components/contacts/OwnerControls";
import { useAuth } from "@/hooks/useAuth";
import { useModules } from "@/hooks/useModules";
import { useContactOwners, ownerName } from "@/hooks/useContactOwners";
import { useContactActions } from "@/hooks/useContactActions";
import { DeleteContactsButton, MoveContactsButton } from "@/components/contacts/BulkMoveDelete";
import type { Json } from "@/integrations/supabase/types";
import SourceName from "@/components/brand/SourceName";
import ListFoldersDialog from "@/components/contacts/ListFoldersDialog";
import { useListFolders } from "@/hooks/useListFolders";
import { NO_FOLDER_LABEL, groupListsByFolder, listIdsOfFolder } from "@/lib/listFolders";
import { viaValor } from "@/lib/via";

const contactEmail = (c: { custom_fields?: unknown }) => contactExtras({ custom_fields: (c.custom_fields ?? null) as never }).email;

export default function Contacts() {
  const [search, setSearch] = useState("");
  const [activeList, setActiveList] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState("all");
  const { user, role } = useAuth();
  const modules = useModules();
  const [ownerChoice, setOwnerChoice] = useState<string | null>(null);
  const ownerFilter = ownerChoice ?? defaultOwnerFilter(role);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [folderListIds, setFolderListIds] = useState<string[] | null>(null);
  const { contacts, isTruncated, lists, isLoading, listsLoading, addContact, updateContact, deleteContact, addList, deleteLists } = useContacts(activeList, { source: sourceFilter, owner: ownerFilter, userId: user?.id, listIds: folderListIds });
  const { folders } = useListFolders();
  // Lista movida de pasta com o filtro de pasta ligado: o filtro acompanha.
  useEffect(() => {
    if (!activeFolder) return;
    const next = listIdsOfFolder(lists, activeFolder);
    setFolderListIds(prev => (prev && prev.join() === next.join() ? prev : next));
  }, [lists, activeFolder]);
  const [foldersDialogOpen, setFoldersDialogOpen] = useState(false);
  const [formListFolder, setFormListFolder] = useState("none");
  const { data: owners = [] } = useContactOwners();
  const { updateStatus, assignOwner } = useContactActions();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [addListDialogOpen, setAddListDialogOpen] = useState(false);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // Listas a excluir: uma (lixeira da linha) ou várias (caixinhas marcadas no seletor).
  const [deleteListIds, setDeleteListIds] = useState<string[] | null>(null);
  const [checkedLists, setCheckedLists] = useState<Set<string>>(new Set());
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [listPopoverOpen, setListPopoverOpen] = useState(false);
  const [listSearch, setListSearch] = useState("");

  // Form state
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formCompany, setFormCompany] = useState("");
  const [formCity, setFormCity] = useState("");
  const [formTags, setFormTags] = useState("");
  const [formListId, setFormListId] = useState<string>("");
  const [formListName, setFormListName] = useState("");
  const [formListSource, setFormListSource] = useState("manual");

  const filtered = contacts.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.company.toLowerCase().includes(search.toLowerCase()) ||
    c.phone.includes(search)
  );

  const totalContacts = contacts.length;
  const allVisibleSelected = filtered.length > 0 && filtered.every(c => selected.has(c.id));
  const isBulkBusy = updateStatus.isPending || assignOwner.isPending;

  const toggleOne = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleVisible = () => {
    setSelected(prev => {
      const next = new Set(prev);
      for (const c of filtered) {
        if (allVisibleSelected) next.delete(c.id); else next.add(c.id);
      }
      return next;
    });
  };

  const handleBulkAssign = async (ownerId: string | null, ownerLabel: string) => {
    try {
      await assignOwner.mutateAsync({ ids: [...selected], ownerId, ownerLabel });
      setSelected(new Set());
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };

  const handleBulkStatus = async (status: string) => {
    try {
      await updateStatus.mutateAsync({ ids: [...selected], status });
      setSelected(new Set());
    } catch {
      // o aviso de erro já sai no onError do hook
    }
  };
  const activeListObj = lists.find(l => l.id === activeList);

  const listNameById = new Map(lists.map(l => [l.id, l.name]));

  const filteredLists = lists.filter(l =>
    l.name.toLowerCase().includes(listSearch.toLowerCase())
  );
  // Com pasta criada, o seletor mostra as listas agrupadas; sem pasta nenhuma, fica a lista corrida de sempre.
  const folderGroups = folders.length > 0 ? groupListsByFolder(filteredLists, folders) : [];
  const activeFolderObj = folders.find(f => f.id === activeFolder);
  const pickList = (id: string | null) => {
    setActiveList(id); setActiveFolder(null); setFolderListIds(null); setListPopoverOpen(false); setListSearch(""); setSelected(new Set());
  };
  const pickFolder = (id: string) => {
    setActiveFolder(id); setFolderListIds(listIdsOfFolder(lists, id)); setActiveList(null); setListPopoverOpen(false); setListSearch(""); setSelected(new Set());
  };

  const toggleCheckedList = (id: string) => setCheckedLists(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Só conta lista que ainda existe (outra pessoa pode ter excluído enquanto o seletor estava aberto).
  const checkedListIds = lists.filter(l => checkedLists.has(l.id)).map(l => l.id);
  const allFilteredChecked = filteredLists.length > 0 && filteredLists.every(l => checkedLists.has(l.id));
  const toggleAllFiltered = () => setCheckedLists(prev => {
    const next = new Set(prev);
    for (const l of filteredLists) { if (allFilteredChecked) next.delete(l.id); else next.add(l.id); }
    return next;
  });

  const renderListRow = (l: (typeof lists)[number]) => (
                  <div
                    key={l.id}
                    className={cn(
                      "row-wash group flex items-center justify-between px-3 py-2 rounded-lg text-sm text-foreground cursor-pointer",
                    )}
                    data-selected={activeList === l.id}
                  >
                    <Checkbox
                      checked={checkedLists.has(l.id)}
                      onCheckedChange={() => toggleCheckedList(l.id)}
                      aria-label={`Selecionar lista ${l.name}`}
                      className="mr-2 shrink-0"
                    />
                    <button
                      className="min-w-0 flex-1 text-left truncate"
                      onClick={() => pickList(l.id)}
                    >
                      <span className="truncate">{l.name}</span>
                      <span className="font-mono text-xs tabular-nums text-[var(--via-ink-3)] ml-2">({l.contact_count})</span>
                    </button>
                    <Link
                      to={`/lists/${l.id}`}
                      onClick={() => setListPopoverOpen(false)}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-[var(--via-navy-08)] hover:text-foreground transition-all"
                      title="Abrir lista"
                      aria-label={`Abrir lista ${l.name}`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      onClick={(e) => { e.stopPropagation(); setDeleteListIds([l.id]); setListPopoverOpen(false); }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-destructive/10 hover:text-destructive transition-all"
                      title="Excluir lista"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
  );

  const openAddDialog = () => {
    setFormName(""); setFormPhone(""); setFormEmail(""); setFormCompany(""); setFormCity(""); setFormTags(""); setFormListId("");
    setEditContact(null);
    setAddDialogOpen(true);
  };

  const openEditDialog = (c: Contact) => {
    setFormName(c.name); setFormPhone(c.phone); setFormEmail(contactEmail(c)); setFormCompany(c.company); setFormCity(c.city);
    setFormTags((c.tags || []).join(", ")); setFormListId(c.list_id || "");
    setEditContact(c);
    setAddDialogOpen(true);
  };

  const handleSaveContact = async () => {
    // Contato para WhatsApp ou ligação pede telefone; contato para e-mail pede e-mail. Um dos dois basta.
    const email = formEmail.trim().toLowerCase();
    if (!formName.trim()) { toast.error("Informe o nome do contato."); return; }
    if (!formPhone.trim() && !email) { toast.error("Informe o telefone ou o e-mail: um dos dois é necessário para abordar o contato."); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast.error("O e-mail não parece válido. Confira o endereço."); return; }
    const tags = formTags.split(",").map(t => t.trim()).filter(Boolean);
    const previous = (editContact?.custom_fields && typeof editContact.custom_fields === "object" && !Array.isArray(editContact.custom_fields)
      ? editContact.custom_fields : {}) as Record<string, Json>;
    const custom_fields: Json = { ...previous, email };
    if (editContact) {
      await updateContact.mutateAsync({
        id: editContact.id, name: formName, phone: formPhone.trim(),
        company: formCompany, city: formCity, tags, custom_fields,
        list_id: formListId || null,
      });
    } else {
      await addContact.mutateAsync({
        name: formName, phone: formPhone.trim(), company: formCompany, city: formCity, custom_fields,
        tags, list_id: formListId || null, status: "novo", score: 0,
      });
    }
    setAddDialogOpen(false);
  };

  const handleCreateList = async () => {
    if (!formListName.trim()) { toast.error("Nome da lista obrigatório"); return; }
    await addList.mutateAsync({ name: formListName, source: formListSource, folder_id: formListFolder === "none" ? null : formListFolder });
    setAddListDialogOpen(false);
    setFormListName(""); setFormListSource("manual"); setFormListFolder("none");
  };

  const handleDeleteList = async () => {
    if (!deleteListIds?.length) return;
    try {
      if (activeList && deleteListIds.includes(activeList)) setActiveList(null);
      await deleteLists.mutateAsync(deleteListIds);
      setCheckedLists(new Set());
      setDeleteListIds(null);
    } catch {
      // o aviso de erro já sai no onError do hook
    }
  };

  const handleExportCsv = () => {
    // Mesmo formato da tela Exportar: e-mail, cargo e os dados da empresa vão junto, com as células protegidas.
    const csv = buildContactsCsv(contacts.map((c) => ({ ...c, source: c.source || "", custom_fields: c.custom_fields ?? null })), sourceLabel);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "contatos.csv"; a.click();
    URL.revokeObjectURL(url);
    viaValor('lista_exportada');
    toast.success("CSV exportado");
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Base de contatos"
        title="Contatos"
        meta={`${totalContacts} contatos · ${lists.length} listas`}
        actions={<>
          <Button variant="outline" className="gap-2" onClick={() => setImportDialogOpen(true)}>
            <Upload className="w-4 h-4" /> Importar
          </Button>
          <Button variant="outline" className="gap-2" data-via-event="exportar_csv" onClick={handleExportCsv} disabled={contacts.length === 0}>
            <Download className="w-4 h-4" /> Exportar
          </Button>
          <Button variant="outline" className="gap-2" onClick={() => setFoldersDialogOpen(true)}>
            <Folder className="w-4 h-4" /> Pastas
          </Button>
          <Button variant="outline" className="gap-2" onClick={() => { setFormListName(""); setFormListSource("manual"); setFormListFolder(activeFolder ?? "none"); setAddListDialogOpen(true); }}>
            <Users className="w-4 h-4" /> Nova lista
          </Button>
          <Button className="gap-2" onClick={openAddDialog}>
            <Plus className="w-4 h-4" /> Novo contato
          </Button>
        </>}
      />

      {/* Search + List Selector Row */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Buscar por nome, empresa, telefone..." aria-label="Buscar por nome, empresa, telefone..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10 bg-card" />
        </div>

        {/* Compact List Selector */}
        <Popover open={listPopoverOpen} onOpenChange={setListPopoverOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className="gap-2 min-w-[180px] justify-between">
              <div className="flex items-center gap-2 truncate">
                {activeFolderObj ? <FolderOpen className="w-4 h-4 shrink-0" /> : <List className="w-4 h-4 shrink-0" />}
                <span className="truncate text-sm">
                  {activeListObj ? activeListObj.name : activeFolderObj ? `Pasta ${activeFolderObj.name}` : "Todas as listas"}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[280px] p-0" align="end">
            <div className="p-2 border-b border-[var(--via-navy-06)]">
              <Input
                placeholder="Buscar lista..."
                aria-label="Buscar lista..."
                value={listSearch}
                onChange={e => setListSearch(e.target.value)}
                className="h-8 text-sm"
              />
            </div>
            <div className="max-h-[240px] overflow-y-auto p-1">
              <button
                onClick={() => pickList(null)}
                className={cn(
                  "row-wash w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm text-foreground",
                )}
                data-selected={!activeList && !activeFolder}
              >
                <span>Todas as listas</span>
                {!activeList && !activeFolder && <span className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">{contacts.length}</span>}
              </button>
              {listsLoading ? (
                <div className="flex justify-center py-3"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
              ) : filteredLists.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-3">Nenhuma lista encontrada</p>
              ) : (
                folderGroups.length > 0 ? folderGroups.map(g => (
                  <div key={g.folder?.id ?? "sem-pasta"} className="pt-1">
                    {g.folder ? (
                      <button
                        onClick={() => pickFolder(g.folder!.id)}
                        className="row-wash flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground"
                        data-selected={activeFolder === g.folder.id}
                        title={`Ver os contatos de todas as listas da pasta ${g.folder.name}`}
                      >
                        <span className="flex items-center gap-1.5 truncate"><Folder className="h-3.5 w-3.5 shrink-0" />{g.folder.name}</span>
                        <span className="font-mono tabular-nums normal-case">{g.contactCount}</span>
                      </button>
                    ) : (
                      <p className="px-3 py-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{NO_FOLDER_LABEL}</p>
                    )}
                    {g.lists.length === 0
                      ? <p className="px-3 pb-1 text-xs text-[var(--via-ink-3)]">Nenhuma lista aqui.</p>
                      : g.lists.map(renderListRow)}
                  </div>
                )) : filteredLists.map(renderListRow)
              )}
            </div>
            {filteredLists.length > 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-[var(--via-navy-06)] px-3 py-2">
                <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  <Checkbox checked={allFilteredChecked} onCheckedChange={toggleAllFiltered} aria-label="Selecionar todas as listas" />
                  {checkedListIds.length ? `${checkedListIds.length} ${checkedListIds.length === 1 ? "selecionada" : "selecionadas"}` : "Selecionar todas"}
                </label>
                {checkedListIds.length > 0 && (
                  <Button
                    variant="ghost" size="sm" className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => { setDeleteListIds(checkedListIds); setListPopoverOpen(false); }}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir {checkedListIds.length === 1 ? "lista" : `${checkedListIds.length} listas`}
                  </Button>
                )}
              </div>
            )}
          </PopoverContent>
        </Popover>

        {activeList && (
          <Button variant="outline" size="sm" className="gap-1.5 shrink-0" asChild>
            <Link to={`/lists/${activeList}`}><ExternalLink className="w-3.5 h-3.5" />Abrir lista</Link>
          </Button>
        )}

        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger className="w-[170px] shrink-0" aria-label="Filtrar por fonte"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as fontes</SelectItem>
            {KNOWN_CONTACT_SOURCES.map(s => <SelectItem key={s} value={s}><SourceName source={s} /></SelectItem>)}
          </SelectContent>
        </Select>

        <OwnerFilterSelect value={ownerFilter} onChange={(v) => { setOwnerChoice(v); setSelected(new Set()); }} />

        {(activeList || activeFolder || sourceFilter !== "all") && (
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => { pickList(null); setSourceFilter("all"); }} title="Limpar filtro" aria-label="Limpar filtro">
            <X className="w-4 h-4" />
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="glass-card flex flex-wrap items-center gap-3 px-4 py-2" role="region" aria-label="Ações em lote">
          <span className="text-sm font-medium tabular-nums text-foreground">
            {selected.size} selecionado{selected.size > 1 ? "s" : ""}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <AssignOwnerSelect onAssign={handleBulkAssign} disabled={isBulkBusy} />
            <LeadStatusSelect value="" placeholder="Mudar status para..." onChange={handleBulkStatus} disabled={isBulkBusy} className="w-44" />
            <MoveContactsButton ids={[...selected]} onDone={() => setSelected(new Set())} disabled={isBulkBusy} currentListId={activeList ?? undefined} />
            <DeleteContactsButton ids={[...selected]} onDone={() => setSelected(new Set())} disabled={isBulkBusy} />
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())} disabled={isBulkBusy}>Limpar seleção</Button>
          </div>
        </div>
      )}

      {isTruncated && (
        <p className="text-[13px] text-muted-foreground">
          A base passou de <span className="font-mono tabular-nums">{CONTACTS_MAX_ROWS.toLocaleString("pt-BR")}</span> contatos: a tela mostra os mais recentes. Escolha uma lista ou um filtro para ver os demais.
        </p>
      )}

      {/* Table */}
      {isLoading ? (
        <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : filtered.length === 0 ? (
        <div className="glass-card text-center p-8">
          <Users className="w-12 h-12 mx-auto text-[var(--via-navy-20)] mb-3" strokeWidth={1.5} />
          <p className="text-muted-foreground mb-2">
            {ownerFilter === "mine" && !search && sourceFilter === "all"
              ? "Nenhum lead atribuído a você. Troque o filtro de dono para “Todos os donos” ou “Sem dono”."
              : search || sourceFilter !== "all" || ownerFilter !== "all" ? "Nenhum contato encontrado com esse filtro" : "Nenhum contato cadastrado"}
          </p>
          <Button variant="outline" size="sm" onClick={openAddDialog}><Plus className="w-4 h-4 mr-2" />Adicionar contato</Button>
        </div>
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--via-border-soft)] bg-[var(--via-navy-04)] text-[13px] text-muted-foreground">
                  <th className="w-10 p-4">
                    <Checkbox checked={allVisibleSelected} onCheckedChange={toggleVisible} aria-label="Selecionar todos os contatos" />
                  </th>
                  <th className="text-left font-medium p-4">Nome</th>
                  <th className="text-left font-medium p-4">Telefone</th>
                  <th className="text-left font-medium p-4">E-mail</th>
                  <th className="text-left font-medium p-4">Empresa</th>
                  <th className="text-left font-medium p-4">Cidade</th>
                  <th className="text-left font-medium p-4">Lista</th>
                  <th className="text-left font-medium p-4">Fonte</th>
                  <th className="text-left font-medium p-4">Status</th>
                  <th className="text-left font-medium p-4">Dono</th>
                  <th className="text-center font-medium p-4">Score</th>
                  <th className="text-left font-medium p-4">Tags</th>
                  <th className="p-4" />
                </tr>
              </thead>
              <tbody data-via-mask>
                {filtered.map((c) => (
                  <tr key={c.id} className="row-wash border-b border-[var(--via-navy-04)] last:border-0" data-selected={selected.has(c.id)}>
                    <td className="w-10 p-4">
                      <Checkbox checked={selected.has(c.id)} onCheckedChange={() => toggleOne(c.id)} aria-label={`Selecionar ${c.name}`} />
                    </td>
                    <td className="p-4 text-sm font-medium text-foreground">
                      <Link to={`/contacts/${c.id}`} className="underline-offset-4 hover:underline">{c.name}</Link>
                    </td>
                    <td className="p-4 text-muted-foreground font-mono text-xs tabular-nums">{c.phone}</td>
                    <td className="max-w-[220px] truncate p-4 text-sm text-muted-foreground" title={contactEmail(c) || undefined}>{contactEmail(c) || "-"}</td>
                    <td className="p-4 text-sm text-muted-foreground">{c.company || "-"}</td>
                    <td className="p-4 text-sm text-muted-foreground">{c.city || "-"}</td>
                    <td className="p-4 text-sm text-muted-foreground">
                      {c.list_id && listNameById.has(c.list_id) ? (
                        <Link to={`/lists/${c.list_id}`} className="underline-offset-4 hover:text-foreground hover:underline">{listNameById.get(c.list_id)}</Link>
                      ) : "-"}
                    </td>
                    <td className="p-4 text-xs text-muted-foreground">{c.source ? <SourceName source={c.source} size={13} /> : "-"}</td>
                    <td className="p-4">
                      <span className={statusPill(c.status)}>{statusLabel(c.status).toLowerCase()}</span>
                    </td>
                    <td className="p-4 text-xs text-muted-foreground">{ownerName(c.owner_id, owners, user?.id) || "-"}</td>
                    <td className="p-4 text-center">
                      <span className={cn("font-mono text-sm tabular-nums", c.score >= 80 ? "font-semibold text-foreground" : c.score >= 50 ? "font-medium text-muted-foreground" : "text-[var(--via-ink-3)]")}>
                        {c.score}
                      </span>
                    </td>
                    <td className="p-4">
                      <div className="flex gap-1 flex-wrap">
                        {(c.tags || []).map((t) => (
                          <span key={t} className="pill pill--soft text-muted-foreground">
                            <Tag className="w-2.5 h-2.5" />{t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="p-4">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Mais ações" className="h-8 w-8"><MoreVertical className="w-3.5 h-3.5" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEditDialog(c)}><Edit className="w-4 h-4 mr-2" />Editar</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteId(c.id)}>
                            <Trash2 className="w-4 h-4 mr-2" />Remover
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Contact Dialog */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editContact ? "Editar contato" : "Novo contato"}</DialogTitle>
            <DialogDescription>{editContact ? "Atualize os dados do contato" : "Adicione um novo contato à base"}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nome *</Label>
              <Input placeholder="Nome completo" aria-label="Nome completo" value={formName} onChange={e => setFormName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-phone">Telefone</Label>
              <Input id="contact-phone" placeholder="+55 11 99999-9999" value={formPhone} onChange={e => setFormPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-email">E-mail</Label>
              <Input id="contact-email" type="email" placeholder="nome@empresa.com.br" value={formEmail} onChange={e => setFormEmail(e.target.value)} />
              <p className="text-[13px] text-muted-foreground">Preencha o telefone (WhatsApp ou ligação), o e-mail, ou os dois. Um dos dois é obrigatório.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Empresa</Label>
                <Input placeholder="Empresa" aria-label="Empresa" value={formCompany} onChange={e => setFormCompany(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Cidade</Label>
                <Input placeholder="Cidade" aria-label="Cidade" value={formCity} onChange={e => setFormCity(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Tags <span className="text-xs text-muted-foreground">(separadas por vírgula)</span></Label>
              <Input placeholder="tag1, tag2" aria-label="tag1, tag2" value={formTags} onChange={e => setFormTags(e.target.value)} />
            </div>
            {lists.length > 0 && (
              <div className="space-y-1.5">
                <Label>Lista</Label>
                <Select value={formListId} onValueChange={setFormListId}>
                  <SelectTrigger><SelectValue placeholder="Selecione uma lista (opcional)" /></SelectTrigger>
                  <SelectContent>
                    {lists.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setAddDialogOpen(false)}>Cancelar</Button>
              <Button onClick={handleSaveContact} disabled={addContact.isPending || updateContact.isPending}>
                {(addContact.isPending || updateContact.isPending) && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                {editContact ? "Salvar" : "Adicionar"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ListFoldersDialog open={foldersDialogOpen} onOpenChange={setFoldersDialogOpen} lists={lists} ninaOn={modules.state.entrega_nina} />

      {/* New List Dialog */}
      <Dialog open={addListDialogOpen} onOpenChange={setAddListDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nova lista</DialogTitle>
            <DialogDescription>Crie uma lista para organizar seus contatos</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nome da lista *</Label>
              <Input placeholder="Ex: Leads Evento 2026" aria-label="Ex: Leads Evento 2026" value={formListName} onChange={e => setFormListName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Origem</Label>
              <Select value={formListSource} onValueChange={setFormListSource}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Manual</SelectItem>
                  <SelectItem value="importacao">Importação</SelectItem>
                  <SelectItem value="scraping">Scraping</SelectItem>
                  <SelectItem value="misto">Misto</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {folders.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="new-list-folder">Pasta</Label>
                <Select value={formListFolder} onValueChange={setFormListFolder}>
                  <SelectTrigger id="new-list-folder"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{NO_FOLDER_LABEL}</SelectItem>
                    {folders.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setAddListDialogOpen(false)}>Cancelar</Button>
              <Button onClick={handleCreateList} disabled={addList.isPending}>
                {addList.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                Criar lista
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Import CSV Dialog */}
      <ContactImportDialog
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        lists={lists}
        activeListId={activeList}
      />

      {/* Delete Contact Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover contato?</AlertDialogTitle>
            <AlertDialogDescription>Essa ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (deleteId) { deleteContact.mutate(deleteId); setDeleteId(null); } }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete List Confirmation */}
      <AlertDialog open={!!deleteListIds} onOpenChange={(open) => !open && !deleteLists.isPending && setDeleteListIds(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{(deleteListIds?.length ?? 0) > 1 ? `Excluir ${deleteListIds!.length} listas?` : "Excluir lista?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {(deleteListIds?.length ?? 0) > 1
                ? "Os contatos destas listas não serão excluídos, apenas desvinculados. Essa ação não pode ser desfeita."
                : "Os contatos desta lista não serão excluídos, apenas desvinculados. Essa ação não pode ser desfeita."}
              {(deleteListIds?.length ?? 0) > 1 && (
                <span className="mt-2 block text-[13px]">
                  {lists.filter(l => deleteListIds!.includes(l.id)).map(l => l.name).slice(0, 8).join(", ")}
                  {deleteListIds!.length > 8 ? ` e mais ${deleteListIds!.length - 8}` : ""}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void handleDeleteList(); }} disabled={deleteLists.isPending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleteLists.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
