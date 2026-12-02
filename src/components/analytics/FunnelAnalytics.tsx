import { useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import MetricCard from "@/components/layout/MetricCard";
import { sourceLabel } from "@/lib/providers";
import { formatHours, formatPct, formatUsd, ratePct } from "@/lib/contactFields";
import { FUNNEL_PERIODS, useFunnelStats, type FunnelPeriod } from "@/hooks/useFunnelStats";
import { CHART_AXIS_TICK, CHART_CURSOR, CHART_GRID, CHART_LEGEND_STYLE, CHART_RAMP, CHART_TOOLTIP_STYLE } from "./chartTheme";
import ProviderCostPanel from "./ProviderCostPanel";
import SourceUsagePanel from "./SourceUsagePanel";
import SourceName from "@/components/brand/SourceName";
import { explicarErro } from "@/lib/erros";

const nf = new Intl.NumberFormat("pt-BR");

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp", email: "E-mail", instagram: "Instagram", instagram_dm: "Instagram (DM)", linkedin: "LinkedIn",
  call: "Ligação", sms: "SMS", voice: "Voz",
};

function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? channel;
}

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-[20px] border border-destructive/20 bg-destructive/[0.06] p-6 text-center">
      <p className="text-sm text-destructive">Não deu para calcular o funil. {message}</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Tentar de novo</Button>
    </div>
  );
}

