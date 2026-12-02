import { useState } from "react";
import { FolderInput, Loader2, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { NO_FOLDER_LABEL } from "@/lib/listFolders";
import { useContactActions } from "@/hooks/useContactActions";
import { useContactListOptions } from "@/hooks/useContactsByList";
import { useListFolders } from "@/hooks/useListFolders";

const NEW = "new";
const NONE = "none";

const countLabel = (n: number) => (n === 1 ? "1 contato" : `${n} contatos`);

interface BulkProps {
  /** Contatos selecionados. */
  ids: string[];
  /** Chamado depois que a ação termina com sucesso (para limpar a seleção). */
  onDone: () => void;
  disabled?: boolean;
}

/** Move os contatos selecionados para uma lista que já existe ou para uma lista nova (com pasta). */
export function MoveContactsButton({ ids, onDone, disabled, currentListId }: BulkProps & { currentListId?: string }) {
  const queryClient = useQueryClient();
  const { moveToList } = useContactActions();
  const { data: allLists = [] } = useContactListOptions();
  const { folders } = useListFolders();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState(NONE);
  const [creating, setCreating] = useState(false);

  const lists = allLists.filter((l) => l.id !== currentListId);
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name;
  const busy = creating || moveToList.isPending;

  const openDialog = () => { setTarget(""); setName(""); setFolderId(NONE); setOpen(true); };

  const confirm = async () => {
    let listId = target;
    let listName = lists.find((l) => l.id === target)?.name;
    if (target === NEW) {
      const clean = name.trim();
      if (!clean) { toast.error("Dê um nome para a lista nova."); return; }
      setCreating(true);
      try {
        const { data, error } = await supabase.from("contact_lists")
          .insert({ name: clean, source: "manual", folder_id: folderId === NONE ? null : folderId }).select().single();
        if (error) throw error;
        listId = data.id;
        listName = clean;
        queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
      } catch (err) {
        toastErro("criar a lista", err);
        return;
      } finally {
        setCreating(false);
      }
    }
    if (!listId) { toast.error("Escolha a lista de destino."); return; }
    try {
      await moveToList.mutateAsync({ ids, listId, listName });
      setOpen(false);
      onDone();
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" className="gap-1.5" onClick={openDialog} disabled={disabled || ids.length === 0}>
        <FolderInput className="h-3.5 w-3.5" /> Mover para lista
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Mover {countLabel(ids.length)}</DialogTitle>
            <DialogDescription>
              Cada contato fica em uma lista só: ao mover, ele sai da lista atual. A pasta é a da lista de destino.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="move-target">Lista de destino</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger id="move-target"><SelectValue placeholder="Escolha a lista" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NEW}>
                    <span className="flex items-center gap-1.5"><Plus className="h-3 w-3" /> Criar nova lista</span>
                  </SelectItem>
                  {lists.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}{folderName(l.folder_id) ? ` · pasta ${folderName(l.folder_id)}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {target === NEW && (
              <div className="space-y-1.5">
                <Label htmlFor="move-new-name">Nome da nova lista</Label>
                <Input id="move-new-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex: Hotéis Serra Gaúcha" />
              </div>
            )}
            {target === NEW && folders.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="move-new-folder">Pasta da nova lista</Label>
                <Select value={folderId} onValueChange={setFolderId}>
                  <SelectTrigger id="move-new-folder"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{NO_FOLDER_LABEL}</SelectItem>
                    {folders.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancelar</Button>
              <Button onClick={() => void confirm()} disabled={busy || !target}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Mover
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Exclui de vez os contatos selecionados, depois de confirmar a quantidade. */
export function DeleteContactsButton({ ids, onDone, disabled }: BulkProps) {
  const { removeMany } = useContactActions();
  const [open, setOpen] = useState(false);

  const confirm = async () => {
    try {
      await removeMany.mutateAsync(ids);
      setOpen(false);
      onDone();
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };

  return (
    <>
      <Button
        variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive"
        onClick={() => setOpen(true)} disabled={disabled || ids.length === 0}
      >
        <Trash2 className="h-3.5 w-3.5" /> Excluir
      </Button>
      <AlertDialog open={open} onOpenChange={(o) => !removeMany.isPending && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {countLabel(ids.length)}?</AlertDialogTitle>
            <AlertDialogDescription>
              {ids.length === 1 ? "O contato sai" : "Os contatos saem"} da base e de todas as listas, junto com o histórico
              de conversa e as cadências em andamento. Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeMany.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); void confirm(); }} disabled={removeMany.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removeMany.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Excluir {countLabel(ids.length)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
