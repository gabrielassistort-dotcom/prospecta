import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { toastErro } from "@/lib/erros";

export interface ListFolder { id: string; name: string; created_at: string; updated_at: string; nina_auto?: boolean; nina_template_id?: string | null }

const KEY = ["contact-list-folders"] as const;

// Pastas de listas (tabela contact_list_folders). Mover lista grava contact_lists.folder_id;
// apagar a pasta devolve as listas para "Sem pasta" (on delete set null), sem apagar nada.
export function useListFolders() {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: KEY });
    queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
    queryClient.invalidateQueries({ queryKey: ["contact-list-options"] });
  };

  const foldersQuery = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("contact_list_folders").select("*").order("name");
      if (error) throw error;
      return (data ?? []) as ListFolder[];
    },
  });

  const addFolder = useMutation({
    mutationFn: async (name: string) => {
      const { data, error } = await supabase.from("contact_list_folders").insert({ name: name.trim() }).select().single();
      if (error) throw error;
      return data as ListFolder;
    },
    onSuccess: () => { refresh(); toast.success("Pasta criada"); },
    onError: (err: Error) => toastErro("criar a pasta", err),
  });

  const renameFolder = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      const { error } = await supabase.from("contact_list_folders")
        .update({ name: name.trim(), updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("Pasta renomeada"); },
    onError: (err: Error) => toastErro("renomear a pasta", err),
  });

  const deleteFolder = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("contact_list_folders").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("Pasta excluída. As listas dela continuam em Sem pasta."); },
    onError: (err: Error) => toastErro("excluir a pasta", err),
  });

  const moveList = useMutation({
    mutationFn: async ({ listId, folderId }: { listId: string; folderId: string | null }) => {
      const { error } = await supabase.from("contact_lists").update({ folder_id: folderId }).eq("id", listId);
      if (error) throw error;
    },
    onSuccess: () => refresh(),
    onError: (err: Error) => toastErro("mover a lista", err),
  });

  return {
    folders: foldersQuery.data ?? [],
    foldersLoading: foldersQuery.isLoading,
    foldersError: foldersQuery.error,
    addFolder, renameFolder, deleteFolder, moveList,
  };
}
