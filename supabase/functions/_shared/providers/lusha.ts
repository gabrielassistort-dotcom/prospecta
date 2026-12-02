// Lusha API v2. Docs: docs.lusha.com/v2
import { fetchJson, describeHttpError, normalizePhone, splitName, ProviderError, type PhoneLookup, type PhoneResult, type TestResult } from "./core.ts";

const BASE = "https://api.lusha.com";
// O nome do header precisa ser exatamente `api_key`.
const headers = (key: string) => ({ api_key: key });

export async function testLusha(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("lusha", `${BASE}/account/usage`, { headers: headers(key) });
  if (status !== 200) return { ok: false, message: describeHttpError("Lusha", status, body) };
  const u = body?.usage || body || {};
  return {
    ok: true,
    message: u.remaining != null ? `Conectado · ${u.remaining} créditos restantes.` : "Conectado.",
    account: { used: u.used, total: u.total, remaining: u.remaining },
  };
}

// Cobra no mínimo 1 crédito por consulta, mesmo sem achar: por isso fica no fim da cascata.
interface LushaPhone { number?: string; phoneType?: string; doNotCall?: boolean }

export async function phoneLusha(key: string, contact: PhoneLookup): Promise<PhoneResult> {
  const params = new URLSearchParams({ filterBy: "phoneNumbers" });
  const company = contact.company || contact.organization_name;
  if (contact.linkedin_url) params.set("linkedinUrl", contact.linkedin_url);
  else if (contact.name && company) {
    const { first, last } = splitName(contact.name);
    if (!last) return { charged: false };
    params.set("firstName", first);
    params.set("lastName", last);
    params.set("companyName", company);
  } else return { charged: false };

  const { status, body } = await fetchJson("lusha", `${BASE}/v2/person?${params}`, { headers: headers(key) });
  if (status === 404) return { charged: true };
  if (status !== 200) throw new ProviderError("lusha", status, describeHttpError("Lusha", status, body));
  const d = body?.contact?.data || {};
  const phones: LushaPhone[] = d.phoneNumbers || [];
  const best = phones.find((p) => p.phoneType === "Mobile" && !p.doNotCall) || phones.find((p) => !p.doNotCall);
  return {
    phone: normalizePhone(best?.number) || undefined,
    email: d.emailAddresses?.[0]?.email || undefined,
    charged: body?.contact?.isCreditCharged !== false,
  };
}
