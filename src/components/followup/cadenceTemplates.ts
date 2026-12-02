// Cadências prontas (modelo de 1 clique na tela de Follow-up). Os atrasos são relativos ao passo anterior;
// o processador empurra cada passo para dentro da janela e garante 1 toque automático por dia por lead.
import type { FollowupSequence, FollowupStep, StepChannel } from "@/hooks/useFollowup";

export interface CadenceStepTemplate {
  channel: StepChannel;
  /** Dia da cadência (D1, D3...), só para exibir. */
  day: number;
  delay_value: number;
  delay_unit: "minutes" | "hours" | "days";
  /** Assunto do e-mail ou título da tarefa. */
  subject?: string;
  /** "ai_prompt": o conteúdo é a instrução para a IA escrever a mensagem do lead (o processador gera no envio). */
  content_type?: "text" | "ai_prompt";
  content: string;
}

export interface TemplateOptions {
  /** Prova social real, escrita pelo usuário. Vazia: as frases com {{prova_social}} saem do texto. */
  provaSocial?: string;
}

export const PROVA_SOCIAL_VAR = "{{prova_social}}";

// Instrução comum dos passos de abertura: a mensagem nasce do resumo da empresa e do gatilho do lead.
function openingPrompt(channel: string, ask: string): string {
  return [
    `Escreva a primeira mensagem (${channel}) para {{primeiro_nome}} da {{empresa}}.`,
    "O que sabemos da empresa: {{resumo_empresa}}",
    "Por que abordar agora (gatilho): {{gatilho}}",
    "Abra citando o gatilho em uma frase concreta. Se o gatilho estiver vazio, use um detalhe real do resumo da empresa.",
    `Prova social que pode citar: ${PROVA_SOCIAL_VAR}`,
    "Não invente cliente, número, resultado nem prova social além do que está escrito acima.",
    ask,
  ].join("\n");
}

export interface CadenceTemplate {
  id: "b2b_14d" | "b2c_curta";
  name: string;
  summary: string;
  audience: "b2b" | "b2c";
  send_window: { days: boolean[]; start: string; end: string };
  ttl_days: number;
  steps: CadenceStepTemplate[];
}

const WEEKDAYS = [true, true, true, true, true, false, false];
const EVERY_DAY_BUT_SUNDAY = [true, true, true, true, true, true, false];

