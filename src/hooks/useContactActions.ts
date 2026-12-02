import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { AUDIENCE_OPTIONS, chunk, legalBasisLabel, statusLabel, sumEnrichResults, type ContactAudience, type EnrichTotals, type LegalBasis } from "@/lib/contactFields";

// Mesmo teto do contact-enrich: 10 por chamada cabe no tempo da função.
export const ENRICH_BATCH_SIZE = 10;

export interface EnrichProgress {
  done: number;
  total: number;
}

// Lote de ids por chamada: 200 uuids cabem na URL do filtro.
const ID_BATCH = 200;

/** Ações sobre contatos: status, dono, lista, base legal, opt-out, enriquecer (em lotes de 10) e excluir. */
export function useContactActions() {
  const queryClient = useQueryClient();
  const [enrichProgress, setEnrichProgress] = useState<EnrichProgress | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["contacts"] });
    queryClient.invalidateQueries({ queryKey: ["contact"] });
    queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
    queryClient.invalidateQueries({ queryKey: ["lead-status-board"] });
    queryClient.invalidateQueries({ queryKey: ["awaiting-reply"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-prospecting"] });
  };

  const updateStatus = useMutation({
    mutationFn: async ({ ids, status }: { ids: string[]; status: string }): Promise<number> => {
      if (ids.length === 0) return 0;
      const { error } = await supabase
        .from("contacts")
        .update({ status, updated_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (count, { status }) => {
      refresh();
      toast.success(count === 1 ? `Status alterado para ${statusLabel(status)}` : `${count} contatos agora estão como ${statusLabel(status)}`);
    },
    onError: (err) => toastErro("mudar o status", err),
  });

  const assignOwner = useMutation({
    mutationFn: async ({ ids, ownerId }: { ids: string[]; ownerId: string | null; ownerLabel?: string }): Promise<number> => {
      if (ids.length === 0) return 0;
      for (const batch of chunk(ids, 200)) {
        const { error } = await supabase
          .from("contacts")
          .update({ owner_id: ownerId, updated_at: new Date().toISOString() })
          .in("id", batch);
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count, { ownerId, ownerLabel }) => {
      refresh();
      const who = ownerId ? ownerLabel || "o usuário escolhido" : "ninguém";
      toast.success(count === 1 ? `Lead atribuído a ${who}` : `${count} leads atribuídos a ${who}`);
    },
    onError: (err) => toastErro("atribuir o responsável", err),
  });

  /** Move os contatos para outra lista (cada contato fica em uma lista só). */
  const moveToList = useMutation({
    mutationFn: async ({ ids, listId }: { ids: string[]; listId: string; listName?: string }): Promise<number> => {
      for (const batch of chunk(ids, ID_BATCH)) {
        const { error } = await supabase
          .from("contacts")
          .update({ list_id: listId, updated_at: new Date().toISOString() })
          .in("id", batch);
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count, { listName }) => {
      refresh();
      const where = listName ? `a lista ${listName}` : "a lista escolhida";
      toast.success(count === 1 ? `Contato movido para ${where}` : `${count} contatos movidos para ${where}`);
    },
    // Parte dos lotes pode ter ido: recarrega para a tela mostrar o que mudou.
    onError: (err) => { refresh(); toastErro("mover os contatos", err); },
  });

  /** Exclui vários contatos de uma vez. É definitivo. */
  const removeMany = useMutation({
    mutationFn: async (ids: string[]): Promise<number> => {
      for (const batch of chunk(ids, ID_BATCH)) {
        const { error } = await supabase.from("contacts").delete().in("id", batch);
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count) => {
      refresh();
      toast.success(count === 1 ? "Contato excluído" : `${count} contatos excluídos`);
    },
    onError: (err) => { refresh(); toastErro("excluir os contatos", err); },
  });

  const setLegalBasis = useMutation({
    mutationFn: async ({ id, legalBasis }: { id: string; legalBasis: LegalBasis }) => {
      const { error } = await supabase
        .from("contacts")
        .update({ legal_basis: legalBasis, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, { legalBasis }) => {
      refresh();
      toast.success(`Base legal: ${legalBasisLabel(legalBasis)}`);
    },
    onError: (err) => toastErro("salvar a base legal", err),
  });

  const setAudience = useMutation({
    mutationFn: async ({ id, audience }: { id: string; audience: ContactAudience }) => {
      const { error } = await supabase
        .from("contacts")
        .update({ audience, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, { audience }) => {
      refresh();
      toast.success(`Público: ${AUDIENCE_OPTIONS.find((o) => o.value === audience)?.label ?? audience}`);
    },
    onError: (err) => toastErro("salvar o público", err),
  });

  /** Opt-out pelo caminho único do banco: supressão + status + cancela cadências, fluxos e tarefas. */
  const suppress = useMutation({
    mutationFn: async ({ id, note }: { id: string; note?: string }) => {
      const { data, error } = await supabase.rpc("suppress_contact", {
        p_contact_id: id, p_reason: "optout", p_source: "manual", p_note: note || undefined,
      });
      if (error) throw error;
      const result = (data ?? {}) as { ok?: boolean; error?: string; enrollments_cancelled?: number; flows_cancelled?: number };
      if (result.ok === false) throw new Error(result.error || "o banco recusou o opt-out");
      return result;
    },
    onSuccess: (r) => {
      refresh();
      queryClient.invalidateQueries({ queryKey: ["suppression-list"] });
      const stopped = (r.enrollments_cancelled ?? 0) + (r.flows_cancelled ?? 0);
      toast.success(stopped > 0
        ? `Opt-out registrado. ${stopped} cadência(s) ou fluxo(s) foram encerrados.`
        : "Opt-out registrado. Nenhum envio vai mais chegar a este contato.");
    },
    onError: (err) => toastErro("marcar opt-out", err),
  });

  const enrich = useMutation({
    mutationFn: async (ids: string[]): Promise<EnrichTotals & { failedBatches: number }> => {
      const batches = chunk(ids, ENRICH_BATCH_SIZE);
      let totals: EnrichTotals = { processed: 0, phones: 0, emails: 0 };
      let failedBatches = 0;
      let lastError = "";
      setEnrichProgress({ done: 0, total: ids.length });

      for (const [index, batch] of batches.entries()) {
        const body = batch.length === 1 ? { contactId: batch[0] } : { contactIds: batch };
        const { data, error } = await supabase.functions.invoke("contact-enrich", { body });
        if (error) {
          failedBatches += 1;
          lastError = error.message;
        } else {
          const t = sumEnrichResults(data);
          totals = { processed: totals.processed + t.processed, phones: totals.phones + t.phones, emails: totals.emails + t.emails };
        }
        setEnrichProgress({ done: Math.min((index + 1) * ENRICH_BATCH_SIZE, ids.length), total: ids.length });
      }

      if (failedBatches === batches.length) throw new Error(lastError || "o serviço de enriquecimento não respondeu");
      return { ...totals, failedBatches };
    },
    onSuccess: (r) => {
      refresh();
      const found = `${r.phones} telefone${r.phones === 1 ? "" : "s"} e ${r.emails} e-mail${r.emails === 1 ? "" : "s"} encontrados`;
      if (r.failedBatches > 0) toast.warning(`Enriquecimento parcial: ${found}. ${r.failedBatches} lote(s) falharam, tente de novo.`);
      else toast.success(`Enriquecimento concluído: ${found}.`);
    },
    onError: (err) => toastErro("enriquecer os contatos", err),
    onSettled: () => setEnrichProgress(null),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("contacts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      refresh();
      toast.success("Contato excluído");
    },
    onError: (err) => toastErro("excluir o contato", err),
  });

  return { updateStatus, assignOwner, moveToList, removeMany, setLegalBasis, setAudience, suppress, enrich, enrichProgress, remove };
}
