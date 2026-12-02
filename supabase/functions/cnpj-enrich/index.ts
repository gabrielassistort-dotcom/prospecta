// Completa empresas pelo CNPJ com dados públicos da Receita (BrasilAPI, grátis, sem chave).
// Revisão 27/10/2026, B2. Entrada: CNPJs colados e/ou os CNPJs já achados nos contatos de uma lista.
// Grava em companies (upsert_company) e no contato (custom_fields.receita, decisores, situacao_cadastral,
// company_id). CNPJ colado sem contato vira um contato-geral-de-empresa na lista, com os sócios como decisores.
import { corsHeaders, json, requireUser, serviceClient } from "../_shared/auth.ts";
import { onlyAccessibleContacts, splitAccessibleContacts } from "../_shared/contact_access.ts";
import { fetchCnpj, isValidCnpj, type ReceitaCompany } from "../_shared/providers/brasilapi.ts";

const MAX_CNPJS = 100;
// A BrasilAPI limita por IP: ~3 consultas por segundo.
const PAUSE_MS = 350;
const SCOPE_LIMIT = 500;

type RowStatus = "ok" | "nao_encontrado" | "erro" | "limitado" | "invalido";
interface Row { cnpj: string; status: RowStatus; name?: string; contacts: number; created?: boolean }
interface Body { list_id?: unknown; contact_ids?: unknown; cnpjs?: unknown }
interface ContactRow { id: string; name: string | null; company: string | null; company_id: string | null; list_id: string | null; custom_fields: Record<string, unknown> | null }

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

export function parseCnpjs(raw: unknown): { valid: string[]; invalid: string[] } {
  const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,;]+/) : [];
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const d = digits(it);
    if (!d) continue;
    if (!isValidCnpj(d)) { invalid.push(d); continue; }
    if (!seen.has(d)) { seen.add(d); valid.push(d); }
  }
  return { valid, invalid };
}

const hasReceita = (cf: Record<string, unknown> | null | undefined): boolean =>
  !!String((cf?.receita as { situacao?: unknown } | null | undefined)?.situacao || cf?.situacao_cadastral || "").trim();

