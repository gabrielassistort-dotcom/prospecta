import { uniqueChannel } from "@/lib/realtime";
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { toast } from 'sonner';
import { toastErro } from '@/lib/erros';
import { useEffect } from 'react';
import { ownerClause, sanitizeSearchTerm } from '@/lib/contactFields';

export interface Contact {
  id: string;
  name: string;
  phone: string;
  company: string;
  city: string;
  status: string;
  score: number;
  tags: string[];
  list_id: string | null;
  is_blacklisted: boolean;
  whatsapp_valid: boolean | null;
  source?: string;
  custom_fields?: Json;
  owner_id?: string | null;
  legal_basis?: string;
  first_outbound_at?: string | null;
  first_reply_at?: string | null;
  last_inbound_at?: string | null;
  last_outbound_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UseContactsOptions {
  /** filtra por contacts.source (origem do contato); vazio ou "all" = todas */
  source?: string;
  /** filtro de dono: "all", "mine", "none" ou o id do usuário */
  owner?: string;
  /** usuário logado, para resolver "mine" */
  userId?: string | null;
  /** Filtro por pasta: os ids das listas da pasta. Lista vazia = pasta sem lista, nenhum contato. */
  listIds?: string[] | null;
}

export interface ContactList {
  id: string;
  name: string;
  source: string;
  folder_id?: string | null;
  created_at: string;
  updated_at: string;
  contact_count?: number;
}

// O PostgREST corta em 1.000 linhas sem avisar; por isso a leitura é paginada.
const PAGE = 1000;
export const CONTACTS_MAX_ROWS = 50000;

/** Lê todas as páginas de uma consulta (de 1.000 em 1.000) até CONTACTS_MAX_ROWS. */
export async function readAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = PAGE, maxRows = CONTACTS_MAX_ROWS,
): Promise<{ rows: T[]; isTruncated: boolean }> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    if (from >= maxRows) return { rows, isTruncated: true };
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return { rows, isTruncated: false };
  }
}

