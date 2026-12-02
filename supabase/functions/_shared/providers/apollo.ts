// Apollo.io API v1. Docs: docs.apollo.io/reference
// Busca (mixed_people/api_search) não gasta crédito, mas o plano free bloqueia a rota.
// E-mail vem do bulk_match com reveal_personal_emails: 1 crédito por e-mail revelado.
// Celular: o mesmo bulk_match vai com reveal_phone_number=true e webhook_url. O Apollo não devolve o número na hora:
// verifica e faz POST na function apollo-phone-webhook minutos depois (8 créditos por pessoa com celular; sem
// celular, não cobra). O telefone geral da empresa (organization.primary_phone) vem na hora e fica em company_phone.
// Docs: docs.apollo.io/reference/bulk-people-enrichment e docs.apollo.io/docs/retrieve-mobile-phone-numbers-for-contacts
import { fetchJson, describeHttpError, normalizePhone, ProviderError, type Person, type TestResult } from "./core.ts";
import { discoveryPart } from "./discovery.ts";
import { apolloEmployeeRange, employeeRanges, industriesOf } from "./icp.ts";
import { apolloIndustryIds } from "./apollo_industries.ts";

const BASE = "https://api.apollo.io/api/v1";
const headers = (key: string) => ({ "x-api-key": key, "Content-Type": "application/json", "Cache-Control": "no-cache" });
const MATCH_BATCH = 10;

export const APOLLO_FREE_PLAN_MESSAGE =
  "Plano free do Apollo: a API de busca está bloqueada. Faça upgrade do plano ou use outra fonte (Apify, People Data Labs, Tavily).";

// Formas mínimas do que lemos do Apollo (o resto do JSON é ignorado).
interface ApolloOrg {
  name?: string; estimated_num_employees?: number; industry?: string; website_url?: string; primary_domain?: string;
  phone?: string | null; primary_phone?: { number?: string | null; sanitized_number?: string | null } | null;
}
interface ApolloPerson {
  id?: string; first_name?: string; last_name?: string; name?: string; title?: string; headline?: string;
  city?: string; state?: string; linkedin_url?: string; seniority?: string; photo_url?: string;
  email?: string | null; email_status?: string | null; personal_emails?: string[] | null; organization?: ApolloOrg | null;
}
interface ApolloConfig {
  query?: string;
  persona?: { titles?: string[]; professions?: string[]; keywords?: string[]; seniority?: string[]; seniorities?: string[]; industries?: unknown[] };
  company?: { names?: string[]; industries?: unknown[]; employee_ranges?: unknown[]; apollo_industry_tag_ids?: unknown[] };
  location?: { country?: string; person_locations?: string[] };
}

export type EmailType = "work" | "personal";

// Provedores de e-mail pessoal: mesmo no campo `email` do Apollo, endereço destes domínios é pessoal.
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.com.br", "outlook.com", "outlook.com.br", "live.com", "msn.com",
  "yahoo.com", "yahoo.com.br", "ymail.com", "icloud.com", "me.com", "mac.com", "bol.com.br", "uol.com.br", "terra.com.br",
  "ig.com.br", "globo.com", "globomail.com", "r7.com", "zipmail.com.br", "protonmail.com", "proton.me", "aol.com", "gmx.com",
]);

export function isFreeMailDomain(email: string): boolean {
  return FREE_MAIL.has(email.split("@")[1]?.trim().toLowerCase() || "");
}

// E-mail de trabalho é o `email` da pessoa no Apollo (o corporativo que ele verifica); personal_emails[0] é pessoal.
// O B2B frio barra o pessoal (_shared/email.ts › personalEmailBlocked lê custom_fields.email_type).
// Sem crédito de e-mail, o Apollo devolve um endereço de enfeite (email_not_unlocked@domain.com) no lugar do real.
export function isLockedApolloEmail(email: string | null | undefined): boolean {
  return /^email_not_unlocked@/i.test(String(email || "").trim());
}

export function apolloEmail(m: ApolloPerson | null | undefined): { email: string; email_type: EmailType | null } {
  const raw = String(m?.email || "").trim();
  const work = isLockedApolloEmail(raw) ? "" : raw;
  if (work) return { email: work, email_type: isFreeMailDomain(work) ? "personal" : "work" };
  const personal = String(m?.personal_emails?.[0] || "").trim();
  return personal ? { email: personal, email_type: "personal" } : { email: "", email_type: null };
}

