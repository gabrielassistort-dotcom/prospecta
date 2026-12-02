import { useState, type ReactNode } from "react";
import { Ban, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useContactActions } from "@/hooks/useContactActions";

type Props = {
  contactId: string;
  contactName: string;
  /** Já está em opt-out: o botão some e fica só o aviso. */
  isOptedOut?: boolean;
  /** Gatilho próprio (ex.: botão pequeno no card do kanban). */
  trigger?: (open: () => void, isPending: boolean) => ReactNode;
};

/** "Marcar opt-out" com confirmação: grava na supressão e encerra cadência, fluxo e tarefa do contato. */
export function OptOutButton({ contactId, contactName, isOptedOut, trigger }: Props) {
  const { suppress } = useContactActions();
  const [isOpen, setIsOpen] = useState(false);

  if (isOptedOut) return <span className="pill pill--danger">em opt-out</span>;

  const confirm = async () => {
    try {
      await suppress.mutateAsync({ id: contactId });
      setIsOpen(false);
    } catch {
      // o aviso de erro sai no onError do hook; o diálogo fica aberto para tentar de novo
    }
  };

  return (
    <>
      {trigger ? trigger(() => setIsOpen(true), suppress.isPending) : (
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setIsOpen(true)} disabled={suppress.isPending}>
          <Ban className="h-4 w-4" /> Marcar opt-out
        </Button>
      )}
      <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Marcar {contactName || "este contato"} como opt-out?</AlertDialogTitle>
            <AlertDialogDescription>
              O telefone e o e-mail entram na lista de supressão e nenhum envio (1 a 1, campanha, follow-up ou fluxo)
              chega mais a ele. As cadências e os fluxos em andamento são encerrados. Só um admin pode desfazer, em
              Configurações › Supressão.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={suppress.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); confirm(); }}
              disabled={suppress.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {suppress.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Marcar opt-out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
