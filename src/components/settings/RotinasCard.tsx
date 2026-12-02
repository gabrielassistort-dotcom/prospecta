import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toastErro } from "@/lib/erros";
import { ativarRotinas, motivoRotinas, statusRotinas } from "@/lib/rotinas";

// Rotinas automáticas do workspace (R3). Só admin vê: liga o que falta e mostra quantas estão agendadas.
export default function RotinasCard() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["rotinas-status"], queryFn: statusRotinas });
  const ligar = useMutation({
    mutationFn: ativarRotinas,
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["rotinas-status"] });
      if (r.ok) toast.success("Rotinas automáticas ligadas.");
      else toast.warning("As rotinas automáticas não ligaram.", { description: motivoRotinas(r) });
    },
    onError: (err) => toastErro("ligar as rotinas automáticas", err),
  });

  const s = status.data;
  const todas = !!s && s.agendadas >= s.total;
  const texto = status.isLoading
    ? "Conferindo…"
    : !s
      ? "Não deu para conferir agora."
      : todas
        ? `As ${s.total} rotinas estão ligadas.`
        : `${s.agendadas} de ${s.total} rotinas ligadas. Sem elas, follow-up, retomada de campanha e alertas de resposta não andam sozinhos.`;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><Clock className="w-4 h-4" /> Rotinas automáticas</CardTitle>
        <CardDescription>Follow-up, retomada de campanha, alertas de resposta e busca recorrente rodam sozinhos a cada poucos minutos.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{texto}</p>
        {!todas && !status.isLoading && (
          <Button onClick={() => ligar.mutate()} disabled={ligar.isPending}>
            {ligar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Ligar rotinas
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
