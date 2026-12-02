import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { sourceLabel } from "@/lib/providers";
import { formatUsd } from "@/lib/contactFields";
import { useProviderCosts } from "@/hooks/useFunnelStats";
import SourceName from "@/components/brand/SourceName";
import { explicarErro } from "@/lib/erros";

const nf = new Intl.NumberFormat("pt-BR");

/** Custo por provedor e operação (provider_usage): onde o dinheiro foi no período. */
export default function ProviderCostPanel({ days }: { days: number }) {
  const { data, isLoading, error, refetch } = useProviderCosts(days);
  const top = data?.byProvider[0]?.costUsd ?? 0;

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base">Custo por provedor</CardTitle>
        <CardDescription>
          {data ? `${formatUsd(data.totalUsd)} em ${nf.format(data.rowsRead)} chamadas nos últimos ${days} dias` : `Últimos ${days} dias`}
          {data?.isTruncated && " · soma parcial (mais de 20 mil chamadas)"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : error ? (
          <div className="text-sm text-destructive">
            Não deu para somar o custo. {explicarErro(error)}{" "}
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => refetch()}>Tentar de novo</Button>
          </div>
        ) : !data?.byProvider.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma chamada paga registrada no período.</p>
        ) : (
          <ul className="space-y-4">
            {data.byProvider.map((p) => {
              const pct = top > 0 ? Math.max((p.costUsd / top) * 100, p.costUsd > 0 ? 2 : 0) : 0;
              return (
                <li key={p.provider}>
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="font-medium text-foreground"><SourceName source={p.provider} /></span>
                    <span className="font-mono tabular-nums text-foreground">{formatUsd(p.costUsd)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--via-navy-06)]">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                  <ul className="mt-1.5 space-y-0.5">
                    {p.operations.map((o) => (
                      <li key={o.operation} className="flex justify-between gap-3 font-mono text-[11px] tabular-nums text-[var(--via-ink-3)]">
                        <span className="truncate">{o.operation} · {nf.format(o.calls)} chamadas · {nf.format(o.hits)} acertos</span>
                        <span>{formatUsd(o.costUsd)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
