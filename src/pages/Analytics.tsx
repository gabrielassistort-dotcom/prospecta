import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import PageHeader from "@/components/layout/PageHeader";
import MetricCard from "@/components/layout/MetricCard";
import { CHART_RAMP, CHART_DANGER, CHART_GRID, CHART_AXIS_TICK, CHART_TOOLTIP_STYLE, CHART_CURSOR, CHART_LEGEND_STYLE } from "@/components/analytics/chartTheme";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from "recharts";
import { format, subDays, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ContactsAnalytics from "@/components/analytics/ContactsAnalytics";
import FunnelAnalytics from "@/components/analytics/FunnelAnalytics";
import { useFunnelStats } from "@/hooks/useFunnelStats";
import { formatPct, ratePct } from "@/lib/contactFields";

/* ── hooks ────────────────────────────────────────────────── */

function useGlobalStats() {
  return useQuery({
    queryKey: ["analytics-global"],
    queryFn: async () => {
      const { count: totalSent } = await supabase
        .from("broadcast_recipients")
        .select("*", { count: "exact", head: true })
        .eq("status", "sent");

      const { count: totalFailed } = await supabase
        .from("broadcast_recipients")
        .select("*", { count: "exact", head: true })
        .eq("status", "failed");

      const { count: totalRecipients } = await supabase
        .from("broadcast_recipients")
        .select("*", { count: "exact", head: true });

      const { count: totalInbound } = await supabase
        .from("conversation_messages")
        .select("*", { count: "exact", head: true })
        .eq("direction", "inbound");

      const { count: totalCampaigns } = await supabase
        .from("broadcast_campaigns")
        .select("*", { count: "exact", head: true });

      return {
        totalSent: totalSent || 0,
        totalFailed: totalFailed || 0,
        totalRecipients: totalRecipients || 0,
        totalInbound: totalInbound || 0,
        totalCampaigns: totalCampaigns || 0,
      };
    },
  });
}

function useCampaignBreakdown() {
  return useQuery({
    queryKey: ["analytics-campaigns"],
    queryFn: async () => {
      const { data: campaigns } = await supabase
        .from("broadcast_campaigns")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(10);

      if (!campaigns?.length) return [];

      const rows = await Promise.all(
        campaigns.map(async (c) => {
          const { data: stats } = await supabase.rpc("get_campaign_response_stats", {
            p_campaign_id: c.id,
          });
          const s = stats as { total: number; sent: number; failed: number; replied: number } | null;
          return {
            id: c.id,
            name: c.name,
            status: c.status,
            messageType: c.message_type,
            total: s?.total || 0,
            sent: s?.sent || 0,
            failed: s?.failed || 0,
            replied: s?.replied || 0,
            deliveryRate: formatPct(ratePct(s?.sent ?? 0, s?.total ?? 0)),
            // Destinatários da campanha que responderam depois do envio ÷ enviados: taxa POR CAMPANHA.
            responseRate: formatPct(ratePct(s?.replied ?? 0, s?.sent ?? 0)),
          };
        })
      );
      return rows;
    },
  });
}

function useDailyVolume() {
  return useQuery({
    queryKey: ["analytics-daily-volume"],
    queryFn: async () => {
      const days: { name: string; enviados: number; falhas: number; respostas: number }[] = [];
      for (let i = 6; i >= 0; i--) {
        const day = subDays(new Date(), i);
        const dayStart = startOfDay(day).toISOString();
        const dayEnd = startOfDay(subDays(day, -1)).toISOString();

        const { count: sent } = await supabase
          .from("broadcast_recipients")
          .select("*", { count: "exact", head: true })
          .eq("status", "sent")
          .gte("sent_at", dayStart)
          .lt("sent_at", dayEnd);

        const { count: failed } = await supabase
          .from("broadcast_recipients")
          .select("*", { count: "exact", head: true })
          .eq("status", "failed")
          .gte("created_at", dayStart)
          .lt("created_at", dayEnd);

        const { count: replies } = await supabase
          .from("conversation_messages")
          .select("*", { count: "exact", head: true })
          .eq("direction", "inbound")
          .gte("created_at", dayStart)
          .lt("created_at", dayEnd);

        days.push({
          name: format(day, "dd/MM", { locale: ptBR }),
          enviados: sent || 0,
          falhas: failed || 0,
          respostas: replies || 0,
        });
      }
      return days;
    },
  });
}

function useRecentMessages() {
  return useQuery({
    queryKey: ["analytics-recent-messages"],
    queryFn: async () => {
      const { data } = await supabase
        .from("conversation_messages")
        .select("id, content, direction, created_at, contact_id")
        .order("created_at", { ascending: false })
        .limit(20);

      if (!data?.length) return [];

      // Get contact names
      const contactIds = [...new Set(data.map((m) => m.contact_id))];
      const { data: contacts } = await supabase
        .from("contacts")
        .select("id, name, phone")
        .in("id", contactIds);

      const contactMap = new Map(contacts?.map((c) => [c.id, c]) || []);

      return data.map((m) => ({
        id: m.id,
        content: m.content,
        direction: m.direction as "inbound" | "outbound",
        time: format(new Date(m.created_at), "dd/MM HH:mm"),
        contactName: contactMap.get(m.contact_id)?.name || "Desconhecido",
        contactPhone: contactMap.get(m.contact_id)?.phone || "",
      }));
    },
  });
}

/* ── component ────────────────────────────────────────────── */

const COLORS = CHART_RAMP;

const statusLabels: Record<string, string> = {
  active: "Ativa",
  sending: "Enviando",
  paused: "Pausada",
  completed: "Concluída",
  draft: "Rascunho",
  error: "Erro",
};

export default function Analytics() {
  const { data: stats, isLoading: statsLoading } = useGlobalStats();
  const { data: campaigns } = useCampaignBreakdown();
  const { data: dailyData } = useDailyVolume();
  const { data: messages } = useRecentMessages();
  // Taxa de resposta POR CONTATO e com todos os canais (1 a 1, campanha, follow-up, fluxo), não mensagens ÷ envios.
  const { data: funnel30, isLoading: funnelLoading } = useFunnelStats(30);

  const deliveryRate = formatPct(ratePct(stats?.totalSent ?? 0, stats?.totalRecipients ?? 0));
  const responseRate = formatPct(ratePct(funnel30?.totals.replied ?? 0, funnel30?.totals.contacted ?? 0));

  // Pie data for campaign status distribution
  const statusCounts = campaigns?.reduce((acc, c) => {
    acc[c.status] = (acc[c.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>) || {};

  const pieData = Object.entries(statusCounts).map(([key, val]) => ({
    name: statusLabels[key] || key,
    value: val,
  }));

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Análises"
        title="Análise de respostas"
        description="Funil por contato, custo por etapa, campanhas e a sua base de contatos."
      />

      <Tabs defaultValue="funil" className="space-y-6">
        <TabsList>
          <TabsTrigger value="funil">Funil</TabsTrigger>
          <TabsTrigger value="campanhas">Campanhas</TabsTrigger>
          <TabsTrigger value="contatos">Contatos</TabsTrigger>
        </TabsList>

        <TabsContent value="funil">
          <FunnelAnalytics />
        </TabsContent>

        <TabsContent value="contatos">
          <ContactsAnalytics />
        </TabsContent>

        <TabsContent value="campanhas" className="space-y-6">

          {/* Sem envio nem resposta, a fileira não aparece (nada de KPI zerado). */}
          {(statsLoading || (stats?.totalSent ?? 0) > 0 || (stats?.totalInbound ?? 0) > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <MetricCard label="Enviados em campanha" value={String(stats?.totalSent ?? 0)} isLoading={statsLoading} hint="destinatários com status enviado" />
            <MetricCard label="Mensagens recebidas" value={String(stats?.totalInbound ?? 0)} isLoading={statsLoading} hint="todas as entradas, não contatos" />
            <MetricCard label="Taxa de entrega" value={deliveryRate} isLoading={statsLoading} hint="enviadas ÷ destinatários de campanha" />
            <MetricCard label="Taxa de resposta por contato" value={responseRate} isLoading={funnelLoading} hint="responderam ÷ abordados, 30 dias, todos os canais" />
          </div>
          )}

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Daily volume */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Volume diário · últimos 7 dias</CardTitle>
              </CardHeader>
              <CardContent>
                {dailyData ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={dailyData}>
                      <CartesianGrid vertical={false} stroke={CHART_GRID} />
                      <XAxis dataKey="name" tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} cursor={CHART_CURSOR} />
                      <Legend wrapperStyle={CHART_LEGEND_STYLE} iconType="circle" iconSize={8} />
                      <Bar dataKey="enviados" fill={CHART_RAMP[0]} radius={[4, 4, 0, 0]} name="Enviados" />
                      <Bar dataKey="respostas" fill={CHART_RAMP[3]} radius={[4, 4, 0, 0]} name="Mensagens recebidas" />
                      <Bar dataKey="falhas" fill={CHART_DANGER} radius={[4, 4, 0, 0]} name="Falhas" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-60 flex items-center justify-center">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Status pie */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Status das campanhas</CardTitle>
              </CardHeader>
              <CardContent>
                {pieData.length ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <PieChart>
                      <Pie
                        data={pieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={90}
                        paddingAngle={3}
                        dataKey="value"
                        label={({ name, value }) => `${name}: ${value}`}
                      >
                        {pieData.map((_, i) => (
                          <Cell key={i} fill={COLORS[i % COLORS.length]} stroke="transparent" />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="py-8 text-center">
                    <p className="text-sm text-muted-foreground">O status aparece quando a primeira campanha sair.</p>
                    <Link to="/campaigns" className="mt-1 inline-block text-sm font-medium text-foreground underline underline-offset-4">Criar uma campanha</Link>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Campaign breakdown table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Performance por campanha</CardTitle>
              <CardDescription>
                Últimas 10 campanhas. Resposta por campanha = destinatários que responderam depois do envio ÷ enviados.
                O 1 a 1 e o follow-up ficam na aba Funil.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campanha</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Enviados</TableHead>
                    <TableHead className="text-right">Falhas</TableHead>
                    <TableHead className="text-right">Responderam</TableHead>
                    <TableHead className="text-right">Taxa de entrega</TableHead>
                    <TableHead className="text-right">Resposta por campanha</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaigns?.length ? campaigns.map((c) => (
                    <TableRow key={c.id} className="row-wash">
                      <TableCell className="font-medium text-foreground max-w-[200px] truncate">{c.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{c.messageType}</Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{c.total}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{c.sent}</TableCell>
                      <TableCell className={`text-right font-mono tabular-nums ${c.failed > 0 ? "text-destructive" : "text-muted-foreground"}`}>{c.failed}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{c.replied}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-medium">{c.deliveryRate}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-medium">{c.responseRate}</TableCell>
                    </TableRow>
                  )) : (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground py-6">
                        Nenhuma campanha encontrada
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Recent messages */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Mensagens recentes</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contato</TableHead>
                    <TableHead>Direção</TableHead>
                    <TableHead>Mensagem</TableHead>
                    <TableHead>Data</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {messages?.length ? messages.map((m) => (
                    <TableRow key={m.id} className="row-wash">
                      <TableCell className="font-medium text-foreground">{m.contactName}</TableCell>
                      <TableCell>
                        <Badge variant={m.direction === "inbound" ? "default" : "secondary"}>
                          {m.direction === "inbound" ? "recebida" : "enviada"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground max-w-[300px] truncate">{m.content}</TableCell>
                      <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">{m.time}</TableCell>
                    </TableRow>
                  )) : (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-6">
                        Nenhuma mensagem encontrada
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