/** Aba "Funil" da análise: a régua do gestor, por CONTATO (não por mensagem), com custo por etapa. */
export default function FunnelAnalytics() {
  const [days, setDays] = useState<FunnelPeriod>(30);
  const { data, isLoading, error, refetch, isFetching } = useFunnelStats(days);
  const t = data?.totals;
  const channels = (data?.byChannel ?? [])
    .map((c) => ({ ...c, label: channelLabel(c.channel), rate: ratePct(c.replied, c.contacted) }))
    .sort((a, b) => b.contacted - a.contacted);
  const openers = (data?.byOpener ?? [])
    .map((o) => ({ ...o, rate: ratePct(o.replied, o.sent) }))
    .sort((a, b) => b.sent - a.sent);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
          Base: contatos que entraram no período. Abordado é quem recebeu ao menos uma mensagem (1 a 1, campanha,
          follow-up, fluxo ou tarefa concluída); respondeu é quem mandou ao menos uma de volta. Reunião e venda contam
          pelo primeiro momento em que aconteceram: não somem se o lead depois virar perdido.
        </p>
        <ToggleGroup
          type="single"
          value={String(days)}
          onValueChange={(v) => v && setDays(Number(v) as FunnelPeriod)}
          aria-label="Período"
          className="rounded-full border border-[var(--via-navy-08)] bg-card p-0.5"
        >
          {FUNNEL_PERIODS.map((d) => (
            <ToggleGroupItem key={d} value={String(d)} className="h-8 rounded-full px-3 text-[13px] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
              {d} dias
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {error ? <ErrorBox message={explicarErro(error)} onRetry={() => refetch()} /> : (
        <>
          {/* Sem contato no período não há KPI zerado: a tabela abaixo já mostra o próximo passo. */}
          {(isLoading || (t?.contacts ?? 0) > 0) && (
          <section className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7" aria-label="Indicadores do funil">
            <MetricCard label="Contatos" value={nf.format(t?.contacts ?? 0)} isLoading={isLoading} hint={`entraram em ${days} dias`} />
            <MetricCard label="Abordados" value={nf.format(t?.contacted ?? 0)} isLoading={isLoading} hint={`${formatPct(ratePct(t?.contacted ?? 0, t?.contacts ?? 0))} dos contatos`} />
            <MetricCard label="Responderam" value={nf.format(t?.replied ?? 0)} isLoading={isLoading} hint={`${formatPct(ratePct(t?.replied ?? 0, t?.contacted ?? 0))} dos abordados`} />
            <MetricCard label="Reuniões" value={nf.format(t?.meetings ?? 0)} isLoading={isLoading} hint={`${formatPct(ratePct(t?.meetings ?? 0, t?.contacted ?? 0))} dos abordados`} />
            <MetricCard label="Vendas" value={nf.format(t?.sales ?? 0)} isLoading={isLoading} hint={`${formatPct(ratePct(t?.sales ?? 0, t?.meetings ?? 0))} das reuniões`} />
            <MetricCard label="Opt-outs" value={nf.format(t?.optouts ?? 0)} isLoading={isLoading} hint={`${formatPct(ratePct(t?.optouts ?? 0, t?.contacted ?? 0))} dos abordados`} />
            <MetricCard label="Custo total" value={formatUsd(t?.cost_usd ?? 0)} isLoading={isLoading} hint="busca, enriquecimento, IA e envio" />
          </section>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Por fonte</CardTitle>
              <CardDescription>
                Taxa de resposta por contato (responderam ÷ abordados). Custo da fonte dividido por contato com telefone,
                por conversa iniciada e por reunião.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
              ) : !data?.rows.length ? (
                <div className="py-8 text-center">
                  <p className="text-sm text-muted-foreground">Nenhum contato entrou nos últimos {days} dias.</p>
                  <Link to="/scraping" className="mt-1 inline-block text-[12px] font-medium text-foreground underline underline-offset-4">Fazer uma busca</Link>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table className={isFetching ? "opacity-60 transition-opacity" : undefined}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fonte</TableHead>
                        <TableHead className="text-right">Contatos</TableHead>
                        <TableHead className="text-right">Abordados</TableHead>
                        <TableHead className="text-right">Responderam</TableHead>
                        <TableHead className="text-right">Taxa de resposta</TableHead>
                        <TableHead className="text-right">Reunião ÷ abordados</TableHead>
                        <TableHead className="text-right">Mediana até 1ª resposta</TableHead>
                        <TableHead className="text-right">Custo</TableHead>
                        <TableHead className="text-right">Por contato c/ telefone</TableHead>
                        <TableHead className="text-right">Por conversa</TableHead>
                        <TableHead className="text-right">Por reunião</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rows.map((r) => (
                        <TableRow key={r.source} className="row-wash">
                          <TableCell className="font-medium text-foreground"><SourceName source={r.source} /></TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{nf.format(r.contacts)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{nf.format(r.contacted)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{nf.format(r.replied)}</TableCell>
                          <TableCell className="text-right font-mono font-medium tabular-nums text-foreground">{formatPct(r.replyRate)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{formatPct(r.meetingRate)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{formatHours(r.median_reply_hours)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{formatUsd(r.cost_usd)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-muted-foreground" title={`${nf.format(r.withPhone)} com telefone`}>{formatUsd(r.costPerPhone)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{formatUsd(r.costPerConversation)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{formatUsd(r.costPerMeeting)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {data && data.unattributedCostUsd > 0 && (
                <p className="mt-3 text-[12.5px] text-muted-foreground">
                  Custo não atribuído a fonte: <span className="font-mono tabular-nums text-foreground">{formatUsd(data.unattributedCostUsd)}</span>.
                  São chamadas de provedor sem contato daquela fonte no período (busca apagada, enriquecimento avulso ou
                  busca que não trouxe ninguém). Está no custo total, fora da tabela.
                </p>
              )}
              {data && (
                <p className="mt-3 font-mono text-[11px] text-[var(--via-ink-3)]">
                  {format(new Date(data.from), "dd/MM/yyyy")} a {format(new Date(data.to), "dd/MM/yyyy")} · “-” quando não há base para dividir
                </p>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="text-base">Por canal</CardTitle>
                <CardDescription>Contatos distintos abordados e que responderam em cada canal, no período.</CardDescription>
              </CardHeader>
              <CardContent>
                {isLoading ? <Skeleton className="h-[240px] w-full" /> : channels.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">Nenhuma mensagem no período.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={channels} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                      <CartesianGrid vertical={false} stroke={CHART_GRID} />
                      <XAxis dataKey="label" tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={CHART_TOOLTIP_STYLE}
                        cursor={CHART_CURSOR}
                        formatter={(v: number, name: string) => [nf.format(v), name]}
                        labelFormatter={(label: string) => {
                          const c = channels.find((x) => x.label === label);
                          return c ? `${label} · resposta ${formatPct(c.rate)}` : label;
                        }}
                      />
                      <Legend wrapperStyle={CHART_LEGEND_STYLE} iconType="circle" iconSize={8} />
                      <Bar dataKey="contacted" name="Abordados" fill={CHART_RAMP[3]} radius={[4, 4, 0, 0]} />
                      <Bar dataKey="replied" name="Responderam" fill={CHART_RAMP[0]} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
            <div className="space-y-4 lg:col-span-2">
              <ProviderCostPanel days={days} />
              <SourceUsagePanel />
            </div>
          </div>

          {openers.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Resposta por abertura</CardTitle>
                <CardDescription>Cada variante da primeira mensagem: quantas saíram e quantas pessoas responderam.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table aria-label="Resposta por abertura">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Variante</TableHead>
                        <TableHead className="text-right">Enviadas</TableHead>
                        <TableHead className="text-right">Responderam</TableHead>
                        <TableHead className="text-right">Taxa</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {openers.map((o) => (
                        <TableRow key={o.variant} className="row-wash">
                          <TableCell className="font-medium text-foreground">{o.variant}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{nf.format(o.sent)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{nf.format(o.replied)}</TableCell>
                          <TableCell className="text-right font-mono font-medium tabular-nums text-foreground">{formatPct(o.rate)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