function apolloError(status: number, body: { error_code?: string } | null): ProviderError {
  if (body?.error_code === "API_INACCESSIBLE") return new ProviderError("apollo", status, APOLLO_FREE_PLAN_MESSAGE);
  return new ProviderError("apollo", status, describeHttpError("Apollo", status, body));
}

export const APOLLO_PLAN_WARNING =
  "Chave válida, mas o seu plano da Apollo não libera a busca pela API. Use outra fonte (Apify, People Data Labs, Tavily) ou faça upgrade.";

// auth/health só prova a chave. O plano free responde 403 API_INACCESSIBLE na busca, por isso a sonda
// de 1 resultado (não gasta crédito): o aluno vê o aviso no "Testar", não numa lista vazia depois.
export async function testApollo(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("apollo", `${BASE}/auth/health`, { headers: headers(key) });
  if (status !== 200) return { ok: false, message: describeHttpError("Apollo", status, body) };
  if (body?.is_logged_in === false) return { ok: false, message: "Chave recusada pelo Apollo. Confira se copiou inteira e se ainda está ativa." };

  const probe = await fetchJson("apollo", `${BASE}/mixed_people/api_search`, {
    method: "POST", headers: headers(key), body: JSON.stringify({ page: 1, per_page: 1 }),
  });
  if (probe.status === 403 || probe.body?.error_code === "API_INACCESSIBLE") {
    return { ok: true, message: APOLLO_PLAN_WARNING, account: { is_logged_in: true, plan_ok: false } };
  }
  const planOk = probe.status === 200;
  return {
    ok: true,
    message: planOk ? "Conectado. A busca pela API está liberada no seu plano." : "Conectado. Não deu para confirmar o plano agora; a busca vai avisar se estiver bloqueada.",
    account: { is_logged_in: body?.is_logged_in ?? null, plan_ok: planOk ? true : null },
  };
}

// Rótulos em português (B2C) e valores do Apollo (B2B) caem no mesmo enum.
const SENIORITY: Record<string, string> = {
  "Estagiário": "intern", "Júnior": "entry", "Pleno": "senior", "Sênior": "senior", "Especialista": "senior",
  "Coordenador": "manager", "Gerente": "manager", "Diretor": "director", "VP": "vp", "C-Level": "c_suite",
  "Fundador/Sócio": "founder", "Dono": "owner", "Sócio": "partner",
};
const APOLLO_SENIORITIES = new Set(["owner", "founder", "c_suite", "partner", "vp", "head", "director", "manager", "senior", "entry", "intern"]);

const UF: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul",
  MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí",
  RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia",
  RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};
const COUNTRY: Record<string, string> = { BR: "Brazil", PT: "Portugal", US: "United States" };

// "SC" vira "Santa Catarina, Brazil"; cidade sem país ganha o país da busca.
export function apolloLocations(config: ApolloConfig | null | undefined): string[] {
  const country = COUNTRY[config?.location?.country || ""] || "Brazil";
  const locs: string[] = config?.location?.person_locations || [];
  if (!locs.length) return [country];
  return [...new Set(locs.map((l) => {
    const t = String(l).trim();
    const state = UF[t.toUpperCase()];
    if (state) return `${state}, ${country}`;
    return t.toLowerCase().includes(country.toLowerCase()) ? t : `${t}, ${country}`;
  }))];
}