function receitaPayload(rf: ReceitaCompany) {
  return {
    razao_social: rf.legal_name, cnae: rf.cnae, cnae_descricao: rf.industry, porte: rf.employees_range, situacao: rf.status,
    uf: rf.state, municipio: rf.city, qsa: rf.qsa, consultado_em: new Date().toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, message: "Use POST." }, 405);

  const db = serviceClient();
  const auth = await requireUser(req, db);
  if (!auth.ok) return json({ ok: false, message: auth.message }, auth.status);

  let body: Body;
  try { body = (await req.json()) as Body; } catch { return json({ ok: false, message: "Corpo inválido." }, 400); }

  const listId = typeof body.list_id === "string" && body.list_id ? body.list_id : null;
  const contactIds = Array.isArray(body.contact_ids) ? body.contact_ids.filter((v): v is string => typeof v === "string").slice(0, SCOPE_LIMIT) : [];
  const pasted = parseCnpjs(body.cnpjs);

  // Contatos no escopo: os selecionados ou a lista inteira (até o teto).
  let contacts: ContactRow[] = [];
  let blocked = 0;
  if (contactIds.length || listId) {
    let q = db.from("contacts").select("id, name, company, company_id, list_id, custom_fields").limit(SCOPE_LIMIT);
    // Quem não é admin só mexe nos próprios leads e nos sem dono (a service role não passa pela RLS).
    const { allowed, denied } = await splitAccessibleContacts(db, auth, contactIds);
    blocked = denied.length;
    q = contactIds.length ? q.in("id", allowed) : onlyAccessibleContacts(q.eq("list_id", listId!), auth);
    const { data, error } = await q;
    if (error) return json({ ok: false, message: `Não li os contatos: ${error.message}` }, 500);
    contacts = (data || []) as ContactRow[];
  }

  const byCnpj = new Map<string, ContactRow[]>();
  for (const c of contacts) {
    const d = digits(c.custom_fields?.cnpj);
    if (!isValidCnpj(d)) continue;
    if (!byCnpj.has(d)) byCnpj.set(d, []);
    byCnpj.get(d)!.push(c);
  }

  // Alvos: colados primeiro; depois os dos contatos que ainda não têm a situação da Receita.
  const targets: string[] = [...pasted.valid];
  for (const [cnpj, rows] of byCnpj) {
    if (targets.includes(cnpj)) continue;
    if (rows.every((r) => hasReceita(r.custom_fields))) continue;
    targets.push(cnpj);
  }
  const capped = targets.slice(0, MAX_CNPJS);
  const rows: Row[] = pasted.invalid.map((cnpj) => ({ cnpj, status: "invalido" as const, contacts: 0 }));

  let limited = false;
  for (let i = 0; i < capped.length; i++) {
    const cnpj = capped[i];
    const linked = byCnpj.get(cnpj) || [];
    if (limited) { rows.push({ cnpj, status: "limitado", contacts: linked.length }); continue; }
    if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));

    const r = await fetchCnpj(cnpj);
    if (!r.ok) {
      if (r.reason === "rate_limited") { limited = true; rows.push({ cnpj, status: "limitado", contacts: linked.length }); continue; }
      rows.push({ cnpj, status: r.reason === "not_found" ? "nao_encontrado" : "erro", contacts: linked.length });
      continue;
    }
    const rf = r.company;
    const first = linked[0];
    const { data: companyId, error: upErr } = await db.rpc("upsert_company", {
      p: {
        name: String(first?.company || "") || rf.name,
        cnpj, website: "", city: rf.city, state: rf.state, industry: rf.industry, employees_range: rf.employees_range,
        phone: rf.phone, email: rf.email, receita: receitaPayload(rf),
      },
    });
    if (upErr) { console.warn("[cnpj-enrich] upsert_company:", upErr.message); rows.push({ cnpj, status: "erro", name: rf.name, contacts: linked.length }); continue; }

    // Contatos que já tinham o CNPJ ganham a Receita, os sócios e o vínculo com a empresa.
    for (const c of linked) {
      const cf = { ...(c.custom_fields || {}) };
      const patch = {
        custom_fields: { ...cf, cnpj, receita: receitaPayload(rf), decisores: rf.qsa, situacao_cadastral: rf.status, email: cf.email || rf.email || undefined },
        company_id: (companyId as string | null) || c.company_id,
        company: c.company || rf.legal_name || rf.name,
        updated_at: new Date().toISOString(),
      };
      const { error } = await db.from("contacts").update(patch).eq("id", c.id);
      if (error) console.warn("[cnpj-enrich] contato:", c.id, error.message);
    }

    // CNPJ colado sem contato: vira o contato-geral-de-empresa na lista (sócios como decisores).
    let created = false;
    if (!linked.length && listId) {
      const { data: up, error: upc } = await db.rpc("upsert_lead_contact", {
        p_name: rf.name || rf.legal_name,
        p_phone: rf.phone || "",
        p_company: rf.legal_name || rf.name,
        p_city: rf.city,
        p_tags: ["cnpj"],
        p_list_id: listId,
        p_custom_fields: { cnpj, email: rf.email || undefined, receita: receitaPayload(rf), decisores: rf.qsa, situacao_cadastral: rf.status, audience: "b2b", contact_kind: "empresa" },
        p_score: 0,
        p_source: "cnpj",
      });
      const res = up as { id?: string; is_new?: boolean; skipped?: boolean } | null;
      if (upc) console.warn("[cnpj-enrich] upsert_lead_contact:", upc.message);
      else if (res?.id) {
        created = !!res.is_new;
        if (companyId) await db.from("contacts").update({ company_id: companyId as string }).eq("id", res.id);
      }
    }
    rows.push({ cnpj, status: "ok", name: rf.name || rf.legal_name, contacts: linked.length, created });
  }

  const summary = { ok: 0, nao_encontrado: 0, erro: 0, limitado: 0, invalido: 0 };
  for (const r of rows) summary[r.status]++;
  const truncated = targets.length > capped.length ? targets.length - capped.length : 0;
  return json({ ok: true, rows, summary, truncated, blocked });
});
