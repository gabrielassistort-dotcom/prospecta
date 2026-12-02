import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Target } from "lucide-react";
import { toastErro } from "@/lib/erros";
import { cn } from "@/lib/utils";
import { MODULES_QUERY_KEY } from "@/hooks/useModules";
import { DEFAULT_PREFS, useWorkspacePrefs, type Audience } from "@/hooks/useWorkspacePrefs";
import { AUDIENCES, salvarPublico } from "@/components/settings/WorkspacePreferences";

// Passo 1 do assistente: uma pergunta só. A escolha já salva; o "Próximo" do rodapé é a única ação.
// País, volume, enriquecer e modo avaliação ficam no padrão e mudam em Configurações › Geral.
export default function StepAudience() {
  const queryClient = useQueryClient();
  const { data } = useWorkspacePrefs();
  const [escolha, setEscolha] = useState<Audience>(DEFAULT_PREFS.default_audience);

  useEffect(() => {
    if (data) setEscolha(data.default_audience);
  }, [data]);

  const escolher = async (audience: Audience) => {
    const antes = escolha;
    setEscolha(audience);
    try {
      await salvarPublico(audience);
      queryClient.invalidateQueries({ queryKey: ["workspace-prefs"] });
      queryClient.invalidateQueries({ queryKey: MODULES_QUERY_KEY });
    } catch (err) {
      setEscolha(antes);
      toastErro("salvar o público", err);
    }
  };

  return (
    <motion.div className="space-y-6" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="text-center">
        <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-primary flex items-center justify-center">
          <Target className="w-6 h-6 text-primary-foreground" strokeWidth={1.75} />
        </div>
        <h3 className="text-xl font-medium tracking-[-0.022em] text-foreground mb-1">Quem você prospecta?</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">
          Isso define quais fontes aparecem primeiro na busca. Dá para trocar a cada busca.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Quem você prospecta">
        {AUDIENCES.map((a) => {
          const ativo = escolha === a.id;
          return (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={ativo}
              onClick={() => escolher(a.id)}
              className={cn(
                "lift relative rounded-xl border bg-card p-4 text-left",
                ativo
                  ? "border-[var(--via-navy)] shadow-[inset_0_0_0_1px_var(--via-navy)]"
                  : "border-[var(--via-border-soft)] hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02)]",
              )}
            >
              {a.id === "b2b" && <span className="badge-status absolute right-3 top-3">recomendado</span>}
              <a.icon className="mb-2 h-5 w-5 text-foreground" strokeWidth={1.75} />
              <p className="text-sm font-medium text-foreground">{a.label}</p>
              <p className="text-[13px] text-muted-foreground">{a.desc}</p>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}