export function apolloSearchBody(config: ApolloConfig | null | undefined, perPage: number): Record<string, unknown> {
  const persona = config?.persona || {};
  const body: Record<string, unknown> = { per_page: Math.min(100, Math.max(1, perPage)), page: 1, include_similar_titles: true };
  const titles = [...(persona.titles || []), ...(persona.professions || [])].filter(Boolean);
  if (titles.length) body.person_titles = titles;
  // Setor e porte são filtros nativos da empresa; nome de empresa continua como palavra-chave
  // (a busca de pessoas só filtra empresa por organization_ids).
  // Filtro nativo de setor: organization_industry_tag_ids, com os ids lidos da API (apollo_industries.ts) ou
  // passados na busca. A palavra-chave q_organization_keyword_tags fica sempre (casa o nome em português).
  const industries = industriesOf(config);
  if (industries.length) body.q_organization_keyword_tags = industries.slice(0, 20);
  const industryIds = [...new Set([
    ...(config?.company?.apollo_industry_tag_ids || []).map((v) => String(v).trim()),
    ...apolloIndustryIds(industries),
  ].filter((v) => /^[a-f0-9]{24}$/i.test(v)))];
  if (industryIds.length) body.organization_industry_tag_ids = industryIds.slice(0, 20);
  const ranges = employeeRanges(config);
  if (ranges.length) body.organization_num_employees_ranges = ranges.map(apolloEmployeeRange);
  const kw = [...(persona.keywords || []), ...(config?.company?.names || [])].filter(Boolean);
  if (!titles.length && !kw.length && !industries.length && config?.query) kw.push(config.query);
  if (kw.length) body.q_keywords = [...new Set(kw)].join(" ").slice(0, 300);
  const sen: string[] = [...(persona.seniority || []), ...(persona.seniorities || [])];
  const mapped = [...new Set(sen.map((s) => SENIORITY[s] || String(s).toLowerCase()).filter((s) => APOLLO_SENIORITIES.has(s)))];
  if (mapped.length) body.person_seniorities = mapped;
  body.person_locations = apolloLocations(config);
  return body;
}

// Telefone geral da empresa (recepção). Em pousada e escritório pequeno costuma ser o próprio dono.
export function apolloOrgPhone(org: ApolloOrg | null | undefined): string {
  return normalizePhone(org?.primary_phone?.sanitized_number || org?.primary_phone?.number || org?.phone) || "";
}

// Créditos de celular no Apollo: 8 por pessoa com número (docs da bulk_match). Sem número, 0.
export const APOLLO_PHONE_CREDITS = 8;

export interface ApolloPhoneRequest {
  /** URL pública da apollo-phone-webhook, com ?token=. */
  webhookUrl: string;
  /** Quantas pessoas (as primeiras da busca) recebem o pedido de celular. */
  reveal: number;
}

export function apolloMatchUrl(phone?: { webhookUrl: string } | null): string {
  const q = new URLSearchParams({ reveal_personal_emails: "true" });
  if (phone?.webhookUrl) {
    q.set("reveal_phone_number", "true");
    q.set("webhook_url", phone.webhookUrl);
  }
  return `${BASE}/people/bulk_match?${q}`;
}

// ── Webhook do celular: { status, credits_consumed, people: [{ id, status, phone_numbers: [...] }] } ──
export interface ApolloPhoneNumber {
  raw_number?: string | null; sanitized_number?: string | null; type_cd?: string | null; status_cd?: string | null;
  position?: number | null; dnc_status_cd?: string | null;
}
export interface ApolloPhoneResult { id: string; status: string; phone: string | null; numbers: string[] }

// Celular válido primeiro, depois qualquer número válido, depois o que vier. Número que não vira telefone BR/E.164
// (normalizePhone) é descartado.
export function bestApolloPhone(numbers: ApolloPhoneNumber[] | null | undefined): string | null {
  const list = (numbers || []).map((n) => ({ n, phone: normalizePhone(n?.sanitized_number || n?.raw_number) }))
    .filter((x) => x.phone);
  const valid = (x: { n: ApolloPhoneNumber }) => {
    const st = String(x.n.status_cd || "");
    return !st || (/valid/i.test(st) && !/invalid/i.test(st));
  };
  const mobile = (x: { n: ApolloPhoneNumber }) => /mobile/i.test(String(x.n.type_cd || ""));
  return (list.find((x) => mobile(x) && valid(x)) || list.find(valid) || list[0])?.phone || null;
}

export function parseApolloPhoneWebhook(body: unknown): { people: ApolloPhoneResult[]; credits: number | null } {
  const b = (body && typeof body === "object" ? body : {}) as { people?: unknown; credits_consumed?: unknown };
  const people = (Array.isArray(b.people) ? b.people : []).flatMap((raw): ApolloPhoneResult[] => {
    const p = (raw && typeof raw === "object" ? raw : {}) as { id?: unknown; status?: unknown; phone_numbers?: unknown };
    const id = typeof p.id === "string" ? p.id.trim() : "";
    if (!id) return [];
    const numbers = (Array.isArray(p.phone_numbers) ? p.phone_numbers : []) as ApolloPhoneNumber[];
    const all = [...new Set(numbers.map((n) => normalizePhone(n?.sanitized_number || n?.raw_number)).filter((v): v is string => !!v))];
    return [{ id, status: String(p.status || ""), phone: bestApolloPhone(numbers), numbers: all }];
  });
  const credits = Number(b.credits_consumed);
  return { people, credits: Number.isFinite(credits) && credits >= 0 ? credits : null };
}

