import { Mail, Phone, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import MetricCard from "@/components/layout/MetricCard";
import { CHART_RAMP, CHART_DANGER, CHART_GRID, CHART_AXIS_TICK, CHART_TOOLTIP_STYLE, CHART_CURSOR } from "./chartTheme";
import { sourceLabel } from "@/lib/providers";
import { STATS_MAX_ROWS, useContactStats } from "@/hooks/useContactStats";
import { explicarErro } from "@/lib/erros";

const TOOLTIP_STYLE = CHART_TOOLTIP_STYLE;

// Etapas na rampa navy (mais avançada, mais tinta); coral só no opt-out. O eixo X dá o rótulo.
const STATUS_COLORS: Record<string, string> = {
  novo: CHART_RAMP[4],
  contatado: CHART_RAMP[3],
  respondeu: CHART_RAMP[2],
  qualificado: CHART_RAMP[1],
  reuniao: CHART_RAMP[0],
  venda: CHART_RAMP[0],
  perdido: "var(--via-navy-14)",
  optout: CHART_DANGER,
};

const MAX_SOURCES = 8;

function ChartSkeleton() {
  return <Skeleton className="h-[240px] w-full" />;
}

function QualityBar({ label, count, pct, icon: Icon }: { label: string; count: number; pct: number; icon: typeof Phone }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-foreground"><Icon className="h-4 w-4 text-muted-foreground" />{label}</span>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{count} ({pct}%)</span>
      </div>
      <div className="h-2 rounded-full bg-[var(--via-navy-06)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Aba "Contatos" da análise: volume, fontes, status e qualidade dos dados. */
export default function ContactsAnalytics() {
  const { data, isLoading, error, refetch } = useContactStats();

  if (error) {
    return (
      <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-6 text-center">
        <p className="text-sm text-destructive">Não deu para calcular os números dos contatos. {explicarErro(error)}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>Tentar de novo</Button>
      </div>
    );
  }

  const s = data?.summary;
  const sources = (s?.bySource ?? []).slice(0, MAX_SOURCES).map((x) => ({ ...x, label: sourceLabel(x.source) }));
  const isEmpty = !isLoading && (s?.total ?? 0) === 0;

  if (isEmpty) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--via-navy-14)] p-10 text-center">
        <Users className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <p className="text-muted-foreground">Ainda não há contatos. Rode uma busca ou importe uma planilha para ver os números aqui.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {data?.isTruncated && (
        <p className="rounded-xl bg-[var(--via-navy-06)] px-3 py-2 text-xs text-foreground">A base passou de {STATS_MAX_ROWS} contatos; os números abaixo usam os primeiros {STATS_MAX_ROWS}.</p>
      )}

      {(isLoading || (s?.total ?? 0) > 0) && (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <MetricCard label="Total de contatos" value={String(s?.total ?? 0)} isLoading={isLoading} />
        <MetricCard label="Novos nos últimos 7 dias" value={String(s?.newThisWeek ?? 0)} isLoading={isLoading} />
        <MetricCard label="Score médio" value={String(s?.avgScore ?? 0)} isLoading={isLoading} />
        <MetricCard label="Com telefone" value={`${s?.phonePct ?? 0}%`} isLoading={isLoading} />
      </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Contatos novos por dia</CardTitle>
            <CardDescription>Últimos 14 dias</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading || !s ? <ChartSkeleton /> : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={s.byDay}>
                  <CartesianGrid vertical={false} stroke={CHART_GRID} />
                  <XAxis dataKey="label" tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CHART_CURSOR} />
                  <Bar dataKey="total" name="Contatos" fill={CHART_RAMP[0]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Qualidade dos dados</CardTitle>
            <CardDescription>Quanto da base dá para abordar</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoading || !s ? <ChartSkeleton /> : (
              <>
                <QualityBar label="Com telefone" count={s.withPhone} pct={s.phonePct} icon={Phone} />
                <QualityBar label="Com e-mail" count={s.withEmail} pct={s.emailPct} icon={Mail} />
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Por fonte</CardTitle>
            <CardDescription>De onde vieram os contatos{(s?.bySource.length ?? 0) > MAX_SOURCES ? ` (as ${MAX_SOURCES} maiores)` : ""}</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading || !s ? <ChartSkeleton /> : (
              <ResponsiveContainer width="100%" height={Math.max(160, sources.length * 34)}>
                <BarChart data={sources} layout="vertical" margin={{ left: 16 }}>
                  <CartesianGrid horizontal={false} stroke={CHART_GRID} />
                  <XAxis type="number" allowDecimals={false} tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="label" width={120} tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CHART_CURSOR} />
                  <Bar dataKey="total" name="Contatos" fill={CHART_RAMP[0]} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Por status</CardTitle>
            <CardDescription>Em que ponto da prospecção cada contato está</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading || !s ? <ChartSkeleton /> : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={s.byStatus}>
                  <CartesianGrid vertical={false} stroke={CHART_GRID} />
                  <XAxis dataKey="label" tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CHART_CURSOR} />
                  <Bar dataKey="total" name="Contatos" radius={[4, 4, 0, 0]}>
                    {s.byStatus.map((x) => (
                      <Cell key={x.status} fill={STATUS_COLORS[x.status] ?? CHART_RAMP[4]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
