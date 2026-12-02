// Conformidade de envio: uma regra só para 1 a 1, campanha, follow-up, fluxo e e-mail.
// Quem decide se pode mandar é o banco (supressão, status, teto diário); aqui só chamamos a porta.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { INACTIVE_STATUS } from "./providers/filters.ts";

// Status que nunca recebem abordagem (LGPD e risco de banimento do número).
export const DO_NOT_CONTACT = ["optout", "perdido"] as const;

export type BlockReason =
  | "suprimido"
  | "optout"
  | "perdido"
  | "bloqueado"
  | "contato_empresa"
  | "sem_destino"
  | "excluido"
  | "empresa_inativa"
  // Só no envio em massa (campanha):
  | "em_negociacao"
  | "cadencia_ativa"
  | "tocado_hoje"
  | "b2c_sem_consentimento"
  | "csv_sem_base_legal";

export interface RecipientCheck {
  ok: boolean;
  reason?: BlockReason;
}

export const BLOCK_LABEL: Record<BlockReason, string> = {
  suprimido: "Na lista de supressão (pediu para sair, bounce ou bloqueio).",
  optout: "Pediu para não receber mensagens.",
  perdido: "Marcado como perdido.",
  bloqueado: "Contato bloqueado.",
  contato_empresa: "É o telefone ou e-mail geral da empresa, não de uma pessoa.",
  sem_destino: "Sem telefone ou e-mail para este canal.",
  excluido: "Cliente, parceiro ou concorrente na lista de exclusão.",
  empresa_inativa: "Empresa baixada ou inapta na Receita.",
  em_negociacao: "Já está em conversa com o time (respondeu, qualificado, reunião ou venda): campanha não entra no meio.",
  cadencia_ativa: "Está numa cadência de follow-up ativa: a campanha esperaria a cadência terminar.",
  tocado_hoje: "Já recebeu uma mensagem hoje: no máximo um toque por dia.",
  b2c_sem_consentimento: "Pessoa física (B2C) sem consentimento registrado: WhatsApp em massa só com consentimento. O 1 a 1 continua liberado.",
  csv_sem_base_legal: "Número da planilha sem contato na base: a campanha precisa declarar base legal (consentimento ou cliente) para enviar a quem não está cadastrado.",
};

// Destinatário de CSV sem contato não tem status, público nem base legal próprios: vale a da campanha.
// Só consentimento ou relação de cliente cobrem quem não passou pela base.
export const CSV_LEGAL_BASES = ["consentimento", "cliente"] as const;

// Base legal declarada na campanha. broadcast_campaigns ainda não tem coluna própria: lê legal_basis (coluna,
// quando existir), settings.legal_basis e column_mapping._legal_basis (o JSON que a campanha já grava).
export function campaignLegalBasis(campaign: Record<string, unknown> | null | undefined): string {
  const c = campaign || {};
  const obj = (v: unknown) => (v && typeof v === "object" ? v as Record<string, unknown> : {});
  return String(c.legal_basis || obj(c.settings).legal_basis || obj(c.column_mapping)._legal_basis || "").trim().toLowerCase();
}

export function csvRecipientBlock(campaign: Record<string, unknown> | null | undefined): BlockReason | null {
  return (CSV_LEGAL_BASES as readonly string[]).includes(campaignLegalBasis(campaign)) ? null : "csv_sem_base_legal";
}

// Lead em conversa com o time: campanha em massa não atropela a negociação.
export const IN_NEGOTIATION = ["respondeu", "qualificado", "reuniao", "venda"] as const;
// Fuso das regras de "hoje" (o mesmo padrão de workspace_timezone no banco).
export const DEFAULT_TZ = "America/Sao_Paulo";

export interface CheckOptions {
  /** Envio em massa (campanha): regras extras de negociação, cadência, 1 toque por dia e consentimento B2C. */
  bulk?: boolean;
  now?: Date;
  tz?: string;
}

