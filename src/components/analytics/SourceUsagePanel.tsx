import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { sourceLabel } from "@/lib/providers";
import SourceName from "@/components/brand/SourceName";

interface Report { source?: string; found?: number; error?: string | null }
interface Row { source: string; status: string; contacts_found: number | null; source_reports: Report[] | null; error_message: string | null }
interface Usage { source: string; searches: number; found: number; errors: number; lastError: string | null }

const nf = new Intl.NumberFormat("pt-BR");

export function summarizeUsage(rows: Row[]): Usage[] {
  const map = new Map<string, Usage>();
  for (const r of rows) {
    const reports = Array.isArray(r.source_reports) && r.source_reports.length ? r.source_reports : [{ source: r.source, found: r.contacts_found ?? 0, error: r.status === "failed" ? r.error_message : null }];
    for (const rep of reports) {
      const key = rep.source || r.source || "manual";
      const u = map.get(key) ?? { source: key, searches: 0, found: 0, errors: 0, lastError: null };
      u.searches++;
      u.found += Number(rep.found) || 0;
      if (rep.error) { u.errors++; u.lastError = String(rep.error).slice(0, 120); }
      map.set(key, u);
    }
  }
  return [...map.values()].sort((a, b) => b.found - a.found);
}

// Consumo do mês por fonte: quantas buscas, quantos contatos vieram e quantas falharam (cota, chave, plano).
export default function SourceUsagePanel() {
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const { data, isLoading } = useQuery({
    queryKey: ["source-usage", monthStart],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lead_searches")
        .select("source, status, contacts_found, source_reports, error_message")
        .gte("created_at", monthStart)
        .limit(1000);
      if (error) throw error;
      return summarizeUsage((data || []) as unknown as Row[]);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Consumo do mês por fonte</CardTitle>
        <CardDescription>Buscas, contatos trazidos e falhas (cota, chave ou plano). O valor em dólar está no custo por provedor.</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : !data?.length ? (
          <p className="text-sm text-muted-foreground">Nenhuma busca neste mês.</p>
        ) : (
          <Table aria-label="Consumo por fonte">
            <TableHeader>
              <TableRow>
                <TableHead>Fonte</TableHead>
                <TableHead className="text-right">Buscas</TableHead>
                <TableHead className="text-right">Contatos</TableHead>
                <TableHead className="text-right">Falhas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((u) => (
                <TableRow key={u.source}>
                  <TableCell>
                    <span className="text-foreground"><SourceName source={u.source} /></span>
                    {u.lastError && <p className="text-xs text-muted-foreground">{u.lastError}</p>}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{nf.format(u.searches)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{nf.format(u.found)}</TableCell>
                  <TableCell className={`text-right font-mono tabular-nums ${u.errors ? "text-destructive" : ""}`}>{nf.format(u.errors)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
