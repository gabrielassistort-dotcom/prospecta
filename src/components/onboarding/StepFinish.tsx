import { CheckCircle, Rocket } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";

interface StepFinishProps {
  steps: { id: string; title: string }[];
  onComplete: () => void;
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.2 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 24 } },
};

export default function StepFinish({ steps, onComplete }: StepFinishProps) {
  return (
    <motion.div className="space-y-8" variants={containerVariants} initial="hidden" animate="visible">
      <motion.div variants={itemVariants} className="text-center mb-8">
        <motion.div
          className="via-hero-navy w-20 h-20 mx-auto mb-4 flex items-center justify-center"
          initial={{ scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }}
        >
          <Rocket className="w-9 h-9 text-white" strokeWidth={1.5} />
        </motion.div>
        <p className="eyebrow mb-2">Configuração concluída</p>
        <h3 className="text-[24px] font-medium tracking-[-0.028em] text-foreground mb-2">Tudo pronto</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">
          O próximo passo é ver uma lista real: a busca com IA abre com um exemplo escrito, é só confirmar. País, pessoas por busca e modo avaliação ficaram no padrão; mude quando quiser em Configurações › Geral.
        </p>
      </motion.div>

      <motion.div variants={itemVariants} className="max-w-sm mx-auto space-y-3">
        {steps.slice(0, -1).map((step, i) => (
          <motion.div
            key={step.id}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.3 + i * 0.1 }}
            className="flex items-center gap-3 p-3 rounded-xl bg-[var(--via-navy-03)] border border-[var(--via-navy-06)]"
          >
            <CheckCircle className="w-5 h-5 text-success shrink-0" />
            <span className="text-sm text-foreground">{step.title}</span>
          </motion.div>
        ))}
      </motion.div>

      <motion.div variants={itemVariants} className="text-center pt-4">
        <Button
          size="lg"
          onClick={onComplete}
          className="gap-2 px-8"
        >
          <Rocket className="w-4 h-4" />
          Gerar minha primeira lista
        </Button>
      </motion.div>
    </motion.div>
  );
}
