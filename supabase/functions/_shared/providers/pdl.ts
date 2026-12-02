// People Data Labs v5. Docs: docs.peopledatalabs.com
import { fetchJson, describeHttpError, normalizePhone, ProviderError, type Person, type PhoneLookup, type PhoneResult, type SearchConfig, type TestResult } from "./core.ts";
import { discoveryPart } from "./discovery.ts";

const BASE = "https://api.peopledatalabs.com/v5";
const headers = (key: string) => ({ "X-Api-Key": key });

// Autocomplete é grátis para toda chave ativa.
export async function testPdl(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("pdl", `${BASE}/autocomplete?field=title&text=diretor&size=1`, { headers: headers(key) });
  if (status !== 200) return { ok: false, message: describeHttpError("People Data Labs", status, body) };
  return { ok: true, message: "Conectado." };
}

// `required=mobile_phone`: só cobra o registro quando ele vem com celular.
export async function phonePdl(key: string, contact: PhoneLookup): Promise<PhoneResult> {
  const params = new URLSearchParams({ required: "mobile_phone", min_likelihood: "6", titlecase: "false" });
  const company = contact.company || contact.organization_name;
  if (contact.linkedin_url) params.set("profile", contact.linkedin_url);
  else if (contact.email) params.set("email", contact.email);
  else if (contact.name && company) {
    params.set("name", contact.name);
    params.set("company", company);
    if (contact.city) params.set("locality", contact.city);
  } else return { charged: false };

  const { status, body } = await fetchJson("pdl", `${BASE}/person/enrich?${params}`, { headers: headers(key) });
  if (status === 404) return { charged: false };
  if (status !== 200) throw new ProviderError("pdl", status, describeHttpError("People Data Labs", status, body));
  const d = body?.data || {};
  const raw = typeof d.mobile_phone === "string" ? d.mobile_phone : d.phone_numbers?.[0];
  return { phone: normalizePhone(raw) || undefined, email: d.work_email || undefined, charged: true };
}

// ── Busca de pessoas (person/search com SQL). Cobra 1 registro por pessoa devolvida. ──

// Sinônimos em português: o job_title da PDL vem como a pessoa escreveu.
const BR_SYNONYMS: Record<string, string[]> = {
  dentista: ["dentista", "cirurgiao dentista", "odontologa", "odontologista"],
  nutricionista: ["nutricionista", "nutrologa"],
  "personal trainer": ["personal trainer", "educador fisico", "preparador fisico"],
  advogado: ["advogado", "advogada", "jurista"],
  psicologo: ["psicologo", "psicologa", "terapeuta"],
  medico: ["medico", "medica", "physician"],
  engenheiro: ["engenheiro", "engineer"],
  "engenheiro de energia": ["engenheiro de energia", "energy engineer", "engenheiro eletrico", "electrical engineer"],
};

const deaccent = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function expandProfessions(profs: string[]): string[] {
  const out: string[] = [];
  for (const p of profs) {
    const k = deaccent(p);
    out.push(p);
    for (const [key, syns] of Object.entries(BR_SYNONYMS)) {
      if (k.includes(key) || key.includes(k)) { out.push(...syns); break; }
    }
  }
  return [...new Set(out.map((p) => p.toLowerCase()))];
}

