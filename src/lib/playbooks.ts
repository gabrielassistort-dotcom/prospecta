// Playbooks de prospecção: público, fontes, filtros e orientação da abertura num clique.
// O formato de `config` é o mesmo que a Nova busca grava em lead_searches.config (e em icp_presets).
import type { Audience } from "./providers";
import { CADENCE_TEMPLATES, type CadenceTemplate } from "@/components/followup/cadenceTemplates";

export interface SearchConfig {
  query?: string;
  audience?: Audience;
  persona?: { titles?: string[]; seniority?: string[]; keywords?: string[]; exclude_keywords?: string[]; industries?: string[] };
  company?: { names?: string[]; industries?: string[]; employee_ranges?: string[] };
  location?: { person_locations?: string[]; country?: string };
  instagram?: { hashtags?: string[]; profiles?: string[]; post_urls?: string[]; competitors?: string[] };
  facebook?: { group_urls?: string[]; newer_than_days?: number; intent?: "procura" | "todos" };
  maps?: { search_terms?: string[] };
  contact_requirements?: { require_phone?: boolean; require_email?: boolean };
  social?: { require_instagram?: boolean; min_followers?: number };
  // Orientação para a abertura por IA (vai como contexto de quem envia).
  opener_hint?: string;
  [key: string]: unknown;
}

export interface Playbook {
  id: string;
  name: string;
  audience: Audience;
  sources: string[];
  summary: string;
  // O que a pessoa ainda precisa informar para a busca rodar.
  fill: string;
  config: SearchConfig;
  /** Modelo pronto de cadência (Follow-up) que combina com o playbook. null: sem cadência automática. */
  cadence_template: CadenceTemplate["id"] | null;
  /** Repetição sugerida da busca, em minutos (lead_searches.schedule_minutes). null: roda uma vez. */
  schedule_minutes: number | null;
}

export const PLAYBOOKS: Playbook[] = [
  {
    id: "sdr-saas-mid-market",
    name: "SDR SaaS mid-market",
    audience: "b2b",
    sources: ["apollo", "linkedin"],
    summary: "Liderança de vendas em empresas de software com 51 a 1.000 pessoas.",
    fill: "Ajuste os setores e a região se precisar.",
    cadence_template: "b2b_14d",
    schedule_minutes: null,
    config: {
      audience: "b2b",
      persona: { titles: ["Head de Vendas", "Diretor Comercial", "VP de Vendas", "CRO"], seniority: ["Diretor", "VP", "C-Level"] },
      company: { industries: ["tecnologia"], employee_ranges: ["51-200", "201-500", "501-1000"] },
      location: { person_locations: [], country: "BR" },
      contact_requirements: { require_email: true },
      opener_hint: "Fale com o líder de vendas pelo cargo. Cite a empresa e algo do resumo dela (produto, mercado, momento). Uma pergunta sobre a meta ou o funil do time, sem pitch longo.",
    },
  },
  {
    id: "servicos-pme",
    name: "Serviços para PME",
    audience: "b2b",
    sources: ["google_maps", "apollo"],
    summary: "Donos e sócios de pequenas empresas locais, com telefone.",
    fill: "Diga que tipo de empresa procurar no Maps (ex.: escritório de contabilidade) e a cidade.",
    cadence_template: "b2b_14d",
    schedule_minutes: null,
    config: {
      audience: "b2b",
      persona: { titles: ["sócio", "proprietário", "diretor"], seniority: ["Fundador/Sócio"] },
      company: { employee_ranges: ["1-10", "11-50"] },
      maps: { search_terms: [] },
      location: { person_locations: [], country: "BR" },
      contact_requirements: { require_phone: true },
      opener_hint: "Dono de pequena empresa tem pouco tempo: vá direto, cite o nome do negócio e a cidade, e pergunte se faz sentido uma conversa de 10 minutos.",
    },
  },
  {
    id: "clinica-estetica-local",
    name: "Clínica de estética local",
    audience: "b2c",
    sources: ["instagram", "instagram_comments", "facebook_groups"],
    summary: "Quem posta, comenta ou pede indicação de procedimento estético na sua cidade.",
    fill: "Informe a cidade, um post de procedimento para ler os comentários e os grupos do bairro.",
    cadence_template: "b2c_curta",
    schedule_minutes: 60,
    config: {
      audience: "b2c",
      persona: { keywords: ["estética", "harmonização", "limpeza de pele"], exclude_keywords: ["curso", "vaga", "revenda"] },
      instagram: { hashtags: ["harmonizacaofacial", "esteticafacial"], post_urls: [] },
      facebook: { group_urls: [], newer_than_days: 7, intent: "procura" },
      location: { person_locations: [], country: "BR" },
      opener_hint: "Pessoa física: tom de gente, sem falar de empresa. Cite o que a pessoa comentou ou pediu e ofereça uma avaliação sem compromisso perto dela.",
    },
  },
  {
    id: "imobiliaria-corretor",
    name: "Imobiliária / corretor",
    audience: "b2c",
    sources: ["facebook_groups", "instagram_comments"],
    summary: "Quem procura imóvel em grupo de bairro. Responder em até 1 hora depois do post.",
    fill: "Cole os grupos de bairro e, se quiser, posts de imóvel para ler os comentários.",
    // O post de quem procura imóvel esfria em horas: a busca volta a cada 30 min.
    cadence_template: "b2c_curta",
    schedule_minutes: 30,
    config: {
      audience: "b2c",
      persona: { keywords: ["alugar", "comprar", "apartamento", "casa"], exclude_keywords: ["corretor", "creci", "imobiliária"] },
      facebook: { group_urls: [], newer_than_days: 1, intent: "procura" },
      instagram: { post_urls: [] },
      location: { person_locations: [], country: "BR" },
      opener_hint: "Cite o pedido da pessoa (bairro, tipo de imóvel) em uma frase e mande 1 opção concreta ou pergunte o orçamento. Rápido: o post é de hoje.",
    },
  },
  {
    id: "infoprodutor",
    name: "Infoprodutor",
    audience: "b2c",
    sources: ["instagram_comments", "instagram_followers", "tiktok"],
    summary: "Quem comenta nos posts do seu nicho e dos perfis concorrentes. Comece pela DM com uma isca; WhatsApp só depois do opt-in.",
    fill: "Cole posts do nicho e os @ de perfis parecidos com o seu.",
    // Sem cadência automática: o primeiro contato é DM manual; WhatsApp só depois do opt-in.
    cadence_template: null,
    schedule_minutes: 1440,
    config: {
      audience: "b2c",
      persona: { keywords: [] },
      instagram: { post_urls: [], competitors: [] },
      social: { require_instagram: true },
      location: { person_locations: [], country: "BR" },
      opener_hint: "Abordagem por DM: cite o comentário da pessoa e ofereça um material gratuito (isca). Não peça WhatsApp na primeira mensagem.",
    },
  },
];

export const playbookById = (id: string): Playbook | undefined => PLAYBOOKS.find((p) => p.id === id);

// Mensagem pronta para o chat montar a busca a partir do playbook.
export function playbookChatMessage(p: Playbook): string {
  return `Quero usar o playbook "${p.name}": ${p.summary} Fontes: ${p.sources.join(", ")}. ${p.fill} Me pergunte o que faltar.`;
}

/** O modelo de cadência sugerido pelo playbook (undefined quando o playbook não tem cadência automática). */
export function playbookCadence(p: Pick<Playbook, "cadence_template">): CadenceTemplate | undefined {
  return p.cadence_template ? CADENCE_TEMPLATES.find((t) => t.id === p.cadence_template) : undefined;
}
