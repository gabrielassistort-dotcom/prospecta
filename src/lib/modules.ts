// Recursos (módulos) que o cliente liga ou desliga. Fonte única para o assistente, Configurações › Recursos,
// o menu lateral e a busca Cmd+K. A tabela app_modules guarda o estado; sem linha alguma, tudo fica ligado.

export const MODULE_KEYS = [
  "b2b", "b2c", "enriquecimento", "pipeline", "abordagem", "email", "validacao_whatsapp", "whatsapp_envio", "entrega_flowcrm",
  "entrega_nina",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface ModuleInfo {
  key: ModuleKey;
  label: string;
  desc: string;
  /** O que precisa estar configurado para o módulo render. */
  requires: string;
  defaultEnabled: boolean;
  /** Aviso de risco mostrado ao ligar. */
  warning?: string;
  /** Núcleo: não aparece na lista de recursos (é escolhido em "Quem você prospecta"). */
  audience?: boolean;
}

// Nina Zernio: código pronto (cartão em Configurações, botão e aquecimento na lista e na pasta, etapa do assistente
// e guia da ajuda), mas fora da tela desde 18/11/2026 por decisão da dona. Com false, o recurso "Enviar para a Nina"
// conta como desligado em todo o app, mesmo que o banco diga ligado, e nada é apagado. true volta a mostrar tudo.
export const NINA_VISIVEL = false;

export const MODULES: ModuleInfo[] = [
  { key: "b2b", label: "Empresas (B2B)", desc: "Decisores por cargo, setor e empresa.", requires: "Apollo, Firecrawl, Crustdata ou People Data Labs", defaultEnabled: true, audience: true },
  { key: "b2c", label: "Pessoas (B2C)", desc: "Consumidores e profissionais liberais nas redes.", requires: "Apify, Tavily ou People Data Labs", defaultEnabled: true, audience: true },
  { key: "enriquecimento", label: "Enriquecimento", desc: "Completa site, telefone, e-mail e dados da empresa de quem veio sem.", requires: "Fontes acima; telefone pago é opcional", defaultEnabled: true },
  { key: "pipeline", label: "Pipeline", desc: "Negócios em etapas e quadro de status dos leads.", requires: "Nada", defaultEnabled: true },
  { key: "abordagem", label: "Abordagem 1 a 1", desc: "Três aberturas por contato geradas por IA, caixa de entrada, enviados e tarefas.", requires: "WhatsApp (Evolution) ou e-mail (Resend)", defaultEnabled: false },
  { key: "email", label: "Envio por e-mail", desc: "Canal de e-mail nas abordagens, com verificação antes do envio frio.", requires: "Resend com domínio verificado; ZeroBounce opcional", defaultEnabled: false },
  { key: "validacao_whatsapp", label: "Validação de WhatsApp", desc: "Marca quais números têm WhatsApp antes de montar a lista.", requires: "Servidor Evolution e uma instância conectada", defaultEnabled: false },
  {
    key: "whatsapp_envio", label: "Campanhas por WhatsApp", desc: "Disparo em lote, follow-up, fluxos conversacionais e áudio por IA.", requires: "Servidor Evolution e instâncias conectadas",
    // Ligado por padrão (decisão da dona, 28/10/2026: a revisão sugeria tirar). O aviso aparece também em Campanhas.
    defaultEnabled: true,
    warning: "A Evolution é uma API não oficial: envio em volume pode bloquear o número. O app aplica teto diário com aquecimento, janela de horário e pausa automática, mas o risco existe." + (NINA_VISIVEL ? " Para conversar com leads em escala, prefira a Nina (API oficial)." : ""),
  },
  { key: "entrega_flowcrm", label: "Enviar para o Flow CRM", desc: "Manda os contatos da lista para o Flow CRM da suíte, com a tag de prospecção.", requires: "URL e token do Flow CRM", defaultEnabled: false },
  {
    key: "entrega_nina", label: "Enviar para a Nina", desc: "Manda os contatos da lista para a Nina, que faz o primeiro contato pelo WhatsApp oficial e conversa com quem responder.",
    requires: "URL da entrada de leads e chave da Nina (nina_...)", defaultEnabled: false,
    warning: "O primeiro contato sai pelo número oficial da Nina com o modelo escolhido lá. Para lista fria, a Meta cobra o modelo de marketing e mede bloqueios e denúncias: envie listas segmentadas e use um modelo com botão de saída.",
  },
];

// WhatsApp oficial (Cloud API da Meta): código pronto (conexão, modelos e campanha), mas fora da tela desde
// 28/10/2026 por decisão da dona. Prospecção fria não combina com o opt-in que a Meta exige, e a conversa em
// escala fica com a Nina, que já usa a API oficial. Falta também o webhook (respostas e "SAIR" não chegam).
// true volta a mostrar o cartão em Integrações, o "Enviar por" na campanha e o guia da ajuda.
export const WHATSAPP_OFICIAL_VISIVEL = false;

export const moduleById = (key: ModuleKey): ModuleInfo => MODULES.find((m) => m.key === key)!;

export type ModuleState = Record<ModuleKey, boolean>;

// Recurso fora da tela nunca conta como ligado.
const naTela = (k: ModuleKey): boolean => k !== "entrega_nina" || NINA_VISIVEL;

/** Recursos que aparecem em Configurações › Recursos e no assistente. */
export const MODULES_VISIVEIS: ModuleInfo[] = MODULES.filter((m) => naTela(m.key));

export const ALL_ENABLED: ModuleState = Object.fromEntries(MODULE_KEYS.map((k) => [k, naTela(k)])) as ModuleState;

// Linhas do banco → estado. Sem linha nenhuma (banco ainda sem a migration, ou ambiente de teste), tudo ligado.
export function moduleStateFromRows(rows: { key: string; enabled: boolean }[] | null | undefined): ModuleState {
  if (!rows || rows.length === 0) return ALL_ENABLED;
  const byKey = new Map(rows.map((r) => [r.key, r.enabled]));
  return Object.fromEntries(MODULE_KEYS.map((k) => [k, naTela(k) && (byKey.get(k) ?? moduleById(k).defaultEnabled)])) as ModuleState;
}

// WhatsApp precisa existir se qualquer módulo que o usa estiver ligado.
export const needsWhatsApp = (s: ModuleState): boolean => s.abordagem || s.whatsapp_envio || s.validacao_whatsapp;

// "Quem você prospecta" (Configurações › Geral) decide os módulos de público.
export function audienceModules(audience: "b2b" | "b2c" | "ambos"): Pick<ModuleState, "b2b" | "b2c"> {
  return { b2b: audience !== "b2c", b2c: audience !== "b2b" };
}
