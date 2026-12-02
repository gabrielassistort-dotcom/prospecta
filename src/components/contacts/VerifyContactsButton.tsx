import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useModules } from "@/hooks/useModules";

interface Props {
  contactIds: string[];
  disabled?: boolean;
}

interface Result { ok: boolean; message?: string; saved?: number; whatsapp_checked?: boolean; summary?: { email_ok: number; email_bad: number; email_skipped: number; wa_ok: number; wa_bad: number; wa_skipped: number } }

// Verifica e-mail (domínio com MX, grátis) e, com a validação de WhatsApp ligada e uma instância conectada,
// o número no WhatsApp. O resultado aparece como selo na lista e vale no filtro "só verificados".
export default function VerifyContactsButton({ contactIds, disabled }: Props) {
  const queryClient = useQueryClient();
  const modules = useModules();
  const [running, setRunning] = useState(false);
  const { data: instanceId } = useQuery({
    queryKey: ["verify-instance"],
    enabled: modules.state.validacao_whatsapp,
    queryFn: async () => {
      const { data } = await supabase.from("whatsapp_instances").select("id").eq("status", "connected").order("created_at", { ascending: true }).limit(1).maybeSingle();
      return data?.id ?? null;
    },
  });

  const run = async () => {
    setRunning(true);
    try {
      const { data, error } = await supabase.functions.invoke("contact-verify", {
        body: { contact_ids: contactIds, instance_id: modules.state.validacao_whatsapp ? instanceId ?? undefined : undefined },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      const res = data as Result;
      if (!res?.ok) throw new Error(res?.message || "Falha na verificação.");
      const s = res.summary;
      const parts = [`e-mail: ${s?.email_ok ?? 0} com domínio válido, ${s?.email_bad ?? 0} inválidos`];
      if (res.whatsapp_checked) parts.push(`WhatsApp: ${s?.wa_ok ?? 0} verificados, ${s?.wa_bad ?? 0} sem WhatsApp`);
      else if (modules.state.validacao_whatsapp) parts.push("WhatsApp não conferido: nenhuma instância conectada");
      toast.success(parts.join(" · "));
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
    } catch (e) {
      toastErro("verificar os contatos", e);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Button variant="outline" size="sm" className="gap-1.5" data-via-event="verificar_contatos" onClick={run} disabled={disabled || running || contactIds.length === 0}>
      {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="h-3.5 w-3.5" />}
      Verificar
    </Button>
  );
}
