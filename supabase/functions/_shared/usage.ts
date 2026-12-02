// Custo de envio e de IA em provider_usage (a mesma tabela que o funil soma por fonte).
// Colunas reais (migrations 20261021150000 e 20261021190000): provider, operation, search_id, contact_id, units, hits,
// est_usd, created_at. contact_id liga o custo ao lead (custo por oportunidade); sem contato, fica nulo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// ── Preços estimados (US$). Premissas com fonte; conferir na fatura de cada provedor. ──

/** IA pelo Lovable AI Gateway (Gemini Flash). Premissa: preço de tabela do Google para o Gemini 3 Flash,
 *  US$ 0,50 por milhão de tokens de entrada e US$ 3,00 por milhão de saída (ai.google.dev/pricing, out/2026). */
export const AI_INPUT_USD_PER_MTOK = 0.5;
export const AI_OUTPUT_USD_PER_MTOK = 3.0;
/** Sem o "usage" na resposta do gateway: média observada de uma chamada curta (~1.500 tokens de entrada, 300 de saída). */
export const AI_FALLBACK_CALL_USD = (1500 * AI_INPUT_USD_PER_MTOK + 300 * AI_OUTPUT_USD_PER_MTOK) / 1_000_000;

/** Resend, plano Pro: US$ 20 por 50.000 e-mails/mês (resend.com/pricing) = US$ 0,0004 por e-mail. */
export const RESEND_USD_PER_EMAIL = 20 / 50_000;

/** Evolution API: servidor próprio, custo fixo de VPS. Por mensagem é 0; a linha conta o volume. */
export const EVOLUTION_USD_PER_MESSAGE = 0;
/** WhatsApp oficial (Meta): modelo de marketing para o Brasil é cobrado por mensagem. Estimativa: confira a tabela
 *  atual da Meta. Resposta dentro da janela de 24 h (texto livre) não é cobrada. */
export const META_USD_PER_MARKETING_TEMPLATE = 0.0625;

/** ElevenLabs, plano Creator: US$ 22 por 100.000 créditos (elevenlabs.io/pricing); 1 crédito por caractere
 *  nos modelos multilíngues. Turbo/Flash cobram 0,5 crédito: a estimativa fica do lado de cima. */
export const ELEVENLABS_USD_PER_CHAR = 22 / 100_000;

export interface UsageRow {
  provider: string;
  operation: string;
  units: number;
  est_usd: number;
  hits?: number;
  search_id?: string | null;
  /** Lead a quem o custo pertence (provider_usage.contact_id, FK contacts on delete set null). */
  contact_id?: string | null;
}

// Custo de uma chamada de IA pelos tokens que o gateway devolveu (formato OpenAI: usage.prompt_tokens/completion_tokens).
export function aiCallCost(usage: unknown): { tokens: number; usd: number } {
  const u = (usage && typeof usage === "object" ? usage : {}) as Record<string, unknown>;
  const input = Number(u.prompt_tokens) || 0;
  const output = Number(u.completion_tokens) || 0;
  if (!input && !output) return { tokens: 0, usd: AI_FALLBACK_CALL_USD };
  return { tokens: input + output, usd: (input * AI_INPUT_USD_PER_MTOK + output * AI_OUTPUT_USD_PER_MTOK) / 1_000_000 };
}

export function roundUsd(v: number): number {
  return Math.round((Number.isFinite(v) ? v : 0) * 10_000) / 10_000;
}

// Registro de custo nunca derruba o envio: a falha vai para o log e o fluxo segue.
// contact_id só vai quando há contato; se o banco ainda não tem a coluna (migration 20261021190000 não aplicada),
// grava de novo sem ela para o custo não se perder.
export async function logUsage(db: SupabaseClient, row: UsageRow): Promise<void> {
  try {
    const base = {
      provider: row.provider,
      operation: row.operation,
      search_id: row.search_id || null,
      units: Number(row.units) || 0,
      hits: row.hits ?? 0,
      est_usd: roundUsd(row.est_usd),
    };
    const withContact: Record<string, unknown> = row.contact_id ? { ...base, contact_id: row.contact_id } : base;
  let { error } = await db.from("provider_usage").insert(withContact);
    if (error && row.contact_id && /contact_id/.test(error.message || "")) {
      ({ error } = await db.from("provider_usage").insert(base));
    }
    if (error) console.error(`[usage] falha ao gravar ${row.provider}/${row.operation}:`, error.message);
  } catch (e) {
    console.error(`[usage] falha ao gravar ${row.provider}/${row.operation}:`, e instanceof Error ? e.message : String(e));
  }
}
