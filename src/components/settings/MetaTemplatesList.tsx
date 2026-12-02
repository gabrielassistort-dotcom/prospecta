import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { sortTemplates, templateCategory, templateLanguage, templateStatus } from "@/lib/metaTemplates";

// Modelos da conta do WhatsApp oficial (etapa 2): cópia do que a Meta tem, atualizada pelo botão Sincronizar
// (function meta-whatsapp, action sync_templates). Criar e aprovar modelo continua no painel da Meta.
const QUERY_KEY = ["meta-templates"] as const;

export default function MetaTemplatesList({ canSync }: { canSync: boolean }) {
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const { data: templates, isLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meta_templates")
        .select("id, name, language, category, status, rejected_reason, body_text, variable_count, synced_at");
      if (error) throw error;
      return sortTemplates(data ?? []);
    },
  });

  const sync = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke("meta-whatsapp", { body: { action: "sync_templates" } });
      let result = data as { ok?: boolean; message?: string } | null;
      if (error) {
        const ctx = (error as { context?: Response }).context;
        result = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        if (!result?.message) throw new Error(error.message);
      }
      if (result?.ok) toast.success(result.message); else toastErro("sincronizar os modelos", result?.message, "A Meta não respondeu. Tente de novo em instantes.");
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } catch (e) {
      toastErro("sincronizar os modelos", e);
    } finally {
      setSyncing(false);
    }
  };

  const approved = templates?.filter((t) => t.status === "APPROVED").length ?? 0;
  const lastSync = templates?.[0]?.synced_at;

  return (
    <div className="space-y-3 border-t border-[var(--via-navy-08)] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">Modelos de mensagem</p>
          <p className="text-xs text-muted-foreground">
            Só modelo aprovado pela Meta abre conversa. Crie e aprove no painel da Meta e sincronize aqui.
            {templates?.length ? ` ${approved} de ${templates.length} aprovado(s).` : ""}
            {lastSync ? ` Última sincronização: ${new Date(lastSync).toLocaleString("pt-BR")}.` : ""}
          </p>
        </div>
        {canSync && (
          <Button variant="outline" size="sm" onClick={sync} disabled={syncing} className="gap-2">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Sincronizar modelos
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : !templates?.length ? (
        <p className="text-xs text-muted-foreground">Nenhum modelo sincronizado ainda.</p>
      ) : (
        <ul className="divide-y divide-[var(--via-navy-06)] rounded-xl border border-[var(--via-navy-08)]">
          {templates.map((t) => {
            const st = templateStatus(t.status);
            return (
              <li key={t.id} className="space-y-1 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-foreground">{t.name}</span>
                  <span className={st.tone === "success" ? "pill pill--success" : st.tone === "danger" ? "pill pill--danger" : "pill"}>{st.label}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {templateCategory(t.category)} · {templateLanguage(t.language)}
                    {t.variable_count ? ` · ${t.variable_count} variável(is)` : ""}
                  </span>
                </div>
                {t.body_text && <p className="text-xs text-muted-foreground line-clamp-2">{t.body_text}</p>}
                {t.rejected_reason && <p className="text-[11px] text-destructive">Motivo da Meta: {t.rejected_reason}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