export interface RecipientContact {
  id?: string | null;
  status?: string | null;
  is_blacklisted?: boolean | null;
  phone?: string | null;
  custom_fields?: Record<string, unknown> | null;
  audience?: string | null;
  legal_basis?: string | null;
  last_outbound_at?: string | null;
  /** Nome da empresa (contacts.company): casa com a lista de exclusão por nome. */
  company?: string | null;
  /** Empresa global (contacts.company_id): a situação da Receita mora em companies.receita.situacao. */
  company_id?: string | null;
  /** Situação da Receita já carregada por quem chama (lote de campanha). Definida (mesmo "") poupa a consulta a companies. */
  company_situacao?: string | null;
}

// Situação cadastral que barra envio (BAIXADA, INAPTA, SUSPENSA, NULA). A mesma lista do filtro de ICP.
export function isInactiveSituacao(situacao: unknown): boolean {
  const st = String(situacao ?? "").trim().toUpperCase();
  return !!st && INACTIVE_STATUS.some((s) => st.includes(s));
}

// Situação já gravada no próprio contato (custom_fields.situacao_cadastral ou receita.situacao).
export function contactSituacao(cf: Record<string, unknown> | null | undefined): string {
  const receita = (cf?.receita && typeof cf.receita === "object" ? cf.receita : {}) as Record<string, unknown>;
  return String(cf?.situacao_cadastral || receita.situacao || "").trim();
}

// Argumentos de is_excluded_company a partir do contato (site e CNPJ de custom_fields, nome da empresa).
// null quando não há nada para casar (poupa a ida ao banco).
export function exclusionArgs(contact: RecipientContact): { p_domain: string | null; p_cnpj: string | null; p_name: string | null } | null {
  const cf = contact.custom_fields || {};
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const args = { p_domain: str(cf.website) || str(cf.domain), p_cnpj: str(cf.cnpj), p_name: str(contact.company) };
  return args.p_domain || args.p_cnpj || args.p_name ? args : null;
}

