// Gera 3 mensagens de abertura por contato para a abordagem 1 a 1 (WhatsApp ou e-mail).
// Exige usuário logado. Os dados do contato vêm do banco, não do navegador. IA pelo Lovable AI Gateway.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { CONTATO_DE_OUTRA_PESSOA, splitAccessibleContacts } from "../_shared/contact_access.ts";
import { buildOpenerMessages, parseOpeners, type OpenerCompany, type OpenerContact } from "./openers.ts";
import { aiCallCost, logUsage } from "../_shared/usage.ts";
import { openerLabel } from "../_shared/opener_variant.ts";

const AI_GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";
const MODEL = "google/gemini-3-flash-preview";
const MAX_CONTACTS = 25;
const CONCURRENCY = 4;
const AI_TIMEOUT_MS = 45_000;

// A ferramenta força JSON; sem ela o Gemini às vezes pensa demais e devolve texto vazio.
const OPENERS_TOOL = {
  type: "function",
  function: {
    name: "salvar_openers",
    description: "Salva as 3 mensagens de abertura geradas para o contato.",
    parameters: {
      type: "object",
      properties: {
        openers: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 },
      },
      required: ["openers"],
    },
  },
};

// billed: a chamada chegou na IA e foi cobrada (resposta 200); usage é o bloco de tokens que o gateway devolve.
type AiOutcome = { openers: string[]; error?: string; fatal?: { status: number; message: string }; billed?: boolean; usage?: unknown };

async function generateFor(key: string, messages: Array<{ role: string; content: string }>): Promise<AiOutcome> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  try {
    const resp = await fetch(AI_GATEWAY, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1500,
        temperature: 0.8,
        messages,
        tools: [OPENERS_TOOL],
        tool_choice: { type: "function", function: { name: "salvar_openers" } },
      }),
      signal: ctrl.signal,
    });
    if (resp.status === 429) return { openers: [], fatal: { status: 429, message: "Limite de uso da IA atingido. Espere alguns segundos e tente de novo." } };
    if (resp.status === 402) return { openers: [], fatal: { status: 402, message: "Créditos de IA esgotados. Adicione créditos ao workspace." } };
    if (!resp.ok) {
      console.error("[generate-opener] AI error:", resp.status, (await resp.text()).slice(0, 300));
      return { openers: [], error: "A IA não respondeu. Tente de novo." };
    }
    const body = await resp.json();
    const openers = parseOpeners(body);
    const billing = { billed: true, usage: body?.usage };
    return openers.length ? { openers, ...billing } : { openers: [], error: "A IA respondeu vazio. Tente de novo.", ...billing };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { openers: [], error: aborted ? "A IA demorou demais. Tente de novo." : "Falha ao falar com a IA." };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ error: auth.message }, auth.status);

  const key = Deno.env.get("LOVABLE_API_KEY");
  if (!key) return json({ error: "IA não configurada no servidor (LOVABLE_API_KEY)." }, 500);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    body = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch { return json({ error: "Corpo inválido." }, 400); }

  const ids: string[] = Array.isArray(body.contact_ids)
    ? [...new Set<string>(body.contact_ids.filter((v: unknown): v is string => typeof v === "string" && !!v))]
    : [];
  if (!ids.length) return json({ error: "Escolha pelo menos um contato." }, 400);
  if (ids.length > MAX_CONTACTS) return json({ error: `Gere para no máximo ${MAX_CONTACTS} contatos por vez.` }, 400);
  const channel = body.channel === "email" ? "email" : "whatsapp";
  const hint = typeof body.template_hint === "string" ? body.template_hint.trim() : "";
  // "b2b" | "b2c" força o tom; sem isso, vem do público gravado na descoberta e da fonte do contato.
  const mode = body.mode === "b2b" || body.mode === "b2c" ? body.mode : undefined;

  // Lead de outra pessoa do time não entra no prompt (a service role não passa pela RLS).
  const { allowed, denied } = await splitAccessibleContacts(db, auth, ids);
  const { data: contacts, error } = await db
    .from("contacts")
    .select("id, name, company, city, tags, source, custom_fields, company_id, lead_company_id")
    .in("id", allowed);
  if (error) return json({ error: `Erro ao carregar contatos: ${error.message}` }, 500);
  const byId = new Map((contacts || []).map((c) => [c.id, c]));
  const companyOf = await loadCompanies(db, contacts || []);
  const searchHintOf = await loadSearchHints(db, contacts || []);

  // variants[i] é o rótulo da abertura openers[i] (A, B, C): a tela devolve no envio (opener_variant).
  const results: Array<{ contact_id: string; openers: string[]; variants: string[]; error?: string }> = [];
  let fatal: AiOutcome["fatal"];

  // Poucos em paralelo: rápido o bastante sem estourar o limite do gateway. Cada rodada pode levar
  // até 45 s; depois de 90 s não começa outra e devolve quem ficou sem abertura para a tela pedir de novo.
  const started = Date.now();
  const pending: string[] = [];
  for (let i = 0; i < ids.length && !fatal; i += CONCURRENCY) {
    if (Date.now() - started > 90_000) { pending.push(...ids.slice(i)); break; }
    const chunk = ids.slice(i, i + CONCURRENCY);
    const outcomes = await Promise.all(chunk.map(async (id) => {
      if (denied.includes(id)) return { id, out: { openers: [], error: CONTATO_DE_OUTRA_PESSOA } as AiOutcome };
      const c = byId.get(id);
      if (!c) return { id, out: { openers: [], error: "Contato não encontrado." } as AiOutcome };
      // Sem orientação na tela, vale a da busca que trouxe o contato (playbook ou ICP).
      const { messages } = buildOpenerMessages(c as OpenerContact, { channel, hint: hint || searchHintOf(c), mode, company: companyOf(c) });
      return { id, out: await generateFor(key, messages) };
    }));
    for (const { id, out } of outcomes) {
      if (out.billed) {
        const cost = aiCallCost(out.usage);
        await logUsage(db, { provider: "lovable_ai", operation: "generate_opener", units: cost.tokens, hits: out.openers.length ? 1 : 0, est_usd: cost.usd, contact_id: id });
      }
      if (out.fatal) fatal = out.fatal;
      const variants = out.openers.map((_o, i) => openerLabel(i) ?? String(i));
      results.push({ contact_id: id, openers: out.openers, variants, ...(out.error ? { error: out.error } : {}) });
    }
  }

  if (fatal && !results.some((r) => r.openers.length)) return json({ error: fatal.message }, fatal.status);
  return json({ results, ...(pending.length ? { pending } : {}), ...(fatal ? { warning: fatal.message } : {}) });
});