const MAX_SQL_VALUE = 80;
const MAX_SQL_VALUES = 15;
// Valor vindo do usuário dentro de aspas simples: dobra a aspa (padrão SQL), tira controle,
// barra invertida e curinga do LIKE, e corta o tamanho. Sem isso, "x' OR '1'='1" vira consulta.
export function sqlLiteral(raw: unknown): string {
  return String(raw ?? "")
    // eslint-disable-next-line no-control-regex -- de propósito: tira caractere de controle do valor que vai para o SQL.
    .replace(/[\u0000-\u001f\\%]/g, "")
    .trim()
    .slice(0, MAX_SQL_VALUE)
    .replace(/'/g, "''");
}

const PDL_COUNTRY: Record<string, string> = { BR: "brazil", PT: "portugal", US: "united states" };

export function pdlSearchSql(config: SearchConfig | null | undefined): string {
  const country = PDL_COUNTRY[config?.location?.country ?? ""] || "brazil";
  const profs = expandProfessions([...(config?.persona?.titles || []), ...(config?.persona?.professions || [])].filter(Boolean))
    .map(sqlLiteral).filter(Boolean).slice(0, MAX_SQL_VALUES);
  const locs = (config?.location?.person_locations || []).map((l: string) => sqlLiteral(String(l).toLowerCase()))
    .filter(Boolean).slice(0, MAX_SQL_VALUES);
  let sql = `SELECT * FROM person WHERE location_country='${country}'`;
  if (profs.length) sql += ` AND (${profs.map((p: string) => `job_title='${p}'`).join(" OR ")})`;
  if (locs.length) sql += ` AND (${locs.map((l: string) => `location_name LIKE '%${l}%'`).join(" OR ")})`;
  return sql;
}

// Plano sem acesso a contato devolve `true` no lugar do número: só aceita texto.
const str = (v: unknown): string => (typeof v === "string" ? v : "");

// Registro de person/search: os campos de contato podem vir `true` (plano sem acesso), por isso unknown + str().
export interface PdlPerson {
  id?: unknown; full_name?: unknown; job_title?: unknown; job_company_name?: unknown; location_name?: unknown;
  mobile_phone?: unknown; phone_numbers?: unknown[]; recommended_personal_email?: unknown; personal_emails?: unknown[];
  work_email?: unknown; linkedin_url?: unknown; facebook_url?: unknown; twitter_url?: unknown; summary?: unknown;
  sex?: unknown; industry?: unknown; skills?: string[]; interests?: string[];
  [k: string]: unknown;
}

const linkedinOf = (p: PdlPerson): string => {
  const li = str(p.linkedin_url);
  return li ? (li.startsWith("http") ? li : `https://${li}`) : "";
};

export function mapPdlSearch(data: PdlPerson[]): Person[] {
  return data.map((p) => ({
    name: str(p.full_name),
    title: str(p.job_title),
    company: str(p.job_company_name),
    city: str(p.location_name),
    phone: str(p.mobile_phone) || str(p.phone_numbers?.[0]),
    email: str(p.recommended_personal_email) || str(p.personal_emails?.[0]) || str(p.work_email),
    linkedin_url: linkedinOf(p),
    facebook: str(p.facebook_url),
    bio: str(p.summary).slice(0, 500),
    _source: "pdl_search",
    _provider_ref: str(p.id),
    custom_fields: {
      gender: str(p.sex),
      twitter: str(p.twitter_url),
      skills: (p.skills || []).slice(0, 10).join(", "),
      interests: (p.interests || []).slice(0, 10).join(", "),
      discovery_context: discoveryPart({
        snippet: [str(p.job_title), str(p.job_company_name), str(p.summary)].filter(Boolean).join(" · "),
        url: linkedinOf(p),
        group: str(p.industry),
      }),
    },
  })).filter((p) => p.name);
}

export async function searchPdl(key: string, config: SearchConfig, maxItems: number): Promise<{ people: Person[]; records: number }> {
  const size = Math.min(100, Math.max(1, maxItems));
  const { status, body } = await fetchJson("pdl", `${BASE}/person/search`, {
    method: "POST", headers: { ...headers(key), "Content-Type": "application/json" },
    body: JSON.stringify({ sql: pdlSearchSql(config), size, titlecase: true }),
  });
  if (status === 404) return { people: [], records: 0 };
  if (status !== 200) throw new ProviderError("pdl", status, describeHttpError("People Data Labs", status, body));
  const data: PdlPerson[] = Array.isArray(body?.data) ? body.data : [];
  return { people: mapPdlSearch(data), records: data.length };
}
