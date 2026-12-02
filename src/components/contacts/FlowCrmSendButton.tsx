import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

interface Props {
  listId: string;
  /** Contatos selecionados; vazio = a lista inteira. */
  selectedIds: string[];
  verifiedOnly?: boolean;
  disabled?: boolean;
}

interface Result { ok: boolean; message?: string; sent?: number; errors?: number; skipped?: number; outcomes?: { name: string; result: string; detail?: string }[] }

// "Enviar para o Flow CRM": quem está suprimido não vai; o resumo mostra enviados, erros e pulados.
export default function FlowCrmSendButton({ listId, selectedIds, verifiedOnly = false, disabled }: Props) {
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    try {
      const { data, error } = await supabase.functions.invoke("deliver-flowcrm", {
        body: { list_id: listId, contact_ids: selectedIds, verified_only: verifiedOnly },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      const res = data as Result;
      if (!res?.ok) throw new Error(res?.message || "O Flow CRM não respondeu.");
      const firstError = res.outcomes?.find((o) => o.result === "erro");
      const msg = `${res.sent ?? 0} enviados, ${res.errors ?? 0} com erro, ${res.skipped ?? 0} pulados.`;
      if ((res.errors ?? 0) > 0) toast.warning(`${msg}${firstError?.detail ? ` Primeiro erro: ${firstError.detail}` : ""}`);
      else toast.success(msg);
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
    } catch (e) {
      toastErro("enviar para o Flow CRM", e);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Button variant="outline" className="gap-2" data-via-event="enviar_flow_crm" onClick={run} disabled={disabled || running}>
      {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
      {selectedIds.length ? `Enviar ${selectedIds.length} para o Flow CRM` : "Enviar para o Flow CRM"}
    </Button>
  );
}
