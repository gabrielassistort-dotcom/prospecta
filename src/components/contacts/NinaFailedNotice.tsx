import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { toastErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import { ninaFailed, ninaFailedSummary, ninaPlural, ninaSummary, type NinaDeliveryResult, type NinaMark } from "@/lib/nina";

// Aviso da lista: contatos que foram para a Nina e não receberam o primeiro contato, com o motivo que ela devolveu
// e o botão para tentar de novo. Sem ele o erro ficava só no log e a lista parecia enviada.
export default function NinaFailedNotice({ listId }: { listId: string }) {
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);

  const { data } = useQuery({
    queryKey: ["contacts", "nina-failed", listId],
    queryFn: async () => {
      const { data, error } = await supabase.from("contacts")
        .select("id, custom_fields")
        .eq("list_id", listId)
        .not("custom_fields->nina->>error", "is", null)
        .limit(1000);
      if (error) throw error;
      return ((data || []) as { id: string; custom_fields: { nina?: NinaMark } | null }[])
        .map((c) => ({ id: c.id, mark: c.custom_fields?.nina ?? null }))
        .filter((c) => ninaFailed(c.mark));
    },
  });

  const failed = data ?? [];
  const summary = ninaFailedSummary(failed.map((c) => c.mark));
  if (!summary) return null;

  const retry = async () => {
    setRunning(true);
    try {
      const { data: res, error } = await supabase.functions.invoke("deliver-nina", {
        body: { list_id: listId, contact_ids: failed.map((c) => c.id), whatsapp_only: false },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      const r = res as NinaDeliveryResult;
      if (!r?.ok) throw new Error(r?.message || "A Nina não respondeu.");
      const problem = r.outcomes?.find((o) => o.result === "erro" || o.result === "sem_primeiro_contato")?.detail;
      if ((r.errors ?? 0) > 0 || (r.waiting ?? 0) > 0) toast.warning(`${ninaSummary(r)}${problem ? ` ${problem}` : ""}`);
      else toast.success(ninaSummary(r));
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
    } catch (e) {
      toastErro("reenviar para a Nina", e);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
      <p className="min-w-0 flex-1 text-[13.5px] text-foreground">
        {ninaPlural(summary.count, "contato não recebeu", "contatos não receberam")} o primeiro contato da Nina.
        <span className="block text-[13px] text-muted-foreground">Motivo: {summary.reason}</span>
      </p>
      <Button variant="outline" className="gap-2" onClick={() => void retry()} disabled={running}>
        {running && <Loader2 className="h-4 w-4 animate-spin" />}
        Tentar de novo
      </Button>
    </div>
  );
}
