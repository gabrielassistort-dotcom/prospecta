import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { toastErro } from "@/lib/erros";

export interface NinaTemplate { id: string; name: string; origin_text: string; reference_text: string }
export interface WarmupChoice { nina_auto?: boolean; nina_template_id?: string | null }
export interface WarmNowResult {
  ok: boolean; ran?: boolean; reason?: string; message?: string;
  sent?: number; waiting?: number; duplicated?: number; errors?: number; skipped?: number; cap?: number; remaining?: number;
  /** Contatos prontos que esperam a busca deles terminar de enriquecer. */
  held?: number;
}

const KEY = ["nina-warmup-templates"] as const;

/** Frase do resultado do "Aquecer agora" e do aquecimento automático. */
export function warmSummary(r: WarmNowResult): string {
  const sent = r.sent ?? 0;
  if (!sent && r.reason) return r.reason;
  const parts = [`${sent} ${sent === 1 ? "contato recebeu" : "contatos receberam"} o primeiro contato da Nina`];
  if (r.waiting) parts.push(`${r.waiting} sem primeiro contato`);
  if (r.duplicated) parts.push(`${r.duplicated} já na Nina`);
  if (r.errors) parts.push(`${r.errors} com erro`);
  if (r.skipped) parts.push(`${r.skipped} ${r.skipped === 1 ? "pulado" : "pulados"}`);
  const cap = typeof r.remaining === "number" && typeof r.cap === "number" ? ` Restam ${r.remaining} de ${r.cap} nas próximas 24 horas.` : "";
  const why = (r.errors || r.waiting) && r.reason ? ` Motivo: ${r.reason}` : "";
  const held = r.held ? ` ${r.held === 1 ? "1 contato espera" : `${r.held} contatos esperam`} a busca terminar de enriquecer.` : "";
  return `${parts.join(", ")}.${cap}${why}${held}`;
}

// Modelos de aquecimento (nina_warmup_templates) e a escolha por lista e por pasta.
// O texto que o lead lê é criado e aprovado na Nina; aqui fica o texto de origem (2ª variável) de cada segmento.
export function useNinaWarmup(enabled = true) {
  const queryClient = useQueryClient();
  const refreshLists = () => {
    queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
    queryClient.invalidateQueries({ queryKey: ["contact-list"] });
    queryClient.invalidateQueries({ queryKey: ["contact-list-folders"] });
  };

  const templatesQuery = useQuery({
    queryKey: KEY,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("nina_warmup_templates").select("id, name, origin_text, reference_text").order("name");
      if (error) throw error;
      return (data ?? []) as NinaTemplate[];
    },
  });

  const saveTemplate = useMutation({
    mutationFn: async (t: { id?: string; name: string; origin_text: string; reference_text: string }) => {
      const row = { name: t.name.trim(), origin_text: t.origin_text.trim(), reference_text: t.reference_text.trim(), updated_at: new Date().toISOString() };
      const { error } = t.id
        ? await supabase.from("nina_warmup_templates").update(row).eq("id", t.id)
        : await supabase.from("nina_warmup_templates").insert(row);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: KEY }); toast.success("Modelo salvo"); },
    onError: (err: Error) => toastErro("salvar o modelo", err, "Confira se já não existe um modelo com esse nome."),
  });

  const deleteTemplate = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("nina_warmup_templates").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: KEY }); refreshLists(); toast.success("Modelo excluído. As listas que usavam voltam ao texto padrão."); },
    onError: (err: Error) => toastErro("excluir o modelo", err),
  });

  const setListWarmup = useMutation({
    mutationFn: async ({ listId, ...choice }: WarmupChoice & { listId: string }) => {
      const { error } = await supabase.from("contact_lists").update(choice).eq("id", listId);
      if (error) throw error;
    },
    onSuccess: refreshLists,
    onError: (err: Error) => toastErro("salvar o aquecimento da lista", err),
  });

  const setFolderWarmup = useMutation({
    mutationFn: async ({ folderId, ...choice }: WarmupChoice & { folderId: string }) => {
      const { error } = await supabase.from("contact_list_folders").update(choice).eq("id", folderId);
      if (error) throw error;
    },
    onSuccess: refreshLists,
    onError: (err: Error) => toastErro("salvar o aquecimento da pasta", err),
  });

  const warmNow = useMutation({
    mutationFn: async (listId?: string): Promise<WarmNowResult> => {
      const { data, error } = await supabase.functions.invoke("deliver-nina", { body: { action: "auto", ...(listId ? { list_id: listId } : {}) } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      const res = data as WarmNowResult;
      if (!res?.ok) throw new Error(res?.message || "A Nina não respondeu.");
      return res;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      const msg = warmSummary(res);
      if ((res.sent ?? 0) > 0 && !(res.errors ?? 0)) toast.success(msg); else toast.info(msg);
    },
    onError: (err: Error) => toastErro("aquecer com a Nina", err),
  });

  return {
    templates: templatesQuery.data ?? [],
    templatesLoading: templatesQuery.isLoading,
    saveTemplate, deleteTemplate, setListWarmup, setFolderWarmup, warmNow,
  };
}
