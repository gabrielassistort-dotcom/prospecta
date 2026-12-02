import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ListFoldersManager from "@/components/contacts/ListFoldersManager";
import type { ListInFolder } from "@/lib/listFolders";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lists: ListInFolder[];
  /** Envio para a Nina ligado: cada pasta ganha a chave de aquecimento e o modelo. */
  ninaOn?: boolean;
}

// Atalho em Contatos para a mesma gestão da página Pastas (menu lateral).
export default function ListFoldersDialog({ open, onOpenChange, lists, ninaOn = false }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Pastas de listas</DialogTitle>
          <DialogDescription>
            Agrupe as listas do jeito que fizer sentido para você: por segmento, região, campanha ou cliente. Crie quantas pastas quiser. Cada lista fica em uma pasta.
            {ninaOn && " Pasta com Aquecer com a Nina ligado manda o primeiro contato para os contatos novos de todas as listas dela."}
          </DialogDescription>
        </DialogHeader>
        <ListFoldersManager lists={lists} ninaOn={ninaOn} active={open} />
      </DialogContent>
    </Dialog>
  );
}
