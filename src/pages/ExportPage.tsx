import { useState } from "react";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toastErro, explicarErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/layout/PageHeader";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { sourceLabel } from "@/lib/providers";
import { CSV_HEADER, KNOWN_CONTACT_SOURCES, SELECTABLE_LEAD_STATUSES, buildContactsCsv, csvFileName } from "@/lib/contactFields";
import { downloadCsv } from "@/lib/downloadCsv";
import { useContactListOptions } from "@/hooks/useContactsByList";
import { useListFolders } from "@/hooks/useListFolders";
import { listIdsOfFolder } from "@/lib/listFolders";
import { EXPORT_MAX_ROWS, fetchContactsForExport, useExportCount, type ExportFilters } from "@/hooks/useContactExport";
import SourceName from "@/components/brand/SourceName";
import { viaValor } from "@/lib/via";

const COLUMN_LABELS: Record<string, string> = {
  nome: "Nome", telefone: "Telefone", email: "E-mail", empresa: "Empresa", cargo: "Cargo", cidade: "Cidade",
  linkedin: "LinkedIn", instagram: "Instagram", site: "Site", fonte: "Fonte", status: "Status", score: "Score",
  tags: "Tags", criado_em: "Criado em", telefone_empresa: "Telefone da empresa", email_empresa: "E-mail da empresa",
};

export default function ExportPage() {
  const [filters, setFilters] = useState<ExportFilters>({ listId: "all", status: "all", source: "all", verifiedOnly: false });
  const [isExporting, setIsExporting] = useState(false);
  const [folderId, setFolderId] = useState("all");
  const listsQuery = useContactListOptions();
  const { folders } = useListFolders();
  const allLists = listsQuery.data ?? [];
  // Pasta escolhida: a lista "Todas" passa a valer só para as listas da pasta.
  const lists = folderId === "all" ? allLists : allLists.filter((l) => l.folder_id === folderId);
  const effective: ExportFilters = { ...filters, folderListIds: folderId === "all" ? null : listIdsOfFolder(allLists, folderId) };
  const countQuery = useExportCount(effective);

  const count = countQuery.data ?? 0;
  const setFilter = (key: keyof ExportFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value }));

  const fileBase = (() => {
    if (filters.listId === "none") return "contatos-sem-lista";
    if (filters.listId === "all") return folderId === "all" ? "contatos" : folders.find((f) => f.id === folderId)?.name ?? "pasta";
    return lists.find((l) => l.id === filters.listId)?.name ?? "lista";
  })();

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const rows = await fetchContactsForExport(effective);
      if (rows.length === 0) { toast.info("Nenhum contato com esses filtros para exportar"); return; }
      downloadCsv(csvFileName(fileBase), buildContactsCsv(rows, sourceLabel));
      viaValor('lista_exportada');
      toast.success(`${rows.length} contatos exportados em CSV`);
    } catch (err) {
      toastErro("exportar os contatos", err);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Base de contatos"
        title="Exportar contatos"
        description="Escolha a pasta ou a lista, o status e a fonte. Quem pediu para sair nunca entra no arquivo. O CSV abre no Excel e no Google Planilhas."
      />

      <section className="glass-card space-y-5 p-6">
        {folders.length > 0 && (
          <div className="space-y-1.5 sm:max-w-xs">
            <Label htmlFor="export-folder">Pasta</Label>
            <Select value={folderId} onValueChange={(v) => { setFolderId(v); setFilters((f) => ({ ...f, listId: "all" })); }}>
              <SelectTrigger id="export-folder"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as pastas</SelectItem>
                {folders.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="export-list">Lista</Label>
            {listsQuery.isLoading ? <Skeleton className="h-10 w-full" /> : (
              <Select value={filters.listId} onValueChange={setFilter("listId")}>
                <SelectTrigger id="export-list"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{folderId === "all" ? "Todas as listas" : "Todas as listas da pasta"}</SelectItem>
                  {folderId === "all" && <SelectItem value="none">Contatos sem lista</SelectItem>}
                  {lists.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {listsQuery.error && <p className="text-xs text-destructive">Não deu para carregar as listas.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="export-status">Status</Label>
            <Select value={filters.status} onValueChange={setFilter("status")}>
              <SelectTrigger id="export-status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {SELECTABLE_LEAD_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="export-source">Fonte</Label>
            <Select value={filters.source} onValueChange={setFilter("source")}>
              <SelectTrigger id="export-source"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {KNOWN_CONTACT_SOURCES.map((s) => <SelectItem key={s} value={s}><SourceName source={s} /></SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-[var(--via-navy-08)] p-3 text-sm">
          <Checkbox
            checked={!!filters.verifiedOnly}
            onCheckedChange={(v) => setFilters((f) => ({ ...f, verifiedOnly: v === true }))}
            aria-label="Só contatos verificados"
            className="mt-0.5"
          />
          <span>
            <span className="font-medium text-foreground">Só contatos verificados</span>
            <span className="block text-xs text-muted-foreground">WhatsApp conferido na instância, ou e-mail válido pela ZeroBounce ou pelo domínio (MX). Use Verificar na lista antes.</span>
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--via-navy-06)] pt-4">
          <div className="text-sm">
            {countQuery.isLoading ? <Skeleton className="h-5 w-32" /> : countQuery.error ? (
              <span className="text-destructive">Não deu para contar os contatos. {explicarErro(countQuery.error)}</span>
            ) : (
              <span className="text-foreground">
                <strong className="font-mono font-semibold tabular-nums">{count}</strong> contato{count === 1 ? "" : "s"} no filtro
                {count > EXPORT_MAX_ROWS && <span className="block text-xs text-warning">Serão exportados os <span className="font-mono tabular-nums">{EXPORT_MAX_ROWS}</span> mais recentes.</span>}
              </span>
            )}
          </div>
          <Button data-via-event="exportar_contatos" onClick={handleExport} disabled={isExporting || count === 0 || countQuery.isLoading} className="gap-2">
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {isExporting ? "Preparando arquivo..." : "Exportar CSV"}
          </Button>
        </div>
        {!countQuery.isLoading && !countQuery.error && count === 0 && (
          <p className="text-sm text-muted-foreground">Nenhum contato com esses filtros. Troque a lista, o status ou a fonte.</p>
        )}
      </section>

      <section className="glass-card p-5">
        <h2 className="eyebrow mb-2 flex items-center gap-2">
          <FileSpreadsheet className="h-3.5 w-3.5" /> Colunas do arquivo
        </h2>
        <p className="text-sm text-muted-foreground">{CSV_HEADER.map((c) => COLUMN_LABELS[c] ?? c).join(" · ")}</p>
        <p className="mt-2 text-xs text-muted-foreground">
          E-mail, cargo, LinkedIn, Instagram e site vêm do que as buscas e o enriquecimento acharam. Coluna vazia quer dizer que ainda não foi encontrado.
        </p>
      </section>
    </div>
  );
}
