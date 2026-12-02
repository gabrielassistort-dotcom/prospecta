import { Building2, Mail, Phone, Search } from "lucide-react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import IntegrationsPanel from "@/components/integrations/IntegrationsPanel";
import type { ProviderRole } from "@/lib/providers";

type Props = { role: ProviderRole };

const COPY: Record<ProviderRole, { title: string; text: string; tip: string; guide: string }> = {
  discovery: {
    title: "Fontes de prospecção",
    text: "Escolha onde a ferramenta vai encontrar as pessoas. Dá para começar só com o Apify e ligar as outras depois.",
    tip: "Comece pelo Apify: um token cobre LinkedIn, Instagram, grupos de Facebook e Google Maps. Para empresas, Apollo ou Firecrawl.",
    guide: "fontes",
  },
  company: {
    title: "Dados da empresa",
    text: "Completa telefone, site e endereço da empresa de cada contato durante o enriquecimento. Opcional.",
    tip: "A chave do Google Maps usa o crédito mensal do Google Cloud; dá para ligar depois em Configurações.",
    guide: "fontes",
  },
  phone: {
    title: "Telefone das pessoas",
    text: "Quem não publicou o número passa por estes provedores, na ordem que você escolher. A cascata para no primeiro que acha.",
    tip: "O Crustdata só cobra quando acha o número. Os outros entram como reserva.",
    guide: "telefone",
  },
  email: {
    title: "E-mail de abordagem",
    text: "Para mandar a primeira mensagem por e-mail além do WhatsApp. Opcional.",
    tip: "O Resend dá 3.000 e-mails grátis por mês. Verifique seu domínio lá para não cair no spam.",
    guide: "email",
  },
};

const ICONS: Record<ProviderRole, typeof Search> = { discovery: Search, company: Building2, phone: Phone, email: Mail };

export default function StepProviders({ role }: Props) {
  const Icon = ICONS[role];
  const copy = COPY[role];
  // A etapa de fontes mostra também os dados de empresa (Google Maps), que completam a lista.
  const roles: ProviderRole[] = role === "discovery" ? ["discovery", "company"] : [role];
  return (
    <motion.div className="space-y-6" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="text-center">
        <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-primary shadow-card flex items-center justify-center">
          <Icon className="w-6 h-6 text-primary-foreground" strokeWidth={1.75} />
        </div>
        <h3 className="text-xl font-medium tracking-[-0.022em] text-foreground mb-1">{copy.title}</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">{copy.text}</p>
        <p className="text-xs text-[var(--via-ink-3)] mt-2">{copy.tip}</p>
        <Link to={`/ajuda/${copy.guide}`} target="_blank" rel="noopener" className="mt-2 inline-block text-xs font-medium text-foreground underline-offset-4 hover:underline">
          Como configurar, passo a passo
        </Link>
      </div>
      <IntegrationsPanel roles={roles} primaryOnly />
    </motion.div>
  );
}
