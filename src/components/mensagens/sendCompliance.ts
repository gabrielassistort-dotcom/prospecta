// Quem fica de fora de um envio, visto da tela. Quem decide de verdade é o servidor (checkRecipient e
// is_suppressed); aqui a tela só mostra ANTES quem será barrado e por quê, com a mesma regra. Funções puras.
import { asRecord } from "@/lib/contactFields";
import type { Json } from "@/integrations/supabase/types";

export type BlockReason = "optout" | "perdido" | "bloqueado" | "contato_empresa" | "suprimido";

export const BLOCK_REASON_LABEL: Record<BlockReason, string> = {
  optout: "pediu para sair",
  perdido: "marcado como perdido",
  bloqueado: "bloqueado",
  contato_empresa: "telefone geral da empresa",
  suprimido: "na lista de supressão",
};

// Ordem de exibição do resumo.
const REASON_ORDER: BlockReason[] = ["optout", "suprimido", "bloqueado", "perdido", "contato_empresa"];

// Motivos que só o servidor decide (campanha em massa e e-mail frio) e devolve em skipped_reason / reason.
export type ServerSkipReason =
  | BlockReason
  | "sem_destino"
  | "em_negociacao"
  | "cadencia_ativa"
  | "tocado_hoje"
  | "b2c_sem_consentimento"
  | "sem_verificacao"
  | "csv_sem_base_legal"
  | "excluido"
  | "empresa_inativa"
  | "numero_pausado"
  | "variavel_vazia";

export const SKIP_REASON_LABEL: Record<ServerSkipReason, string> = {
  ...BLOCK_REASON_LABEL,
  sem_destino: "sem telefone ou e-mail para este canal",
  em_negociacao: "Já está em conversa: fale 1 a 1",
  cadencia_ativa: "Está numa cadência ativa",
  tocado_hoje: "Já recebeu mensagem hoje",
  b2c_sem_consentimento: "Pessoa física sem consentimento: campanha em massa não pode; aborde 1 a 1 com o gatilho",
  sem_verificacao: "E-mail não verificado: conecte o ZeroBounce ou desligue a exigência",
  csv_sem_base_legal: "Número de planilha sem base legal: marque consentimento ou cliente na campanha",
  excluido: "Cliente, parceiro ou concorrente na lista de exclusão",
  empresa_inativa: "Empresa baixada ou inapta na Receita",
  numero_pausado: "Número pausado hoje por muitos pedidos de saída",
  variavel_vazia: "Falta um dado que o modelo da Meta pede (nome, empresa...)",
};

/** Rótulo do motivo que o servidor devolveu; motivo desconhecido volta como veio (nunca some). */
export function skipReasonLabel(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return (SKIP_REASON_LABEL as Record<string, string>)[reason] ?? reason;
}

export interface ComplianceContact {
  status?: string | null;
  is_blacklisted?: boolean | null;
  custom_fields?: Json | Record<string, unknown> | null;
}

// Mesma regra do normalize_phone_br do banco: só dígitos, sem 00, DDI 55 quando tem 10 ou 11 dígitos.
export function normalizePhoneBr(raw: string | null | undefined): string {
  const v = String(raw ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (!v) return "";
  return v.length === 10 || v.length === 11 ? `55${v}` : v;
}

// Mesma regra do phone_variants do banco: com e sem o 9º dígito são o mesmo número.
export function phoneVariants(raw: string | null | undefined): string[] {
  const v = normalizePhoneBr(raw);
  if (!v) return [];
  if (v.startsWith("55") && v.length === 13) return [v, v.slice(0, 4) + v.slice(5)];
  if (v.startsWith("55") && v.length === 12) return [v, `${v.slice(0, 4)}9${v.slice(4)}`];
  return [v];
}

// Motivo pelo próprio contato (sem a supressão, que é por número).
export function contactBlockReason(c: ComplianceContact | null | undefined): BlockReason | null {
  if (!c) return null;
  if (c.is_blacklisted) return "bloqueado";
  if (c.status === "optout") return "optout";
  if (c.status === "perdido") return "perdido";
  const cf = asRecord(c.custom_fields as Json);
  if (cf.company_contact === true || cf.company_contact === "true") return "contato_empresa";
  return null;
}

export function isPhoneInSet(phone: string | null | undefined, suppressed: ReadonlySet<string>): boolean {
  return phoneVariants(phone).some((v) => suppressed.has(v));
}

export interface Split<T> {
  allowed: T[];
  blocked: Array<{ item: T; reason: BlockReason }>;
  counts: Partial<Record<BlockReason, number>>;
}

// Separa quem pode receber de quem fica de fora, com o motivo.
export function splitByCompliance<T>(
  items: readonly T[],
  phoneOf: (item: T) => string,
  contactOf: (item: T) => ComplianceContact | null | undefined,
  suppressed: ReadonlySet<string>,
): Split<T> {
  const out: Split<T> = { allowed: [], blocked: [], counts: {} };
  for (const item of items) {
    const reason = contactBlockReason(contactOf(item)) ?? (isPhoneInSet(phoneOf(item), suppressed) ? "suprimido" : null);
    if (!reason) { out.allowed.push(item); continue; }
    out.blocked.push({ item, reason });
    out.counts[reason] = (out.counts[reason] ?? 0) + 1;
  }
  return out;
}

// "3 fora: 2 pediu para sair, 1 na lista de supressão"
export function blockedSummary(counts: Partial<Record<BlockReason, number>>): string {
  const parts = REASON_ORDER.filter((r) => counts[r]).map((r) => `${counts[r]} ${BLOCK_REASON_LABEL[r]}`);
  const total = REASON_ORDER.reduce((acc, r) => acc + (counts[r] ?? 0), 0);
  return total ? `${total} fora: ${parts.join(", ")}` : "";
}
