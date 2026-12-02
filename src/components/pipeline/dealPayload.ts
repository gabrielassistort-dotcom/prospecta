// Corpo do insert em deals pelo "Novo negócio" manual. Com contato escolhido, o negócio fica ligado
// a ele (contact_id) e à empresa dele (company_id), como o negócio criado pela resposta (flow-webhook).
import type { ContactMatch } from "@/hooks/useContacts";

export interface DealForm {
  title: string;
  company: string;
  value: string;
  priority: string;
  stage_id: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  tags: string;
}

export const EMPTY_DEAL_FORM: DealForm = {
  title: "", company: "", value: "", priority: "medium", stage_id: "",
  contact_name: "", contact_phone: "", contact_email: "", tags: "",
};

export interface DealInsert {
  title: string;
  company: string;
  value: number;
  priority: string;
  stage_id: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  tags: string[];
  contact_id: string | null;
  company_id: string | null;
}

export function buildDealPayload(form: DealForm, contact: ContactMatch | null, defaultStageId: string | null): DealInsert {
  return {
    title: form.title.trim(),
    company: form.company,
    value: parseFloat(form.value) || 0,
    priority: form.priority,
    stage_id: form.stage_id || defaultStageId || null,
    contact_name: form.contact_name || null,
    contact_phone: form.contact_phone || null,
    contact_email: form.contact_email || null,
    tags: form.tags ? form.tags.split(",").map((t) => t.trim()).filter(Boolean) : [],
    contact_id: contact?.id ?? null,
    company_id: contact?.company_id ?? null,
  };
}

/** Ao escolher o contato: nome e telefone vêm dele; a empresa só se o campo ainda estiver vazio. */
export function applyContact(form: DealForm, contact: ContactMatch): DealForm {
  return {
    ...form,
    contact_name: contact.name,
    contact_phone: contact.phone,
    company: form.company.trim() ? form.company : contact.company ?? "",
  };
}
