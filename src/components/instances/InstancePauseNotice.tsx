import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspacePrefs } from "@/hooks/useWorkspacePrefs";
import { skipReasonLabel } from "@/components/mensagens/sendCompliance";
import { pausedUntilLabel } from "./sendStatus";

interface Props {
  instanceId: string;
  pausedUntil: string | null | undefined;
  pausedReason: string | null | undefined;
}

// Número parado pela saúde do envio (muitos pedidos de saída no dia). Só o admin despausa.
export function InstancePauseNotice({ instanceId, pausedUntil, pausedReason }: Props) {
  const { isAdmin } = useAuth();
  const { data: prefs } = useWorkspacePrefs();
  const queryClient = useQueryClient();
  const until = pausedUntilLabel(pausedUntil, prefs?.workspace_timezone || "America/Sao_Paulo");

  const resume = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("resume_instance", { p_instance_id: instanceId });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["whatsapp-instances"] });
      toast.success("Número despausado. Os envios voltam na próxima rodada.");
    },
    onError: (e: Error) => toastErro("despausar o número", e),
  });

  if (!until) return null;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <span className="pill pill--solid" title={skipReasonLabel("numero_pausado") ?? undefined}>
        pausado até <span className="font-mono tabular-nums">{until}</span>
      </span>
      <span className="text-[11px] text-muted-foreground">{pausedReason || skipReasonLabel("numero_pausado")}</span>
      {isAdmin && (
        <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={() => resume.mutate()} disabled={resume.isPending}>
          {resume.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
          Despausar
        </Button>
      )}
    </div>
  );
}
