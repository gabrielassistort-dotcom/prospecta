// Busca B2C (pessoa física): perfil comercial do Instagram (is_business) é empresa, muitas vezes o concorrente
// ou um revendedor pescando no mesmo post. Não vira contato. Funções puras (testadas em b2c_test.ts).

// Só os campos que estas funções leem; o resto do lead passa intacto.
interface Lead { is_business?: unknown; custom_fields?: { is_business?: unknown } | null; [k: string]: unknown }

export function searchAudience(search: { audience?: string | null; config?: Record<string, unknown> | null } | null | undefined): string | null {
  const a = String((search?.config as { audience?: unknown } | null)?.audience || search?.audience || "").toLowerCase();
  return a === "b2b" || a === "b2c" ? a : null;
}

export const isBusinessProfile = (c: Lead): boolean =>
  c?.custom_fields?.is_business === true || c?.custom_fields?.is_business === "true" || c?.is_business === true;

// Separa quem fica de quem sai. Fora da busca B2C, ninguém sai.
export function splitBusinessProfiles<T extends Lead>(leads: readonly T[], audience: string | null): { kept: T[]; dropped: T[] } {
  if (audience !== "b2c") return { kept: [...leads], dropped: [] };
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const c of leads) (isBusinessProfile(c) ? dropped : kept).push(c);
  return { kept, dropped };
}

export interface SourceReport { source: string; found: number; error: string | null; icp_removed?: number; [k: string]: unknown }

// Soma os descartados em icp_removed do relatório da busca (o 1º relatório, que é o da fonte da busca).
export function bumpIcpRemoved(reports: unknown, n: number, source: string): SourceReport[] {
  const list: SourceReport[] = Array.isArray(reports) ? reports.map((r) => ({ ...(r as SourceReport) })) : [];
  if (n <= 0) return list;
  if (!list.length) list.push({ source, found: 0, error: null });
  list[0] = { ...list[0], icp_removed: (Number(list[0].icp_removed) || 0) + n };
  return list;
}

export interface PhoneReport { lookups?: number; found?: number; missing?: number; note?: string | null }

// Soma o resultado da cascata de telefone no 1º relatório: consultas pagas, telefones achados, quem ficou
// sem telefone exigido e o porquê de não ter achado (sem fonte ligada, teto, provedor recusou).
export function bumpPhoneReport(reports: unknown, phone: PhoneReport, source: string): SourceReport[] {
  const list: SourceReport[] = Array.isArray(reports) ? reports.map((r) => ({ ...(r as SourceReport) })) : [];
  if (!list.length) list.push({ source, found: 0, error: null });
  const r = list[0];
  const add = (k: string, n?: number) => (Number(r[k]) || 0) + (n || 0);
  list[0] = {
    ...r,
    phone_lookups: add("phone_lookups", phone.lookups),
    phone_found: add("phone_found", phone.found),
    phone_missing: add("phone_missing", phone.missing),
    ...(phone.note ? { phone_note: phone.note } : {}),
  };
  return list;
}
