import { useState, type ReactNode } from "react";
import { Check, Folder, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useListFolders } from "@/hooks/useListFolders";
import { useNinaWarmup } from "@/hooks/useNinaWarmup";
import NinaWarmupControl from "@/components/contacts/NinaWarmupControl";
import { NO_FOLDER_LABEL, folderNameError, type ListInFolder } from "@/lib/listFolders";

interface Props {
  lists: ListInFolder[];
  /** Envio para a Nina ligado: cada pasta ganha a chave de aquecimento e o modelo. */
  ninaOn?: boolean;
  /** Só carrega os modelos da Nina quando a tela está visível. */
  active?: boolean;
  /** Bloco extra entre "Nova pasta" e a lista de pastas (na página: sugestões por setor). */
  extra?: (api: { create: (name: string) => Promise<void>; folderNames: string[]; creating: boolean }) => ReactNode;
}

const NONE = "none";

// Pastas de listas: criar, renomear, excluir e dizer em qual pasta cada lista fica.
// Usado na página Pastas (menu lateral) e no diálogo aberto por Contatos.
// Excluir a pasta pede confirmação na própria linha e não apaga lista nem contato.
export default function ListFoldersManager({ lists, ninaOn = false, active = true, extra }: Props) {
  const { folders, foldersLoading, addFolder, renameFolder, deleteFolder, moveList } = useListFolders();
  const { templates, setFolderWarmup } = useNinaWarmup(ninaOn && active);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const create = async () => {
    const problem = folderNameError(newName, folders);
    if (problem) { toast.error(problem); return; }
    try { await addFolder.mutateAsync(newName); setNewName(""); } catch { /* aviso sai no hook */ }
  };

  const saveRename = async () => {
    if (!editing) return;
    const problem = folderNameError(editing.name, folders, editing.id);
    if (problem) { toast.error(problem); return; }
    try { await renameFolder.mutateAsync(editing); setEditing(null); } catch { /* aviso sai no hook */ }
  };

  const remove = async (id: string) => {
    try { await deleteFolder.mutateAsync(id); } catch { /* aviso sai no hook */ }
    setConfirmDelete(null);
  };


  const createNamed = async (name: string) => {
    const problem = folderNameError(name, folders);
    if (problem) { toast.error(problem); return; }
    try { await addFolder.mutateAsync(name); } catch { /* aviso sai no hook */ }
  };

  return (
        <div className="space-y-5">
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="new-folder-name">Nova pasta</Label>
              <Input id="new-folder-name" placeholder="Nome da pasta" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <Button type="submit" variant="outline" className="gap-1.5" disabled={addFolder.isPending}>
              {addFolder.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Criar pasta
            </Button>
          </form>

          {extra?.({ create: createNamed, folderNames: folders.map((f) => f.name), creating: addFolder.isPending })}

          <section className="space-y-2" aria-labelledby="folders-title">
            <h3 id="folders-title" className="text-sm font-medium text-foreground">Pastas</h3>
            {foldersLoading ? (
              <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
            ) : folders.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma pasta ainda. Crie a primeira acima e depois escolha a pasta de cada lista.</p>
            ) : (
              <ul className="divide-y divide-[var(--via-navy-06)] rounded-xl border border-[var(--via-navy-08)]">
                {folders.map((f) => {
                  const count = lists.filter((l) => l.folder_id === f.id).length;
                  const isEditing = editing?.id === f.id;
                  return (
                    <li key={f.id} className="space-y-2 px-3 py-2 text-sm">
                     <div className="flex items-center gap-2">
                      <Folder className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      {isEditing ? (
                        <form className="flex flex-1 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void saveRename(); }}>
                          <Input autoFocus aria-label={`Novo nome da pasta ${f.name}`} className="h-8" maxLength={60} value={editing.name}
                            onChange={(e) => setEditing({ id: f.id, name: e.target.value })} />
                          <Button type="submit" size="icon" variant="ghost" className="h-8 w-8" aria-label="Salvar nome" disabled={renameFolder.isPending}><Check className="h-4 w-4" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Cancelar" onClick={() => setEditing(null)}><X className="h-4 w-4" /></Button>
                        </form>
                      ) : confirmDelete === f.id ? (
                        <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                          <span className="text-foreground">Excluir “{f.name}”? {count > 0 ? `${count === 1 ? "A lista dela volta" : `As ${count} listas dela voltam`} para ${NO_FOLDER_LABEL}.` : "Ela está vazia."}</span>
                          <span className="flex gap-1.5">
                            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Cancelar</Button>
                            <Button size="sm" variant="destructive" disabled={deleteFolder.isPending} onClick={() => void remove(f.id)}>Excluir pasta</Button>
                          </span>
                        </div>
                      ) : (
                        <>
                          <span className="flex-1 truncate font-medium text-foreground">{f.name}</span>
                          <span className="font-mono text-[13px] tabular-nums text-muted-foreground">{count} {count === 1 ? "lista" : "listas"}</span>
                          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Renomear pasta ${f.name}`} onClick={() => setEditing({ id: f.id, name: f.name })}><Pencil className="h-3.5 w-3.5" /></Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Excluir pasta ${f.name}`} onClick={() => setConfirmDelete(f.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                        </>
                      )}
                     </div>
                      {ninaOn && !isEditing && confirmDelete !== f.id && (
                        <div className="pl-6">
                          <NinaWarmupControl
                            compact idPrefix={`folder-${f.id}`} scope="pasta" auto={f.nina_auto === true} templateId={f.nina_template_id ?? null}
                            templates={templates} disabled={setFolderWarmup.isPending}
                            onChange={(choice) => setFolderWarmup.mutate({ folderId: f.id, ...choice })}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {folders.length > 0 && (
            <section className="space-y-2" aria-labelledby="lists-folder-title">
              <h3 id="lists-folder-title" className="text-sm font-medium text-foreground">Pasta de cada lista</h3>
              {lists.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma lista ainda. As listas criadas nas buscas aparecem aqui.</p>
              ) : (
                <ul className="max-h-[260px] divide-y divide-[var(--via-navy-06)] overflow-y-auto rounded-xl border border-[var(--via-navy-08)]">
                  {lists.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-foreground">{l.name}</span>
                      <Select
                        value={l.folder_id && folders.some((f) => f.id === l.folder_id) ? l.folder_id : NONE}
                        onValueChange={(v) => moveList.mutate({ listId: l.id, folderId: v === NONE ? null : v })}
                      >
                        <SelectTrigger className="h-8 w-[190px] shrink-0" aria-label={`Pasta da lista ${l.name}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>{NO_FOLDER_LABEL}</SelectItem>
                          {folders.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
  );
}
