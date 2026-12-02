// Canal da lista gerada a partir de uma busca: decide QUEM entra (quem tem o dado daquele canal),
// não por onde a mensagem sai. WhatsApp e ligação pedem telefone; e-mail pede e-mail.

export type ListChannel = "whatsapp" | "email" | "ligacao";

export interface ChannelLead {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  company_phone?: string | null;
  whatsapp_site?: string | null;
}

export const CHANNEL_LABEL: Record<ListChannel, string> = { whatsapp: "WhatsApp", email: "E-mail", ligacao: "Ligação" };

/** O que o diálogo oferece: um canal só ou "todos", a lista única que serve para os três. */
export type ListScope = ListChannel | "todos";
export const SCOPE_LABEL: Record<ListScope, string> = { todos: "Todos os canais", ...CHANNEL_LABEL };

const digits = (v: string | null | undefined) => (v || "").replace(/\D/g, "");

/** Link wa.me vira o número; o resto fica como veio. */
export function parseWaMe(value: string | null | undefined): string {
  const v = (value || "").trim();
  const match = v.match(/wa\.me\/(\d+)/);
  return match ? match[1] : v;
}

/** Telefone da própria pessoa (WhatsApp do site ou celular), só dígitos. Vazio se não tem. */
export function personalPhone(c: ChannelLead): string {
  for (const raw of [c.whatsapp_site, c.phone]) {
    const d = digits(parseWaMe(raw));
    if (d.length >= 8) return d;
  }
  return "";
}

/** Telefone geral da empresa (fixo, recepção), só dígitos. */
export function companyPhone(c: ChannelLead): string {
  const d = digits(c.company_phone);
  return d.length >= 8 ? d : "";
}