// Lead com celular pedido ao Apollo e ainda sem resposta do webhook.
export function apolloPhonePending(c: { custom_fields?: Record<string, unknown> | null } | null | undefined): boolean {
  return (c?.custom_fields?.apollo_phone as { status?: unknown } | undefined)?.status === "pendente";
}

// Quantas pessoas da busca recebem o pedido de celular: nenhuma se a busca desligou o telefone; senão a fração
// de "Enriquecer X% das pessoas" (enrichment.phone_share), arredondada para cima.
// config é o SearchConfig da busca; enrichment vem da tela e do chat e não está no tipo comum.
export function apolloRevealCount(config: object | null | undefined, max: number): number {
  const e = (config as { enrichment?: { phone_waterfall?: unknown; phone_share?: unknown } } | null | undefined)?.enrichment;
  if (e?.phone_waterfall === false || max <= 0) return 0;
  const share = typeof e?.phone_share === "number" && Number.isFinite(e.phone_share) ? Math.min(1, Math.max(0, e.phone_share)) : 1;
  return Math.ceil(max * share);
}

// Texto do relatório da busca sobre o celular do Apollo.
export function apolloPhoneNote(r: Pick<ApolloSearchResult, "phoneRequested" | "phoneError">): string | null {
  if (r.phoneError) return `O Apollo recusou o pedido de celular: ${r.phoneError}`;
  if (r.phoneRequested > 0) {
    const n = r.phoneRequested;
    return `Celular pedido ao Apollo para ${n} ${n === 1 ? "pessoa" : "pessoas"}. Chega em alguns minutos e entra no contato sozinho (8 créditos por celular achado).`;
  }
  return null;
}

// Texto do relatório da busca sobre o e-mail do Apollo: quantos vieram e, se o Apollo recusou, o motivo.
export function apolloEmailNote(r: Pick<ApolloSearchResult, "people" | "emailsFound" | "emailsLocked" | "emailError">): string | null {
  const total = r.people.length;
  if (!total) return null;
  if (r.emailError) {
    return `O Apollo recusou o pedido de e-mail: ${r.emailError} ${r.emailsFound} de ${total} ${total === 1 ? "pessoa veio" : "pessoas vieram"} com e-mail.`;
  }
  const base = `E-mail: ${r.emailsFound} de ${total} ${total === 1 ? "pessoa veio" : "pessoas vieram"} com e-mail do Apollo (1 crédito por e-mail).`;
  return r.emailsLocked > 0
    ? `${base} ${r.emailsLocked} ${r.emailsLocked === 1 ? "veio bloqueado" : "vieram bloqueados"}: o plano do Apollo está sem crédito de e-mail.`
    : base;
}

export interface ApolloSearchResult {
  people: Person[]; credits: number; phoneRequested: number; phoneError?: string;
  // E-mail: quantos vieram, quantos o Apollo devolveu bloqueados (sem crédito) e o motivo quando o bulk_match falhou.
  emailsFound: number; emailsLocked: number; emailError?: string;
}