export const CADENCE_TEMPLATES: CadenceTemplate[] = [
  {
    id: "b2b_14d",
    name: "Cadência B2B · 14 dias",
    summary: "LinkedIn, e-mail, ligação e WhatsApp em 14 dias. Dias úteis, 8h às 18h.",
    audience: "b2b",
    send_window: { days: WEEKDAYS, start: "08:00", end: "18:00" },
    ttl_days: 21,
    steps: [
      {
        channel: "linkedin_task", day: 1, delay_value: 0, delay_unit: "days", subject: "Enviar convite no LinkedIn", content_type: "ai_prompt",
        content: openingPrompt("nota do convite no LinkedIn, até 280 caracteres", "Termine pedindo para se conectar, sem vender nada ainda."),
      },
      {
        channel: "email", day: 1, delay_value: 0, delay_unit: "days", subject: "{{empresa}}: uma ideia rápida", content_type: "ai_prompt",
        content: openingPrompt("e-mail", "Termine perguntando se faz sentido conversarem 15 minutos esta semana."),
      },
      {
        channel: "call_task", day: 3, delay_value: 2, delay_unit: "days", subject: "Ligar para o contato",
        content: "Abertura: \"Oi {{primeiro_nome}}, aqui é da equipe que te mandou um e-mail esta semana. Tem 1 minuto?\"\nPergunta: como vocês geram oportunidades hoje?\nPróximo passo: marcar 15 minutos.",
      },
      {
        channel: "whatsapp", day: 3, delay_value: 0, delay_unit: "days",
        content: "Oi {{primeiro_nome}}, tudo bem? Te mandei um e-mail sobre a {{empresa}}. Posso te explicar em 2 minutos por aqui?",
      },
      {
        channel: "email", day: 5, delay_value: 2, delay_unit: "days", subject: "Re: {{empresa}}: uma ideia rápida",
        content: "Oi {{primeiro_nome}},\n\nVoltando ao meu e-mail: queria te mostrar em 15 minutos como isso ficaria na {{empresa}}.\n\n{{prova_social}}\n\nPosso te mandar um horário?",
      },
      {
        channel: "linkedin_task", day: 7, delay_value: 2, delay_unit: "days", subject: "Mandar mensagem no LinkedIn",
        content: "{{primeiro_nome}}, obrigado pela conexão. Te mandei um e-mail esta semana; se fizer sentido, marcamos 15 minutos.",
      },
      {
        channel: "whatsapp", day: 10, delay_value: 3, delay_unit: "days",
        content: "{{primeiro_nome}}, pergunta rápida: melhorar a geração de oportunidades está nas prioridades da {{empresa}} este trimestre? Pode responder só sim ou não.",
      },
      {
        channel: "email", day: 14, delay_value: 4, delay_unit: "days", subject: "Encerro por aqui, {{primeiro_nome}}",
        content: "Oi {{primeiro_nome}},\n\nComo não tive retorno, imagino que não seja o momento. Vou parar de escrever.\n\nSe mudar, é só responder este e-mail. Se preferir não receber mais nada, saia por aqui: {{link_saida}}",
      },
    ],
  },
  {
    id: "b2c_curta",
    name: "Cadência B2C curta",
    summary: "Abertura pelo gatilho, retomada e última chamada em 5 dias. Segunda a sábado, 10h às 19h.",
    audience: "b2c",
    send_window: { days: EVERY_DAY_BUT_SUNDAY, start: "10:00", end: "19:00" },
    ttl_days: 10,
    steps: [
      {
        channel: "whatsapp", day: 0, delay_value: 0, delay_unit: "days", content_type: "ai_prompt",
        content: openingPrompt("WhatsApp, até 3 frases", "Termine perguntando se pode mandar os detalhes."),
      },
      {
        channel: "whatsapp", day: 2, delay_value: 2, delay_unit: "days",
        content: "{{primeiro_nome}}, passando de novo por aqui. {{prova_social}} Quer que eu reserve um horário para você?",
      },
      {
        channel: "whatsapp", day: 5, delay_value: 3, delay_unit: "days",
        content: "{{primeiro_nome}}, último recado por aqui: se ainda tiver interesse, me responde que eu te ajudo. Se não for o momento, sem problema.",
      },
    ],
  },
];

export type SequenceInsert = Partial<FollowupSequence>;
export type StepInsert = Omit<Partial<FollowupStep>, "id" | "sequence_id" | "created_at" | "updated_at">;

// Sequência entra como rascunho e com matrícula manual (por lista), para o usuário revisar antes de ativar.
export function templateToSequence(t: CadenceTemplate): SequenceInsert {
  return {
    name: t.name,
    description: t.summary,
    status: "draft",
    trigger_type: "manual",
    trigger_config: { audience: t.audience, template: t.id },
    send_window: t.send_window,
    timezone: "America/Sao_Paulo",
    on_reply_behavior: "cancel",
    max_attempts: t.steps.length,
    ttl_days: t.ttl_days,
    min_interval_hours: 0,
    filters: {},
    post_actions: { on_convert: "nothing", on_no_reply: "tag_cold" },
  };
}

// Frase (ou linha da instrução) com {{prova_social}}: recebe o texto do usuário ou sai inteira quando vazio.
export function applyProvaSocial(content: string, provaSocial = ""): string {
  if (!content.includes(PROVA_SOCIAL_VAR)) return content;
  const proof = provaSocial.trim();
  if (proof) return content.split(PROVA_SOCIAL_VAR).join(proof);
  return content
    .split("\n")
    .filter((line) => !/^Prova social que pode citar:/.test(line.trim()) || !line.includes(PROVA_SOCIAL_VAR))
    .map((line) => line.split(PROVA_SOCIAL_VAR).join("").replace(/[ \t]{2,}/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function templateToSteps(t: CadenceTemplate, opts: TemplateOptions = {}): StepInsert[] {
  return t.steps.map((s, i) => ({
    position: i,
    channel: s.channel,
    subject: s.subject ?? null,
    delay_value: s.delay_value,
    delay_unit: s.delay_unit,
    delay_type: "fixed",
    content_type: s.content_type ?? "text",
    content: applyProvaSocial(s.content, opts.provaSocial),
    media_urls: [],
  }));
}

export function templateUsesProvaSocial(t: CadenceTemplate): boolean {
  return t.steps.some((s) => s.content.includes(PROVA_SOCIAL_VAR));
}
