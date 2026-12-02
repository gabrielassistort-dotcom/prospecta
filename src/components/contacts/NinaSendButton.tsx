import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ninaPlural as plural, ninaSummary, type NinaDeliveryResult as Result } from "@/lib/nina";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Props {
  listId: string;
  /** Contatos selecionados; vazio = a lista inteira. */
  selectedIds: string[];
  disabled?: boolean;
}

// "Enviar para a Nina": confirma antes, porque cada contato recebe uma mensagem de verdade pelo número oficial da Nina.
export default function NinaSendButton({ listId, selectedIds, disabled }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [whatsappOnly, setWhatsappOnly] = useState(true);
  const [running, setRunning] = useState(false);
  const alvo = selectedIds.length ? plural(selectedIds.length, "contato selecionado", "contatos selecionados") : "a lista inteira";

  const run = async () => {
    setRunning(true);
    try {
      const { data, error } = await supabase.functions.invoke("deliver-nina", {
        body: { list_id: listId, contact_ids: selectedIds, whatsapp_only: whatsappOnly },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      const res = data as Result;
      if (!res?.ok) throw new Error(res?.message || "A Nina não respondeu.");
      const msg = ninaSummary(res);
      const firstProblem = res.outcomes?.find((o) => o.result === "erro" || o.result === "sem_primeiro_contato");
      if ((res.errors ?? 0) > 0 || (res.waiting ?? 0) > 0) toast.warning(`${msg}${firstProblem?.detail ? ` ${firstProblem.detail}` : ""}`);
      else toast.success(msg);
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      setOpen(false);
    } catch (e) {
      toastErro("enviar para a Nina", e);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <Button variant="outline" className="gap-2" onClick={() => setOpen(true)} disabled={disabled || running}>
        {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
        {selectedIds.length ? `Enviar ${selectedIds.length} para a Nina` : "Enviar para a Nina"}
      </Button>
      <AlertDialog open={open} onOpenChange={(o) => !running && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar {alvo} para a Nina?</AlertDialogTitle>
            <AlertDialogDescription>
              Cada contato recebe agora o primeiro contato pelo WhatsApp oficial da Nina, com o modelo escolhido lá, e a Nina
              assume a conversa quando a pessoa responder. Quem está na supressão, em opt-out ou sem telefone não vai, e quem
              já foi enviado antes não recebe de novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex items-start gap-3 text-[13.5px] text-foreground">
            <Checkbox checked={whatsappOnly} onCheckedChange={(v) => setWhatsappOnly(v === true)} className="mt-0.5" />
            <span>Só contatos com WhatsApp verificado <span className="block text-[13px] text-muted-foreground">Número sem WhatsApp gasta o modelo e não chega.</span></span>
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={running}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void run(); }} disabled={running}>
              {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enviar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