type ContactRow = { company_id?: string | null; lead_company_id?: string | null };
interface CompanyRow { id: string; name: string | null; ai_summary: string | null; industry: string | null; employees_range: string | null }
interface LeadCompanyRow { id: string; name: string | null; ai_summary: string | null; industry: string | null; employees_count: string | null }

// Resumo da empresa: a conta global (companies) primeiro; sem ela, a empresa da busca (lead_companies).
async function loadCompanies(db: ReturnType<typeof serviceClient>, rows: ContactRow[]): Promise<(c: ContactRow) => OpenerCompany | null> {
  const globalIds = [...new Set(rows.map((r) => r.company_id).filter((v): v is string => !!v))];
  const leadIds = [...new Set(rows.map((r) => r.lead_company_id).filter((v): v is string => !!v))];
  const [g, l] = await Promise.all([
    globalIds.length ? db.from("companies").select("id, name, ai_summary, industry, employees_range").in("id", globalIds) : Promise.resolve({ data: [] }),
    leadIds.length ? db.from("lead_companies").select("id, name, ai_summary, industry, employees_count").in("id", leadIds) : Promise.resolve({ data: [] }),
  ]);
  const globals = new Map(((g as { data: CompanyRow[] | null }).data || []).map((r) => [r.id, r]));
  const leads = new Map(((l as { data: LeadCompanyRow[] | null }).data || []).map((r) => [r.id, r]));
  return (c) => {
    const gc = c.company_id ? globals.get(c.company_id) : null;
    const lc = c.lead_company_id ? leads.get(c.lead_company_id) : null;
    if (!gc && !lc) return null;
    return {
      name: gc?.name || lc?.name || null,
      ai_summary: gc?.ai_summary || lc?.ai_summary || null,
      industry: gc?.industry || lc?.industry || null,
      employees_range: gc?.employees_range || lc?.employees_count || null,
    };
  };
}

// config.opener_hint da busca de origem (custom_fields.source_search_id).
async function loadSearchHints(db: ReturnType<typeof serviceClient>, rows: Array<{ custom_fields?: unknown }>): Promise<(c: { custom_fields?: unknown }) => string> {
  const sid = (c: { custom_fields?: unknown }) => {
    const v = (c.custom_fields as Record<string, unknown> | null)?.source_search_id;
    return typeof v === "string" ? v : "";
  };
  const ids = [...new Set(rows.map(sid).filter(Boolean))];
  if (!ids.length) return () => "";
  const { data } = await db.from("lead_searches").select("id, config").in("id", ids);
  const hints = new Map((data || []).map((r: { id: string; config: unknown }) => {
    const h = (r.config as Record<string, unknown> | null)?.opener_hint;
    return [r.id, typeof h === "string" ? h : ""];
  }));
  return (c) => hints.get(sid(c)) || "";
}