// Empresa do contato na lista de exclusão ou inativa na Receita. Em paralelo com a supressão: uma rodada ao banco.
async function companyChecks(db: SupabaseClient, contact: RecipientContact): Promise<{ excluded: boolean; inactive: boolean }> {
  const args = exclusionArgs(contact);
  const inactiveHere = isInactiveSituacao(contactSituacao(contact.custom_fields)) || isInactiveSituacao(contact.company_situacao);
  const preloaded = contact.company_situacao !== undefined;
  const [excl, comp] = await Promise.all([
    args ? db.rpc("is_excluded_company", args) : Promise.resolve({ data: false, error: null }),
    contact.company_id && !inactiveHere && !preloaded
      ? db.from("companies").select("receita").eq("id", contact.company_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (excl.error) throw new Error(`Falha ao conferir a lista de exclusão: ${excl.error.message}`);
  if (comp.error) throw new Error(`Falha ao conferir a situação da empresa: ${comp.error.message}`);
  const receita = ((comp.data as { receita?: Record<string, unknown> } | null)?.receita || {}) as Record<string, unknown>;
  return { excluded: excl.data === true, inactive: inactiveHere || isInactiveSituacao(receita.situacao) };
}

const dayKey = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

// Regras do envio em massa que não precisam do banco (função pura, testada).
export function bulkBlock(contact: RecipientContact, now = new Date(), tz = DEFAULT_TZ): BlockReason | null {
  if ((IN_NEGOTIATION as readonly string[]).includes(String(contact.status || ""))) return "em_negociacao";
  if (contact.audience === "b2c" && contact.legal_basis !== "consentimento") return "b2c_sem_consentimento";
  if (contact.last_outbound_at) {
    const t = new Date(contact.last_outbound_at);
    if (!Number.isNaN(t.getTime()) && dayKey(t, tz) === dayKey(now, tz)) return "tocado_hoje";
  }
  return null;
}

const strip = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

// Frases de saída em PT-BR. A mensagem curta inteira ("pare", "sair") ou a frase explícita no meio.
// "não", "para" e "chega" sozinhos ficam de fora: são resposta comum a pergunta de fluxo ("Você usa X?" "Não").
const EXACT = new Set(["sair", "pare", "parar", "stop", "cancelar", "remover", "descadastrar", "descadastre", "sai"]);
const PHRASES = [
  /\bnao (quero|tenho interesse|me (mande|mandem|envie|envia|chame|ligue|procure)|mande mais|envie mais)\b/,
  /\b(para|pare|parem|parar) de (mandar|enviar|me mandar|me enviar|me chamar|ligar)\b/,
  /\b(me )?(tire|tira|remova|remove|exclua|exclui|apague|apaga)( meu (numero|contato|e-?mail))?( da| dessa| desta)? (lista|base)\b/,
  /\b(descadastr|desinscrev|unsubscribe)/,
  /\bsem interesse\b/,
  /\bnumero errado\b/,
  /\bvou (denunciar|bloquear)\b/,
];
// "Isso é spam." afirma; "isso é spam?" pergunta. Só a afirmação conta como saída.
const SPAM = /\b(isso|isto|essa mensagem|esta mensagem) (e|eh) spam\b/;

// true quando a resposta é pedido de saída. Conservador: na dúvida, não suprime (o humano marca na tela).
export function detectOptOut(text: string | null | undefined): boolean {
  const raw = (text || "").trim();
  const t = strip(raw).replace(/[!.?,;:]+$/g, "").trim();
  if (!t) return false;
  if (EXACT.has(t)) return true;
  if (!raw.endsWith("?") && SPAM.test(t)) return true;
  return PHRASES.some((re) => re.test(t));
}

// Resposta curta que PODE ser pedido de saída ou só resposta ("Você usa X?" "Não"). detectOptOut não suprime
// essas; quem decide é uma segunda opinião (IA) fora de fluxo que espera resposta. Pergunta ("para quando?") não entra.
const AMBIGUOUS_EXACT = new Set([
  "nao", "n", "nn", "nop", "nops", "para", "chega", "basta", "dispenso", "agora nao", "nao agora", "hoje nao",
  "nao obrigado", "nao obrigada", "nao obg", "nao brigado", "nao brigada", "obrigado nao", "obrigada nao",
  "nao valeu", "valeu nao", "nao precisa", "nao preciso", "nao me interessa", "nao interessa", "nao tenho",
]);
const AMBIGUOUS_START = new Set(["nao", "para", "chega"]);
const AMBIGUOUS_MAX_WORDS = 4;

export function isAmbiguousOptOut(text: string | null | undefined): boolean {
  const raw = (text || "").trim();
  if (!raw || raw.endsWith("?") || detectOptOut(raw)) return false;
  const t = strip(raw).replace(/[!.?,;:…]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (AMBIGUOUS_EXACT.has(t)) return true;
  const words = t.split(" ");
  return words.length <= AMBIGUOUS_MAX_WORDS && AMBIGUOUS_START.has(words[0]);
}

// Contato pode receber por este canal? Confere status, blacklist, contato-geral-de-empresa, a supressão global,
// a lista de exclusão (cliente, parceiro, concorrente) e a situação da empresa na Receita.
// Com { bulk: true } (campanha) também barra quem está em negociação, em cadência ativa, já tocado hoje
// e o B2C sem consentimento.
export async function checkRecipient(
  db: SupabaseClient,
  contact: RecipientContact,
  channel: "whatsapp" | "email",
  target?: { phone?: string | null; email?: string | null },
  opts: CheckOptions = {},
): Promise<RecipientCheck> {
  const status = String(contact.status || "");
  if (contact.is_blacklisted) return { ok: false, reason: "bloqueado" };
  if ((DO_NOT_CONTACT as readonly string[]).includes(status)) return { ok: false, reason: status as BlockReason };
  if (contact.custom_fields?.company_contact === true || contact.custom_fields?.company_contact === "true") {
    return { ok: false, reason: "contato_empresa" };
  }
  if (opts.bulk) {
    const reason = bulkBlock(contact, opts.now ?? new Date(), opts.tz ?? DEFAULT_TZ);
    if (reason) return { ok: false, reason };
  }
  const phone = target?.phone ?? contact.phone ?? "";
  const email = target?.email ?? (typeof contact.custom_fields?.email === "string" ? contact.custom_fields.email : "");
  const hasTarget = channel === "whatsapp" ? !!phone : !!email;
  if (opts.bulk && hasTarget && contact.id) {
    const { count, error } = await db.from("followup_enrollments").select("id", { count: "exact", head: true })
      .eq("contact_id", contact.id).eq("status", "active");
    if (error) throw new Error(`Falha ao conferir a cadência do contato: ${error.message}`);
    if ((count || 0) > 0) return { ok: false, reason: "cadencia_ativa" };
  }
  // Supressão por canal: bounce de e-mail não bloqueia WhatsApp. Opt-out da pessoa já bloqueia pelo status.
  // Lista de exclusão e situação da Receita valem para TODO envio (e tarefa), mesmo sem destino no canal;
  // vão em paralelo com a supressão (uma rodada ao banco).
  const [supp, company] = await Promise.all([
    hasTarget
      ? db.rpc("is_suppressed", channel === "whatsapp" ? { p_phone: phone, p_email: null } : { p_phone: null, p_email: email })
      : Promise.resolve({ data: false, error: null }),
    companyChecks(db, contact),
  ]);
  if (supp.error) throw new Error(`Falha ao conferir a supressão: ${supp.error.message}`);
  if (supp.data === true) return { ok: false, reason: "suprimido" };
  if (company.excluded) return { ok: false, reason: "excluido" };
  if (company.inactive) return { ok: false, reason: "empresa_inativa" };
  if (!hasTarget) return { ok: false, reason: "sem_destino" };
  return { ok: true };
}

// Pedido do titular (LGPD art. 18): "de onde vocês tiraram meu número?". Não é saída: pede resposta humana
// com a origem do dado. Conservador: só a pergunta explícita sobre como o contato foi obtido.
const DATA_SUBJECT_PATTERNS = [
  /\b(como|onde|aonde|de onde) (voces |vc |vcs |voce |tu )?(conseguiu|conseguiram|arrumou|arrumaram|pegou|pegaram|tirou|tiraram|achou|acharam|obteve|obtiveram|encontrou|encontraram)( o)? (meu|o meu|esse|este|meus) (numero|contato|telefone|celular|whats|whatsapp|zap|e-?mail|dados)\b/,
  /\bde onde (voces |vc |vcs |voce )?(tiraram|tirou|veio|vem|saiu) (o )?(meu|esse|este) (numero|contato|telefone|celular|whats|whatsapp|e-?mail|dados)\b/,
  /\bquem (te |lhe |vos |pra voce |para voce |pra vc |te )?(passou|deu|forneceu|indicou|vendeu) (o )?(meu|esse|este) (numero|contato|telefone|celular|whats|whatsapp|e-?mail|dados)\b/,
  /\bonde (voces |vc |vcs |voce )?(conseguiu|conseguiram|pegou|pegaram|achou|acharam) (o )?(meu|esse|este) (numero|contato|telefone|celular|whats|whatsapp|e-?mail)\b/,
];

export function detectDataSubjectRequest(text: string | null | undefined): boolean {
  const t = strip(String(text || "")).replace(/[!?.,;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return false;
  return DATA_SUBJECT_PATTERNS.some((re) => re.test(t));
}

// Só para destinatário sem contato (CSV de campanha): confere a supressão pelo número.
export async function isPhoneSuppressed(db: SupabaseClient, phone: string): Promise<boolean> {
  const { data, error } = await db.rpc("is_suppressed", { p_phone: phone, p_email: null });
  if (error) throw new Error(`Falha ao conferir a supressão: ${error.message}`);
  return data === true;
}

export interface Reservation {
  allowed: boolean;
  reason?: "fora_da_janela" | "teto_diario" | "numero_pausado" | "instancia_inexistente";
  sent?: number;
  cap?: number;
  /** numero_pausado: até quando o número fica parado (paused_until). */
  until?: string;
}

export const RESERVATION_LABEL: Record<NonNullable<Reservation["reason"]>, string> = {
  fora_da_janela: "Fora da janela de envio (horário e dias em Configurações › Geral).",
  teto_diario: "O número chegou ao teto do dia. Os envios seguem amanhã.",
  numero_pausado: "O número foi pausado hoje: muitos pedidos de saída. Revise a mensagem e despause em Instâncias.",
  instancia_inexistente: "Instância de WhatsApp não encontrada.",
};

// Barrado pelo NÚMERO, não pela pessoa: o envio espera (reagenda) e ninguém é cancelado.
// teto_diario e numero_pausado valem só para aquela instância (outra instância da rotação pode mandar);
// fora_da_janela vale para todas.
export const NUMBER_DEFER_REASONS = ["fora_da_janela", "teto_diario", "numero_pausado"] as const;
export type NumberDeferReason = typeof NUMBER_DEFER_REASONS[number];
export function isNumberDeferReason(reason: unknown): reason is NumberDeferReason {
  return typeof reason === "string" && (NUMBER_DEFER_REASONS as readonly string[]).includes(reason);
}
// Espera até o dia seguinte (teto do dia, número pausado) em vez da próxima abertura da janela.
export function defersToNextDay(reason: unknown): boolean {
  return reason === "teto_diario" || reason === "numero_pausado";
}

// Reserva 1 envio no teto do dia do número (atômico no banco). Se o envio falhar, chame releaseInstanceSend.
export async function reserveInstanceSend(db: SupabaseClient, instanceId: string, ignoreWindow = false): Promise<Reservation> {
  const { data, error } = await db.rpc("reserve_instance_send", { p_instance_id: instanceId, p_ignore_window: ignoreWindow });
  if (error) throw new Error(`Falha ao reservar envio: ${error.message}`);
  return data as Reservation;
}

export async function releaseInstanceSend(db: SupabaseClient, instanceId: string): Promise<void> {
  const { error } = await db.rpc("release_instance_send", { p_instance_id: instanceId });
  if (error) console.warn("[compliance] release_instance_send:", error.message);
}

// Teto de e-mail por remetente (caixa) e, dentro dele, o teto global do dia. Sem remetente, só o global.
export async function reserveEmailSend(db: SupabaseClient, sender?: string | null): Promise<Reservation> {
  const from = String(sender ?? "").trim();
  const { data, error } = from
    ? await db.rpc("reserve_email_send", { p_sender: from })
    : await db.rpc("reserve_email_send");
  if (error) throw new Error(`Falha ao reservar envio de e-mail: ${error.message}`);
  return data as Reservation;
}

// O provedor não aceitou: devolve a vaga da caixa e do teto global.
export async function releaseEmailSend(db: SupabaseClient, sender?: string | null): Promise<void> {
  const from = String(sender ?? "").trim();
  const { error } = from
    ? await db.rpc("release_email_send", { p_sender: from })
    : await db.rpc("release_email_send");
  if (error) console.warn("[compliance] release_email_send:", error.message);
}

// Pedido de saída: tira o contato de tudo (supressão, status, follow-ups, fluxos, tarefas) numa transação.
export async function suppressContact(db: SupabaseClient, contactId: string, reason: "optout" | "bounce" | "complaint" | "blocked" | "manual", source: string, note?: string) {
  const { data, error } = await db.rpc("suppress_contact", { p_contact_id: contactId, p_reason: reason, p_source: source, p_note: note ?? null });
  if (error) throw new Error(`Falha ao suprimir contato: ${error.message}`);
  return data as { ok: boolean; enrollments_cancelled?: number; flows_cancelled?: number };
}

export const OPT_OUT_CONFIRMATION = "Combinado, você não vai mais receber mensagens nossas por aqui.";