export function useContacts(listId?: string | null, options: UseContactsOptions = {}) {
  const queryClient = useQueryClient();
  const sourceFilter = options.source && options.source !== 'all' ? options.source : null;
  const owner = ownerClause(options.owner, options.userId);
  const ownerKey = owner ? (owner.kind === 'null' ? 'none' : owner.id) : null;
  const listIds = !listId && options.listIds ? options.listIds : null;
  const listIdsKey = listIds ? [...listIds].sort().join(',') : null;

  const contactsQuery = useQuery({
    queryKey: sourceFilter || ownerKey || listIdsKey !== null
      ? ['contacts', listId, { source: sourceFilter, owner: ownerKey, lists: listIdsKey }]
      : ['contacts', listId],
    queryFn: async () => {
      if (listIds && listIds.length === 0) return { contacts: [] as Contact[], isTruncated: false };
      const { rows, isTruncated } = await readAllPages((from, to) => {
        let query = supabase
          .from('contacts')
          .select('*')
          // A segunda ordem deixa a paginação estável quando muitos contatos nascem no mesmo instante.
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to);

        if (listId) query = query.eq('list_id', listId);
        if (listIds) query = query.in('list_id', listIds);
        if (sourceFilter) query = query.eq('source', sourceFilter);
        if (owner?.kind === 'null') query = query.is('owner_id', null);
        if (owner?.kind === 'eq') query = query.eq('owner_id', owner.id);
        return query;
      });
      return { contacts: rows as unknown as Contact[], isTruncated };
    },
  });

  const listsQuery = useQuery({
    queryKey: ['contact-lists'],
    queryFn: async () => {
      const { data: lists, error } = await supabase
        .from('contact_lists')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;

      // Contagem por lista, lendo todas as páginas (sem isso, bases com mais de 1.000 contatos contavam a menos).
      const { rows: contacts } = await readAllPages<{ list_id: string | null }>((from, to) =>
        supabase.from('contacts').select('list_id').not('list_id', 'is', null).order('id', { ascending: true }).range(from, to));

      const counts: Record<string, number> = {};
      contacts.forEach((c) => {
        if (c.list_id) counts[c.list_id] = (counts[c.list_id] || 0) + 1;
      });

      return (lists || []).map((l) => ({
        ...l,
        contact_count: counts[l.id] || 0,
      })) as ContactList[];
    },
  });

  // Realtime for contacts and contact_lists
  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("contacts-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" }, () => {
        queryClient.invalidateQueries({ queryKey: ["contacts"] });
        queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "contact_lists" }, () => {
        queryClient.invalidateQueries({ queryKey: ["contact-lists"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const addContact = useMutation({
    mutationFn: async (contact: Omit<Contact, 'id' | 'created_at' | 'updated_at' | 'is_blacklisted' | 'whatsapp_valid'>) => {
      const { data, error } = await supabase.from('contacts').insert(contact).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
      toast.success('Contato adicionado');
    },
    onError: (err: Error) => {
      if (err.message.includes('idx_contacts_phone')) {
        toast.error('Esse telefone já está cadastrado.', { description: 'Busque pelo número e edite o contato que já existe.' });
      } else {
        toastErro('adicionar o contato', err);
      }
    },
  });

  const updateContact = useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Contact> & { id: string }) => {
      const { error } = await supabase.from('contacts').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      toast.success('Contato atualizado');
    },
    onError: (err: Error) => toastErro('salvar o contato', err),
  });

  const deleteContact = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('contacts').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
      toast.success('Contato removido');
    },
    onError: (err: Error) => toastErro('remover o contato', err),
  });

  const addList = useMutation({
    mutationFn: async (list: { name: string; source: string; folder_id?: string | null }) => {
      const { data, error } = await supabase.from('contact_lists').insert(list).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
      toast.success('Lista criada');
    },
    onError: (err: Error) => toastErro('criar a lista', err),
  });

  // Exclui uma ou várias listas de uma vez. Os contatos ficam: só perdem o vínculo com a lista.
  const deleteLists = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!ids.length) return 0;
      const { error: unlinkError } = await supabase.from('contacts').update({ list_id: null }).in('list_id', ids);
      if (unlinkError) throw unlinkError;
      const { error } = await supabase.from('contact_lists').delete().in('id', ids);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (n) => {
      queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      toast.success(n === 1 ? 'Lista excluída' : `${n} listas excluídas`);
    },
    onError: (err: Error) => toastErro('excluir as listas', err),
  });

  const importContacts = useMutation({
    mutationFn: async (contacts: Array<{ name: string; phone: string; company?: string; city?: string; tags?: string[]; list_id?: string; status?: string; custom_fields?: Record<string, string> }>) => {
      const rows = contacts.map(c => ({
        name: c.name || "Sem nome",
        phone: c.phone,
        company: c.company || "",
        city: c.city || "",
        status: c.status || "novo",
        score: 0,
        tags: c.tags || [],
        list_id: c.list_id || null,
        custom_fields: c.custom_fields || {},
      }));

      // Batch insert in chunks of 500
      const BATCH = 500;
      let total = 0;
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        // Upsert por telefone no banco: o índice é parcial (phone <> '') e o PostgREST não o usa no on_conflict.
        const { data, error } = await supabase.rpc('import_contacts', { p_rows: batch });
        if (error) throw error;
        total += data || 0;
      }
      return total;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
      toast.success(`${count} contatos importados`);
    },
    onError: (err: Error) => toastErro('importar os contatos', err),
  });

  return {
    contacts: contactsQuery.data?.contacts ?? [],
    /** true quando a base passou de CONTACTS_MAX_ROWS e a tela mostra só os mais recentes */
    isTruncated: contactsQuery.data?.isTruncated ?? false,
    lists: listsQuery.data ?? [],
    isLoading: contactsQuery.isLoading,
    listsLoading: listsQuery.isLoading,
    addContact,
    updateContact,
    deleteContact,
    addList,
    deleteLists,
    importContacts,
    refetch: contactsQuery.refetch,
  };
}

/** Contato achado pela busca por nome ou telefone (para ligar um negócio a ele). */
export interface ContactMatch {
  id: string;
  name: string;
  phone: string;
  company: string | null;
  company_id: string | null;
}

const CONTACT_SEARCH_LIMIT = 20;
const CONTACT_SEARCH_MIN = 2;

/** Busca no banco por nome ou telefone (só dígitos também casa com o telefone gravado). */
export function useContactSearch(term: string) {
  const clean = sanitizeSearchTerm(term);
  const digits = clean.replace(/\D/g, '');
  return useQuery({
    queryKey: ['contacts', 'search', clean],
    enabled: clean.length >= CONTACT_SEARCH_MIN,
    queryFn: async (): Promise<ContactMatch[]> => {
      const clauses = [`name.ilike.%${clean}%`, `phone.ilike.%${clean}%`];
      if (digits.length >= CONTACT_SEARCH_MIN && digits !== clean) clauses.push(`phone.ilike.%${digits}%`);
      // select * : company_id vem da migration de empresa; sem ela, o contato vem sem empresa e o negócio também.
      const { data, error } = await supabase
        .from('contacts')
        .select('*')
        .or(clauses.join(','))
        .order('name', { ascending: true })
        .limit(CONTACT_SEARCH_LIMIT);
      if (error) throw error;
      return (data ?? []).map((c) => {
        const row = c as unknown as Record<string, unknown>;
        return {
          id: String(row.id),
          name: String(row.name ?? ''),
          phone: String(row.phone ?? ''),
          company: typeof row.company === 'string' ? row.company : null,
          company_id: typeof row.company_id === 'string' ? row.company_id : null,
        };
      });
    },
  });
}
