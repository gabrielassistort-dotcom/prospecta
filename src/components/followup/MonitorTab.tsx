import { Send, SkipForward, XCircle, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import MetricCard from "@/components/layout/MetricCard";
import { useFollowupEnrollments, useFollowupLogs } from "@/hooks/useFollowup";
import { useMemo } from "react";

const decisionConfig: Record<string, { label: string; icon: React.ReactNode; className: string }> = {
  sent: { label: "enviado", icon: <Send className="w-3 h-3" />, className: "pill pill--success" },
  skipped: { label: "pulado", icon: <SkipForward className="w-3 h-3" />, className: "pill pill--soft" },
  cancelled: { label: "cancelado", icon: <XCircle className="w-3 h-3" />, className: "pill pill--danger" },
  alerted: { label: "alertado", icon: <AlertTriangle className="w-3 h-3" />, className: "pill border-[var(--via-navy-30)]" },
  failed: { label: "falhou", icon: <XCircle className="w-3 h-3" />, className: "pill pill--danger" },
};

export default function MonitorTab() {
  const { data: enrollments = [] } = useFollowupEnrollments();
  const { data: logs = [] } = useFollowupLogs();

  const stats = useMemo(() => {
    const active = enrollments.filter(e => e.status === "active").length;
    const paused = enrollments.filter(e => e.status === "paused").length;
    const completed = enrollments.filter(e => e.status === "completed").length;

    const today = new Date().toISOString().split("T")[0];
    const todayLogs = logs.filter(l => l.sent_at?.startsWith(today));
    const sentToday = todayLogs.filter(l => l.action === "sent").length;
    const skippedToday = todayLogs.filter(l => l.action === "skipped").length;

    const actionCounts = { sent: 0, skipped: 0, cancelled: 0, alerted: 0, failed: 0 };
    todayLogs.forEach(l => {
      if (l.action in actionCounts) actionCounts[l.action as keyof typeof actionCounts]++;
    });

    return { active, paused, completed, sentToday, skippedToday, todayLogs: todayLogs.length, actionCounts };
  }, [enrollments, logs]);

  const recentLogs = logs.slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <MetricCard label="Follow-ups hoje" value={stats.todayLogs} hint={`${stats.sentToday} enviados, ${stats.skippedToday} pulados`} />
        <MetricCard label="Inscrições ativas" value={stats.active} hint={`${stats.paused} pausadas`} />
        <MetricCard label="Leads pausados" value={stats.paused} hint="aguardando atenção" />
        <MetricCard label="Completados" value={stats.completed} hint="sequências finalizadas" />
      </div>

      {/* Decision pipeline */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {Object.entries(stats.actionCounts).map(([action, count]) => {
          const total = stats.todayLogs || 1;
          const dc = decisionConfig[action];
          return (
            <Card key={action} className="glass-card">
              <CardContent className="pt-4 pb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-foreground">{dc?.label || action}</span>
                  <span className="stat-value !text-lg font-medium tabular-nums text-foreground">{count}</span>
                </div>
                <Progress value={(count / total) * 100} className="h-1.5" />
                <p className="text-xs text-[var(--via-ink-3)] mt-1"><span className="font-mono tabular-nums">{total > 0 ? Math.round((count / total) * 100) : 0}%</span> das decisões</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Recent logs */}
      <Card className="glass-card">
        <CardHeader>
          <p className="eyebrow">Motor de follow-up</p>
          <CardTitle className="text-base font-medium tracking-[-0.01em]">Decisões recentes</CardTitle>
          <CardDescription>Últimos envios e decisões do motor de follow-up</CardDescription>
        </CardHeader>
        <CardContent>
          {recentLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">Nenhum log registrado ainda. As decisões aparecerão aqui quando o motor estiver ativo.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Enrollment</TableHead>
                  <TableHead>Etapa</TableHead>
                  <TableHead>Decisão</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead>Hora</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentLogs.map((log) => {
                  const dc = decisionConfig[log.action] || decisionConfig.sent;
                  return (
                    <TableRow key={log.id} className="row-wash">
                      <TableCell className="font-mono text-xs text-muted-foreground">{log.enrollment_id.slice(0, 8)}...</TableCell>
                      <TableCell><span className="pill pill--soft">etapa <span className="font-mono tabular-nums">{log.step_position + 1}</span></span></TableCell>
                      <TableCell>
                        <span className={dc.className}>{dc.icon}{dc.label}</span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">{log.reason || "-"}</TableCell>
                      <TableCell className="font-mono tabular-nums text-muted-foreground text-xs">{new Date(log.sent_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
