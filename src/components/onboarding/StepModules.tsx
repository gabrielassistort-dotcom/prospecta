import { Blocks } from "lucide-react";
import { motion } from "framer-motion";
import ModulesPanel from "@/components/settings/ModulesPanel";

// Etapa "O que você quer usar?": o assistente só pede as chaves dos recursos ligados aqui.
export default function StepModules() {
  return (
    <motion.div className="space-y-6" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="text-center">
        <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-primary shadow-card flex items-center justify-center">
          <Blocks className="w-6 h-6 text-primary-foreground" strokeWidth={1.75} />
        </div>
        <h3 className="text-xl font-medium tracking-[-0.022em] text-foreground mb-1">O que você quer usar</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">
          Buscar, organizar e exportar já vêm ligados. Ligue só o que vai usar agora: as próximas etapas pedem as chaves desses recursos. Dá para mudar depois em Configurações › Recursos.
        </p>
      </div>
      <ModulesPanel compact />
    </motion.div>
  );
}
