import { snippetKindOf } from "../_shared/providers/discovery.ts";

// Variáveis do modelo da campanha que vêm do contato: funções puras para testar.
// {{cargo}}, {{gatilho}} e {{resumo_empresa}} sempre existem (vazias quando o contato não tem),
// para nunca sair "{{gatilho}}" literal no WhatsApp de ninguém.

export const CONTACT_TEMPLATE_KEYS = ["cargo", "gatilho", "resumo_empresa"] as const;

export interface TemplateContact {
  name?: string | null;
  company?: string | null;
  city?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

// Trecho da descoberta que fez a pessoa virar lead. Só post ou comentário dela é citável: bio e texto que nós
// montamos ("Perfil que o Instagram relaciona a @x") nunca viram "vi que você disse".
export function triggerSnippet(cf: Record<string, unknown> | null | undefined): string {
  const dc = cf?.discovery_context;
  if (!dc || typeof dc !== "object" || Array.isArray(dc)) return "";
  const ctx = dc as Record<string, unknown>;
  const kind = snippetKindOf(ctx);
  return kind === "post" || kind === "comentario" ? str(ctx.snippet) : "";
}

// "Sem nome" é o que o cadastro grava quando não sabe o nome: na mensagem vale como vazio.
const realName = (v: unknown): string => (/^sem nome$/i.test(str(v)) ? "" : str(v));

export function contactTemplateVars(contact: TemplateContact | null | undefined, companySummary?: string | null): Record<string, string> {
  const cf = contact?.custom_fields ?? {};
  return {
    cargo: str(cf.title) || str(cf.cargo) || str(cf.job_title),
    gatilho: triggerSnippet(cf),
    resumo_empresa: str(companySummary),
    ...(contact ? { nome: realName(contact.name), empresa: str(contact.company), cidade: str(contact.city) } : {}),
  };
}

// O que veio do destinatário (CSV ou mapeamento da tela) vale mais; o contato só preenche o que faltou.
export function mergeTemplateVars(
  recipientVars: Record<string, unknown> | null | undefined,
  contactVars: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CONTACT_TEMPLATE_KEYS) out[key] = "";
  for (const [k, v] of Object.entries(contactVars)) if (v) out[k] = v;
  for (const [k, v] of Object.entries(recipientVars ?? {})) {
    const s = k === "nome" || k === "name" ? realName(v) : str(v);
    if (s || !(k in out)) out[k] = s;
  }
  return out;
}