export async function searchApollo(
  key: string, config: ApolloConfig | null | undefined, maxItems: number, phone?: ApolloPhoneRequest | null,
): Promise<ApolloSearchResult> {
  const { status, body } = await fetchJson("apollo", `${BASE}/mixed_people/api_search`, {
    method: "POST", headers: headers(key), body: JSON.stringify(apolloSearchBody(config, maxItems)),
  });
  if (status !== 200) throw apolloError(status, body);
  const found: ApolloPerson[] = ((body?.people || []) as ApolloPerson[]).slice(0, maxItems);

  // A busca devolve sobrenome ofuscado e sem e-mail; o bulk_match traz o registro completo.
  // As `reveal` primeiras pessoas vão em lotes com o pedido de celular; o resto, só com e-mail.
  const matches = new Map<string, ApolloPerson>();
  const phoneAsked = new Set<string>();
  let phoneError: string | undefined;
  let emailError: string | undefined;
  const ids = found.map((p) => p.id).filter((v): v is string => !!v);
  const reveal = phone?.webhookUrl ? Math.max(0, Math.min(ids.length, Math.floor(phone.reveal))) : 0;
  const batches: Array<{ ids: string[]; withPhone: boolean }> = [];
  for (let i = 0; i < reveal; i += MATCH_BATCH) batches.push({ ids: ids.slice(i, Math.min(i + MATCH_BATCH, reveal)), withPhone: true });
  for (let i = reveal; i < ids.length; i += MATCH_BATCH) batches.push({ ids: ids.slice(i, i + MATCH_BATCH), withPhone: false });
  for (const batch of batches) {
    const body = JSON.stringify({ reveal_personal_emails: true, details: batch.ids.map((id) => ({ id })) });
    let withPhone = batch.withPhone && !phoneError;
    let r = await fetchJson("apollo", apolloMatchUrl(withPhone ? phone : null), { method: "POST", headers: headers(key), body });
    // Plano sem crédito de celular ou webhook recusado: avisa no relatório e refaz o lote só com e-mail.
    if (withPhone && r.status !== 200) {
      phoneError = describeHttpError("Apollo", r.status, r.body);
      console.warn("[apollo] bulk_match com celular:", phoneError);
      withPhone = false;
      r = await fetchJson("apollo", apolloMatchUrl(null), { method: "POST", headers: headers(key), body });
    }
    // Sem crédito ou plano não cobre: fica com o que a busca deu, sem e-mail.
    if (r.status !== 200) {
      emailError = describeHttpError("Apollo", r.status, r.body);
      console.warn("[apollo] bulk_match:", emailError);
      break;
    }
    for (const m of (r.body?.matches || []) as Array<ApolloPerson | null>) {
      if (!m?.id) continue;
      matches.set(m.id, m);
      if (withPhone) phoneAsked.add(m.id);
    }
  }

  let credits = 0;
  let emailsLocked = 0;
  const people = found.map((p): Person => {
    const m = p.id ? matches.get(p.id) : undefined;
    if (isLockedApolloEmail(m?.email)) emailsLocked++;
    const org: ApolloOrg = m?.organization || p.organization || {};
    const { email, email_type } = apolloEmail(m);
    if (email) credits++;
    const companyPhone = apolloOrgPhone(org);
    return {
      name: m?.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || p.first_name || "",
      title: m?.title || p.title || "",
      company: org.name || "",
      city: [m?.city || p.city, m?.state || p.state].filter(Boolean).join(", "),
      email,
      linkedin_url: m?.linkedin_url || p.linkedin_url || "",
      ...(companyPhone ? { company_phone: companyPhone } : {}),
      bio: m?.headline || "",
      _source: "apollo",
      _provider_ref: p.id,
      custom_fields: {
        apollo_id: p.id, seniority: m?.seniority || p.seniority || "", profile_pic: m?.photo_url || "",
        // O celular chega depois pela apollo-phone-webhook, que acha o contato por apollo_id.
        ...(p.id && phoneAsked.has(p.id) ? { apollo_phone: { status: "pendente", requested_at: new Date().toISOString() } } : {}),
        ...(email_type ? { email_type } : {}),
        ...(m?.email_status ? { apollo_email_status: m.email_status } : {}),
        ...(org.estimated_num_employees ? { employees_count: org.estimated_num_employees } : {}),
        ...(org.industry ? { industry: org.industry } : {}),
        ...(org.website_url || org.primary_domain ? { company_website: org.website_url || `https://${org.primary_domain}` } : {}),
        discovery_context: discoveryPart({
          snippet: [m?.headline || m?.title || p.title, org.name].filter(Boolean).join(" · "),
          url: m?.linkedin_url || p.linkedin_url || "",
          group: org.industry || "",
        }),
      },
    };
  }).filter((p) => p.name);
  const phoneRequested = people.filter((p) => (p.custom_fields?.apollo_phone as { status?: string } | undefined)?.status === "pendente").length;
  const emailsFound = people.filter((p) => !!p.email).length;
  return { people, credits, phoneRequested, emailsFound, emailsLocked, ...(phoneError ? { phoneError } : {}), ...(emailError ? { emailError } : {}) };
}
