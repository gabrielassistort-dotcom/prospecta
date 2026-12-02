import { Users } from "lucide-react";
import { motion } from "framer-motion";
import InvitesCard from "@/components/settings/InvitesCard";

// Etapa opcional "Equipe": convidar quem vai prospectar junto. O mesmo cartão de Usuários › Convidar.
export default function StepTeam() {
  return (
    <motion.div className="space-y-6" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="text-center">
        <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-primary shadow-card flex items-center justify-center">
          <Users className="w-6 h-6 text-primary-foreground" strokeWidth={1.75} />
        </div>
        <h3 className="text-xl font-medium tracking-[-0.022em] text-foreground mb-1">Sua equipe</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">
          Convide quem vai prospectar com você. A pessoa recebe o link, cria a senha com o mesmo e-mail e entra direto. Usuário vê os próprios leads e os sem dono; Admin vê tudo e muda as configurações.
        </p>
      </div>
      <InvitesCard compact />
    </motion.div>
  );
}
