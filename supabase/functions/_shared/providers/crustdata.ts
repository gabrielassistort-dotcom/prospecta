// Crustdata (API versionada 2025-11-01). Docs: docs.crustdata.com
import { fetchJson, describeHttpError, normalizePhone, ProviderError, type Person, type PhoneLookup, type PhoneResult, type SearchConfig, type TestResult } from "./core.ts";
import { discoveryPart } from "./discovery.ts";

const BASE = "https://api.crustdata.com";
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, "x-api-version": "2025-11-01", "Content-Type": "application/json" });

// Só o necessário: sem `fields`, cada resultado custa 0,23 crédito em vez de 0,03.
const SEARCH_FIELDS = [
  "basic_profile.name", "basic_profile.current_title", "basic_profile.headline", "basic_profile.location.city",
  "experience.employment_details.current", "social_handles.professional_network_identifier.profile_url",
];

export async function testCrustdata(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("crustdata", `${BASE}/account/credits`, { headers: headers(key) });
  if (status !== 200) return { ok: false, message: describeHttpError("Crustdata", status, body) };
  const credits = body?.account?.credits;
  return { ok: true, message: credits != null ? `Conectado · ${credits} créditos.` : "Conectado.", account: { credits } };
}

const COUNTRY: Record<string, string> = { BR: "Brazil", PT: "Portugal", US: "United States" };

// Condição do filtro de /person/search: folha (field/type/value) ou grupo (op + conditions).
type CrustCondition = { field: string; type: string; value: string } | { op: "and" | "or"; conditions: CrustCondition[] };

// Contato de /person/contact/enrich: só os campos lidos.
interface CrustContact {
  phone_numbers_info?: { type?: string; country_code?: string; phone_number?: string }[];
  phone_numbers?: string[];
  business_emails?: { email?: string }[];
}

export async function searchCrustdata(key: string, config: SearchConfig, maxItems: number): Promise<{ people: Person[]; results: number }> {
  const conditions: CrustCondition[] = [{ field: "basic_profile.location.country", type: "=", value: COUNTRY[config.location?.country ?? ""] || "Brazil" }];
  const titles: string[] = config.persona?.titles || [];
  if (titles.length) {
    conditions.push({ op: "or", conditions: titles.map((t) => ({ field: "experience.employment_details.current.title", type: "(.)", value: t })) });
  }
  if (config.query) conditions.push({ field: "basic_profile.headline", type: "(.)", value: config.query });
  const cities = config.location?.person_locations;
  if (cities?.length) {
    conditions.push({ op: "or", conditions: cities.map((c: string) => ({ field: "basic_profile.location.city", type: "(.)", value: c })) });
  }

  const people: Person[] = [];
  let cursor: string | null = null;
  do {
    const body: Record<string, unknown> = {
      filters: { op: "and", conditions },
      limit: Math.min(1000, maxItems - people.length),
      sorts: [{ field: "crustdata_person_id", order: "asc" }],
      fields: SEARCH_FIELDS,
    };
    if (cursor) body.cursor = cursor;
    const { status, body: res } = await fetchJson("crustdata", `${BASE}/person/search`, { method: "POST", headers: headers(key), body: JSON.stringify(body) });
    if (status !== 200) throw new ProviderError("crustdata", status, describeHttpError("Crustdata", status, res));
    for (const p of res?.profiles || []) {
      const current = p.experience?.employment_details?.current?.[0] || {};
      people.push({
        name: p.basic_profile?.name || "",
        title: p.basic_profile?.current_title || current.title || "",
        company: current.name || "",
        city: p.basic_profile?.location?.city || "",
        linkedin_url: p.social_handles?.professional_network_identifier?.profile_url || "",
        bio: p.basic_profile?.headline || "",
        _source: "crustdata",
        custom_fields: {
          discovery_context: discoveryPart({
            snippet: p.basic_profile?.headline || p.basic_profile?.current_title || current.title || "",
            url: p.social_handles?.professional_network_identifier?.profile_url || "",
          }),
        },
      });
    }
    cursor = res?.next_cursor || null;
  } while (cursor && people.length < maxItems);
  return { people: people.filter((p) => p.name), results: people.length };
}

// Contato exige LinkedIn e plano Enterprise (403 na chave self-serve). Não cobra quando não acha.
export async function phoneCrustdata(key: string, contact: PhoneLookup): Promise<PhoneResult & { credits: number; unsupported?: boolean }> {
  if (!contact.linkedin_url) return { charged: false, credits: 0 };
  const { status, body } = await fetchJson("crustdata", `${BASE}/person/contact/enrich`, {
    method: "POST", headers: headers(key),
    body: JSON.stringify({ professional_network_profile_urls: [contact.linkedin_url], fields: ["contact.phone_numbers", "contact.business_emails"] }),
  });
  if (status === 403) return { charged: false, credits: 0, unsupported: true };
  if (status !== 200) throw new ProviderError("crustdata", status, describeHttpError("Crustdata", status, body));
  const data: CrustContact = (Array.isArray(body) ? body[0] : body?.[0] || body)?.matches?.[0]?.person_data?.contact || {};
  const info = data.phone_numbers_info || [];
  const mobile = info.find((i) => i.type === "mobile") || info[0];
  const phone = normalizePhone(mobile ? `${mobile.country_code || ""}${mobile.phone_number || ""}` : data.phone_numbers?.[0]) || undefined;
  const email = data.business_emails?.[0]?.email || undefined;
  const credits = (phone ? 2 : 0) + (email ? 1 : 0);
  return { phone, email, charged: credits > 0, credits };
}
