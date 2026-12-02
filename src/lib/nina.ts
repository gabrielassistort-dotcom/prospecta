// Resumo do "Enviar para a Nina" (function deliver-nina): o que aconteceu com cada contato, em português.
export interface NinaDeliveryResult {
  ok: boolean; message?: string; sent?: number; waiting?: number; duplicated?: number; errors?: number; skipped?: number;
  outcomes?: { name: string; result: string; detail?: string }[];
}

export const ninaPlural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function ninaSummary(r: NinaDeliveryResult): string {
  const parts = [ninaPlural(r.sent ?? 0, "recebeu o primeiro contato", "receberam o primeiro contato")];
  if (r.waiting) parts.push(ninaPlural(r.waiting, "entrou sem primeiro contato", "entraram sem primeiro contato"));
  if (r.duplicated) parts.push(ninaPlural(r.duplicated, "já estava na Nina", "já estavam na Nina"));
  if (r.errors) parts.push(`${r.errors} com erro`);
  if (r.skipped) parts.push(ninaPlural(r.skipped, "pulado", "pulados"));
  return `${parts.join(", ")}.`;
}

/** Marca do envio gravada em contacts.custom_fields.nina (ver supabase/functions/_shared/nina.ts). */
export interface NinaMark { delivered_at?: string | null; status?: string | null; error?: string | null; detail?: string | null }

/** Primeiro contato que a Nina não enviou: tem erro gravado e não tem entrega. */
export function ninaFailed(mark: NinaMark | null | undefined): boolean {
  if (!mark || !mark.error) return false;
  return !(mark.delivered_at && (mark.status === "enviado" || mark.status === "duplicado"));
}

/** Aviso da lista: quantos ficaram sem primeiro contato e o motivo mais comum, com o que fazer quando é o modelo. */
export function ninaFailedSummary(marks: (NinaMark | null | undefined)[]): { count: number; reason: string } | null {
  const failed = marks.filter(ninaFailed) as NinaMark[];
  if (!failed.length) return null;
  const tally = new Map<string, number>();
  for (const m of failed) { const k = String(m.error || "").trim(); tally.set(k, (tally.get(k) ?? 0) + 1); }
  const reason = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { count: failed.length, reason };
}
