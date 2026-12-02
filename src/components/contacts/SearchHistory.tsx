import { AlertTriangle, CheckCircle2, History, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { sourceLabel } from "@/lib/providers";
import { parseSourceReports, reportDropped, reportPhone, searchStatusLabel, searchStatusTone } from "@/lib/contactFields";
import { RUNNING_SEARCH_STATUSES, type LeadSearchRow } from "@/hooks/useSearchesByList";
import SourceName from "@/components/brand/SourceName";
import { explicarErro } from "@/lib/erros";

type Props = {
  searches: LeadSearchRow[];
  isLoading: boolean;
  error: Error | null;
};

function SearchItem({ search }: { search: LeadSearchRow }) {
  const reports = parseSourceReports(search.source_reports);
  const isRunning = RUNNING_SEARCH_STATUSES.includes(search.status);
  const audience = search.audience === "b2c" ? "Pessoas (B2C)" : "Empresas (B2B)";

  return (
    <li className="rounded-xl border border-[var(--via-navy-06)] bg-[var(--via-navy-02)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{search.name}</p>
          <p className="text-xs text-muted-foreground">
            {sourceLabel(search.source)} · {audience} · <span className="font-mono tabular-nums text-[var(--via-ink-3)]">{format(new Date(search.created_at), "dd MMM yyyy, HH:mm", { locale: ptBR })}</span>
          </p>
        </div>
        <span className={cn("badge-status inline-flex items-center gap-1", searchStatusTone(search.status))}>
          {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
          {searchStatusLabel(search.status)}
        </span>
      </div>

      <p className="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
        {search.contacts_found} encontrados · {search.contacts_new} novos · {search.contacts_enriched} enriquecidos
      </p>

      {search.error_message && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {search.error_message}
        </p>
      )}

      {reports.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-[var(--via-navy-06)] pt-2" aria-label="Resultado por fonte">
          {reports.map((r) => (
            <li key={r.source} className="flex items-start gap-2 text-xs">
              {r.error
                ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />}
              <span className="w-28 shrink-0 font-medium text-foreground"><SourceName source={r.source} /></span>
              {r.error
                ? <span className="text-destructive">{r.error}</span>
                : <span className="text-muted-foreground">
                    <span className="font-mono tabular-nums">{r.found}</span> resultado{r.found === 1 ? "" : "s"}{reportDropped(r) && <> · {reportDropped(r)}</>}
                    {reportPhone(r) && <> · {reportPhone(r)}</>}
                    {r.phoneNote && <span className="block text-[var(--via-ink-2)]">{r.phoneNote}</span>}
                    {r.emailNote && <span className="block text-[var(--via-ink-2)]">{r.emailNote}</span>}
                  </span>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Histórico das buscas de uma lista com o relatório por fonte (e o erro de cada uma). */
export function SearchHistory({ searches, isLoading, error }: Props) {
  return (
    <section className="glass-card p-5" aria-labelledby="search-history-title">
      <h2 id="search-history-title" className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
        <History className="h-4 w-4 text-muted-foreground" /> Buscas desta lista
      </h2>
      {isLoading ? (
        <div className="space-y-2">
          {[0, 1].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">Não deu para carregar o histórico de buscas. {explicarErro(error)}</p>
      ) : searches.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma busca foi feita para esta lista. Os contatos vieram de importação ou cadastro manual.
        </p>
      ) : (
        <ul className="space-y-2">
          {searches.map((s) => <SearchItem key={s.id} search={s} />)}
        </ul>
      )}
    </section>
  );
}