export function leadEmail(c: ChannelLead): string {
  const e = (c.email || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "";
}

/**
 * Chave para não repetir a mesma pessoa na lista, ou "" quando ela não serve para o canal.
 * - whatsapp: o melhor número (pessoal; sem ele, o da empresa), como a tela sempre fez;
 * - email: o endereço;
 * - ligacao: o número pessoal; quem só tem o telefone da empresa entra com empresa + nome, para dois decisores
 *   da mesma empresa não virarem um contato só.
 */
export function channelKey(c: ChannelLead, channel: ListChannel): string {
  if (channel === "email") return leadEmail(c);
  const own = personalPhone(c);
  if (channel === "whatsapp") return own || companyPhone(c);
  if (own) return own;
  const company = companyPhone(c);
  return company ? `${company}|${(c.name || "").trim().toLowerCase()}` : "";
}

/** Telefone que vai gravado no contato: o pessoal. No WhatsApp, sem pessoal, vale o da empresa (comportamento de sempre). */
export function phoneToSave(c: ChannelLead, channel: ListChannel): string {
  const own = personalPhone(c);
  return own || (channel === "whatsapp" ? companyPhone(c) : "");
}

export interface ChannelSelection<T> { items: T[]; duplicates: number }

/** Quem entra na lista por este canal, sem repetir; em repetição fica o registro mais completo (quality maior). */
export function selectForChannel<T extends ChannelLead>(leads: readonly T[], channel: ListChannel, quality: (c: T) => number = () => 0): ChannelSelection<T> {
  const byKey = new Map<string, T>();
  let eligible = 0;
  for (const lead of leads) {
    const key = channelKey(lead, channel);
    if (!key) continue;
    eligible++;
    const current = byKey.get(key);
    if (!current || quality(lead) > quality(current)) byKey.set(key, lead);
  }
  return { items: [...byKey.values()], duplicates: eligible - byKey.size };
}

export interface AllChannelsEntry<T> {
  lead: T;
  /** Telefone que vai gravado no contato; "" quando a pessoa só tem e-mail ou o fixo já ficou com outro contato. */
  phone: string;
}
export interface AllChannelsSelection<T> { items: AllChannelsEntry<T>[]; duplicates: number; withPhone: number; withEmail: number }

const CHANNEL_FIELDS = ["phone", "whatsapp_site", "email", "company_phone"] as const;

/**
 * Lista única para todos os canais: entra quem tem telefone próprio, e-mail ou o telefone da empresa, uma vez só.
 * A mesma pessoa repetida (mesmo número ou mesmo e-mail) vira um registro: fica o mais completo e ele herda do
 * outro o dado de canal que lhe falta, para ninguém perder o telefone por ter vindo duas vezes.
 * O fixo da empresa vai para um contato só (o primeiro); os outros decisores da empresa ficam sem telefone próprio.
 */
export function selectForAllChannels<T extends ChannelLead>(leads: readonly T[], quality: (c: T) => number = () => 0): AllChannelsSelection<T> {
  const groups: T[] = [];
  const byPhone = new Map<string, number>();
  const byEmail = new Map<string, number>();
  const byCompany = new Map<string, number>();
  let eligible = 0;
  for (const lead of leads) {
    const own = personalPhone(lead);
    const email = leadEmail(lead);
    const company = companyPhone(lead);
    if (!own && !email && !company) continue;
    eligible++;
    const companyKey = !own && !email ? `${company}|${(lead.name || "").trim().toLowerCase()}` : "";
    let idx = own ? byPhone.get(own) : undefined;
    if (idx === undefined && email) idx = byEmail.get(email);
    if (idx === undefined && companyKey) idx = byCompany.get(companyKey);
    if (idx === undefined) {
      idx = groups.push(lead) - 1;
    } else {
      const current = groups[idx];
      const [winner, loser] = quality(lead) > quality(current) ? [lead, current] : [current, lead];
      const merged = { ...winner };
      for (const f of CHANNEL_FIELDS) if (!(merged[f] || "").trim() && (loser[f] || "").trim()) merged[f] = loser[f];
      groups[idx] = merged;
    }
    const kept = groups[idx];
    const keptOwn = personalPhone(kept);
    const keptEmail = leadEmail(kept);
    if (keptOwn && !byPhone.has(keptOwn)) byPhone.set(keptOwn, idx);
    if (keptEmail && !byEmail.has(keptEmail)) byEmail.set(keptEmail, idx);
    if (companyKey && !byCompany.has(companyKey)) byCompany.set(companyKey, idx);
  }
  const used = new Set(groups.map(personalPhone).filter(Boolean));
  const items = groups.map((lead) => {
    let phone = personalPhone(lead);
    if (!phone) {
      const company = companyPhone(lead);
      if (company && !used.has(company)) { phone = company; used.add(company); }
    }
    return { lead, phone };
  });
  return {
    items,
    duplicates: eligible - groups.length,
    withPhone: items.filter((i) => i.phone).length,
    withEmail: items.filter((i) => leadEmail(i.lead)).length,
  };
}

/** "3 números únicos", "5 e-mails únicos", "4 contatos com telefone", "6 contatos". */
export function channelCountLabel(channel: ListScope, n: number): string {
  if (channel === "todos") return `${n} ${n === 1 ? "contato" : "contatos"}`;
  if (channel === "email") return `${n} ${n === 1 ? "e-mail único" : "e-mails únicos"}`;
  if (channel === "ligacao") return `${n} ${n === 1 ? "contato com telefone" : "contatos com telefone"}`;
  return `${n} ${n === 1 ? "número único" : "números únicos"}`;
}

/** Etiquetas do contato criado pela lista. "whatsapp-validated" só quando a validação rodou de verdade. */
export function channelTags(channel: ListScope, whatsappValidated: boolean): string[] {
  if (channel === "todos") return ["lead-search"];
  if (channel === "email") return ["lead-search", "email"];
  if (channel === "ligacao") return ["lead-search", "ligacao"];
  return whatsappValidated ? ["lead-search", "whatsapp-validated"] : ["lead-search"];
}
