import React, { useState, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Send, Loader2, AlertTriangle, Users, FileSpreadsheet, Check, Lock, Type, Mic, Image, Link2, GitBranch, Smartphone, Repeat, Scale, Shuffle, UserX } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import CsvUploader from './CsvUploader';
import WhatsAppPhonePreview from '@/components/messages/WhatsAppPhonePreview';
import { BrandIcon } from '@/components/brand/brand-icon';
import { useWhatsAppInstances, isOfficialProvider } from '@/hooks/useWhatsAppInstances';
import { useBroadcasts, CreateCampaignInput, BroadcastCampaign } from '@/hooks/useBroadcasts';
import { useContacts, Contact, ContactList } from '@/hooks/useContacts';
import { useDispatchProfiles } from '@/hooks/useDispatchProfiles';
import { useMessageTemplates, MessageTemplate } from '@/hooks/useMessageTemplates';
import { useFlows } from '@/hooks/useFlows';
import { useVoiceProfiles } from '@/hooks/useVoiceProfiles';
import { normalizeBrazilianPhone } from '@/lib/phoneUtils';
import { cn } from '@/lib/utils';
import { asRecord, cfString, LEGAL_BASES, type LegalBasis } from '@/lib/contactFields';
import { SendRiskNotice } from '@/components/instances/SendRiskNotice';
import { BLOCK_REASON_LABEL, blockedSummary, phoneVariants, splitByCompliance, type BlockReason } from '@/components/mensagens/sendCompliance';
import { fetchSuppressedPhones } from '@/components/mensagens/suppression';
import MetaTemplateStep, { type ApprovedTemplate } from './MetaTemplateStep';
import { paramsReady } from '@/lib/metaTemplates';
import { WHATSAPP_OFICIAL_VISIVEL } from '@/lib/modules';
import { supabase } from '@/integrations/supabase/client';
import { explicarErro } from '@/lib/erros';

// Variáveis que o servidor preenche pelo contato no envio ({{cargo}}, {{gatilho}}, {{resumo_empresa}}).
const SERVER_FIELDS = ['cargo', 'gatilho', 'resumo_empresa'] as const;
const CONTACT_FIELDS = ['nome', 'empresa', 'cidade', ...SERVER_FIELDS];
const FIELD_HINT: Record<string, string> = {
  cargo: 'cargo do contato',
  gatilho: 'trecho do post ou comentário que trouxe o lead',
  resumo_empresa: 'resumo da empresa feito pela IA',
};

type Recipient = { phone_number: string; variables: Record<string, unknown>; contact_id: string | null };

// Quantos aparecem na lista de barrados antes de "e mais N".
const BLOCKED_PREVIEW = 6;

// Hash curto da lista de números, para a consulta da supressão não usar a lista inteira como chave.
function phonesKey(phones: string[]): string {
  let h = 5381;
  for (const p of phones) for (let i = 0; i < p.length; i++) h = ((h << 5) + h + p.charCodeAt(i)) | 0;
  return `${phones.length}:${h}`;
}

function contactFieldValue(c: Contact, field: string): string {
  const cf = asRecord(c.custom_fields);
  switch (field) {
    case 'nome': return /^sem nome$/i.test((c.name || '').trim()) ? '' : c.name;
    case 'empresa': return c.company || '';
    case 'cidade': return c.city || '';
    case 'cargo': return cfString(cf, 'title');
    case 'gatilho': {
      // Só o que a pessoa escreveu (post ou comentário) vira gatilho; bio e texto montado por nós, não.
      const dc = asRecord(cf.discovery_context as never);
      const kind = typeof dc.snippet_kind === 'string' ? dc.snippet_kind
        : ['facebook_groups', 'twitter'].includes(String(dc.source)) ? 'post'
        : dc.source === 'instagram_comments' ? 'comentario' : '';
      return (kind === 'post' || kind === 'comentario') && typeof dc.snippet === 'string' ? dc.snippet : '';
    }
    default: return '';
  }
}

// {{x}} ligado a cargo/gatilho/resumo_empresa vira a variável do servidor no modelo, que preenche pelo contato.
function rewriteServerVars(template: string, mapping: Record<string, string>): string {
  let out = template;
  for (const [templateVar, field] of Object.entries(mapping)) {
    if ((SERVER_FIELDS as readonly string[]).includes(field) && templateVar !== field) {
      out = out.split(`{{${templateVar}}}`).join(`{{${field}}}`);
    }
  }
  return out;
}

interface CampaignWizardProps { onClose: () => void; onCampaignCreated: (campaign: BroadcastCampaign) => void; }

type SourceType = 'contacts' | 'csv';

const CampaignWizard: React.FC<CampaignWizardProps> = ({ onClose, onCampaignCreated }) => {
  // Source selection
  const [sourceType, setSourceType] = useState<SourceType | null>(null);

  // CSV state
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [customFields, setCustomFields] = useState<string[]>([]);
  const [newFieldName, setNewFieldName] = useState('');

  // Contacts/lists selection state
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [contactSearch, setContactSearch] = useState('');

  // Common state
  const [step, setStep] = useState(0);
  const [campaignName, setCampaignName] = useState('');
  const [template, setTemplate] = useState('');
  const [instanceId, setInstanceId] = useState('');
  const [selectedInstanceIds, setSelectedInstanceIds] = useState<string[]>([]);
  const [rotationStrategy, setRotationStrategy] = useState('single');
  const [speedProfile, setSpeedProfile] = useState<string>('');
  const [delayMin, setDelayMin] = useState(25);
  const [delayMax, setDelayMax] = useState(45);
  const [batchSize, setBatchSize] = useState(20);
  const [delayBetweenBatches, setDelayBetweenBatches] = useState(10);
  const [delayBetweenBatchesMax, setDelayBetweenBatchesMax] = useState(15);
  const [templateTypeFilter, setTemplateTypeFilter] = useState<string>('text');
  const [selectedMessageType, setSelectedMessageType] = useState<string>('text');
  const [selectedVoiceProfileId, setSelectedVoiceProfileId] = useState<string>('');
  const [variableMapping, setVariableMapping] = useState<Record<string, string>>({});
  const [selectedMediaUrls, setSelectedMediaUrls] = useState<string[]>([]);
  const [selectedMediaRotationMode, setSelectedMediaRotationMode] = useState<string>('random');
  const [selectedFlowId, setSelectedFlowId] = useState<string>('');
  const [legalBasis, setLegalBasis] = useState<LegalBasis | ''>('');
  // Canal: número da Evolution (texto livre, mídia, áudio) ou número oficial da Meta (só modelo aprovado).
  const [channel, setChannel] = useState<'evolution' | 'meta'>('evolution');
  const [metaTemplateId, setMetaTemplateId] = useState('');
  const [metaParams, setMetaParams] = useState<string[]>([]);

  const { instances } = useWhatsAppInstances();
  const { createCampaign, startCampaign } = useBroadcasts();
  const { contacts: allContacts, lists } = useContacts();
  const { profiles } = useDispatchProfiles();
  const { templates: savedTemplates } = useMessageTemplates();
  const { profiles: voiceProfiles } = useVoiceProfiles();
  const { data: flows = [] } = useFlows();
  const activeFlows = flows.filter(f => f.status === 'active' || f.status === 'draft');
  const connectedInstances = instances.filter(i => i.status === 'connected');
  // Número oficial: pela Zernio sempre que houver um conectado; direto na Meta só com WHATSAPP_OFICIAL_VISIVEL.
  // Sem nenhum, o "Enviar por" não aparece e a campanha é só Evolution.
  const officialInstance = connectedInstances.find(i => i.provider_type === 'zernio')
    ?? (WHATSAPP_OFICIAL_VISIVEL ? connectedInstances.find(i => i.provider_type === 'official') : undefined);
  const officialViaZernio = officialInstance?.provider_type === 'zernio';
  const evolutionInstances = connectedInstances.filter(i => !isOfficialProvider(i.provider_type));
  // O número oficial só envia campanha com modelo aprovado; com a Evolution, ele nem aparece na lista.
  const instanceOptions = channel === 'meta' ? (officialInstance ? [officialInstance] : []) : evolutionInstances;
  const { data: approvedTemplates = [] } = useQuery({
    queryKey: ['meta-templates', 'approved'],
    enabled: !!officialInstance,
    queryFn: async (): Promise<ApprovedTemplate[]> => {
      const { data, error } = await supabase.from('meta_templates')
        .select('id, name, language, category, body_text, variable_count').eq('status', 'APPROVED').order('name');
      if (error) throw error;
      return data ?? [];
    },
  });
  const selectedMetaTemplate = approvedTemplates.find(t => t.id === metaTemplateId);
  const chooseChannel = (next: 'evolution' | 'meta') => {
    setChannel(next);
    setRotationStrategy('single');
    setSelectedInstanceIds([]);
    setInstanceId(next === 'meta' && officialInstance ? officialInstance.id : '');
  };

  // Contato por número (com e sem o 9º dígito): o CSV também cai na regra do contato e leva o contact_id.
  const contactByPhone = useMemo(() => {
    const map = new Map<string, Contact>();
    for (const c of allContacts) for (const v of phoneVariants(c.phone)) if (!map.has(v)) map.set(v, c);
    return map;
  }, [allContacts]);
  const contactById = useMemo(() => new Map(allContacts.map(c => [c.id, c])), [allContacts]);

  const handleCsvParsed = useCallback((h: string[], r: string[][]) => { setHeaders(h); setRows(r); }, []);

  // Steps depend on source type
  const getSteps = () => {
    if (sourceType === 'csv') return ['Origem', 'Upload CSV', 'Mapear colunas', 'Mensagem', 'Configurar e enviar'];
    if (sourceType === 'contacts') return ['Origem', 'Selecionar contatos', 'Mensagem', 'Configurar e enviar'];
    return ['Origem'];
  };
  const STEPS = getSteps();

  // Get selected contacts for contacts source
  const getSelectedContacts = (): Contact[] => {
    const fromLists = allContacts.filter(c => c.list_id && selectedListIds.includes(c.list_id));
    const fromIndividual = allContacts.filter(c => selectedContactIds.includes(c.id));
    const map = new Map<string, Contact>();
    [...fromLists, ...fromIndividual].forEach(c => map.set(c.id, c));
    return Array.from(map.values());
  };

  const filteredContacts = allContacts.filter(c =>
    c.name.toLowerCase().includes(contactSearch.toLowerCase()) ||
    c.phone.includes(contactSearch) ||
    c.company.toLowerCase().includes(contactSearch.toLowerCase())
  );

  const toggleList = (listId: string) => {
    setSelectedListIds(prev => prev.includes(listId) ? prev.filter(id => id !== listId) : [...prev, listId]);
  };

  const toggleContact = (contactId: string) => {
    setSelectedContactIds(prev => prev.includes(contactId) ? prev.filter(id => id !== contactId) : [...prev, contactId]);
  };

  const selectAllFiltered = () => {
    const ids = filteredContacts.map(c => c.id);
    setSelectedContactIds(prev => {
      const allSelected = ids.every(id => prev.includes(id));
      if (allSelected) return prev.filter(id => !ids.includes(id));
      return [...new Set([...prev, ...ids])];
    });
  };

  // Build recipients from either source
  const buildRecipients = (): Recipient[] => {
    if (sourceType === 'csv') {
      const phoneIdx = headers.indexOf(mapping.phone || '');
      if (phoneIdx < 0) return [];
      return rows.map(row => {
        const variables: Record<string, unknown> = {};
        // Use variableMapping to build recipient variables from template vars
        for (const [templateVar, csvColumn] of Object.entries(variableMapping)) {
          const idx = headers.indexOf(csvColumn);
          if (idx >= 0) variables[templateVar] = row[idx];
        }
        // Also include legacy column mapping for non-phone fields
        for (const [field, column] of Object.entries(mapping)) {
          if (field === 'phone') continue;
          if (variables[field]) continue; // variableMapping takes precedence
          const idx = headers.indexOf(column);
          if (idx >= 0) variables[field] = row[idx];
        }
        const raw = row[phoneIdx] || '';
        const normalized = normalizeBrazilianPhone(raw);
        const phone = normalized || raw.replace(/\D/g, '');
        const match = phoneVariants(phone).map(v => contactByPhone.get(v)).find(Boolean);
        return { phone_number: phone, variables, contact_id: match?.id ?? null };
      }).filter(r => r.phone_number.length >= 10);
    } else {
      const selected = getSelectedContacts();
      return selected.map(c => {
        const variables: Record<string, unknown> = {};
        for (const [templateVar, contactField] of Object.entries(variableMapping)) {
          // cargo, gatilho e resumo_empresa o servidor preenche no envio (o modelo é reescrito no submit).
          if ((SERVER_FIELDS as readonly string[]).includes(contactField)) continue;
          variables[templateVar] = CONTACT_FIELDS.includes(contactField) ? contactFieldValue(c, contactField) : contactField;
        }
        return {
          phone_number: normalizeBrazilianPhone(c.phone) || c.phone.replace(/\D/g, ''),
          variables,
          contact_id: c.id,
        };
      }).filter(r => r.phone_number.length >= 10);
    }
  };

  const getPreviewData = (): Record<string, unknown> | null => {
    if (sourceType === 'contacts') {
      const selected = getSelectedContacts();
      if (selected.length) return { nome: selected[0].name, empresa: selected[0].company, cidade: selected[0].city };
      return null;
    }
    if (!rows.length || !headers.length) return null;
    const preview: Record<string, unknown> = {};
    for (const [field, column] of Object.entries(mapping)) {
      if (field === 'phone') continue;
      const idx = headers.indexOf(column);
      if (idx >= 0) preview[field] = rows[0][idx];
    }
    return preview;
  };

  const messageReady = () => (channel === 'meta'
    ? !!selectedMetaTemplate && paramsReady(selectedMetaTemplate.variable_count, metaParams)
    : template.trim().length > 0);

  const canAdvance = () => {
    if (step === 0) return !!sourceType;
    if (sourceType === 'csv') {
      if (step === 1) return headers.length > 0 && rows.length > 0;
      if (step === 2) return !!mapping.phone;
      if (step === 3) return messageReady();
      if (step === 4) return !!campaignName.trim();
    } else {
      if (step === 1) return getSelectedContacts().length > 0;
      if (step === 2) return messageReady();
      if (step === 3) return !!campaignName.trim();
    }
    return false;
  };

  const addCustomField = () => {
    const name = newFieldName.trim().toLowerCase().replace(/\s+/g, '_');
    if (!name || customFields.includes(name)) return;
    setCustomFields([...customFields, name]);
    setNewFieldName('');
  };

  const handleSubmit = async () => {
    // Quem pediu para sair, está bloqueado ou na supressão nem entra na campanha.
    const recipients = compliance.allowed;
    if (!recipients.length) return;

    const effectiveCustomFields = sourceType === 'contacts' ? CONTACT_FIELDS : customFields;
    const effectiveMapping = sourceType === 'contacts' ? { phone: 'phone', nome: 'nome', empresa: 'empresa', cidade: 'cidade' } : mapping;

    const viaMeta = channel === 'meta' && !!selectedMetaTemplate;
    const effectiveInstanceId = viaMeta ? officialInstance?.id ?? '' : rotationStrategy === 'single' ? instanceId : selectedInstanceIds[0] || '';

    const input: CreateCampaignInput = {
      name: campaignName,
      // Pelo número oficial o texto é o do modelo (fica na campanha só para leitura); o envio usa o modelo e as variáveis.
      message_template: viaMeta ? selectedMetaTemplate.body_text || selectedMetaTemplate.name : rewriteServerVars(template, variableMapping),
      message_type: viaMeta ? 'text' : selectedMessageType,
      meta_template_id: viaMeta ? selectedMetaTemplate.id : null,
      meta_template_params: viaMeta ? metaParams.slice(0, selectedMetaTemplate.variable_count) : [],
      media_url: !viaMeta && selectedMediaUrls.length > 0 ? selectedMediaUrls[0] : undefined,
      media_urls: viaMeta ? [] : selectedMediaUrls,
      media_rotation_mode: selectedMediaRotationMode,
      instance_id: effectiveInstanceId || undefined,
      delay_min_ms: delayMin * 1000, delay_max_ms: delayMax * 1000,
      batch_size: batchSize, delay_between_batches: delayBetweenBatches * 60, delay_between_batches_max: delayBetweenBatchesMax * 60,
      column_mapping: effectiveMapping, custom_fields: effectiveCustomFields, recipients,
      rotation_strategy: rotationStrategy,
      instance_ids: rotationStrategy !== 'single' ? selectedInstanceIds : [],
      voice_profile_id: selectedMessageType === 'audio' && selectedVoiceProfileId ? selectedVoiceProfileId : undefined,
      flow_id: selectedFlowId || undefined,
      legal_basis: legalBasis || null,
    };
    try {
      const campaign = await createCampaign.mutateAsync(input);
      const hasInstance = effectiveInstanceId || selectedInstanceIds.length > 0;
      if (hasInstance) await startCampaign.mutateAsync(campaign.id);
      onCampaignCreated(campaign);
    } catch {
      // O onError das mutações já mostra o toast; aqui só evita a rejeição não tratada.
    }
  };

  const isSubmitting = createCampaign.isPending || startCampaign.isPending;
  const isLastStep = step === STEPS.length - 1;
  const recipients = isLastStep ? buildRecipients() : [];
  const selectedContacts = sourceType === 'contacts' ? getSelectedContacts() : [];
  const csvWithoutContact = sourceType === 'csv' ? recipients.filter(r => !r.contact_id).length : 0;

  // Supressão por número (opt-out, bounce, bloqueio), conferida antes de criar.
  const recipientPhones = recipients.map(r => r.phone_number);
  const suppressionQuery = useQuery({
    queryKey: ['campaign-suppression', phonesKey(recipientPhones)],
    enabled: isLastStep && recipientPhones.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchSuppressedPhones(recipientPhones),
  });
  const compliance = splitByCompliance(
    recipients,
    r => r.phone_number,
    r => (r.contact_id ? contactById.get(r.contact_id) : null),
    suppressionQuery.data ?? new Set<string>(),
  );
  const checkingCompliance = isLastStep && recipientPhones.length > 0 && suppressionQuery.isLoading;
  const riskInstances = (rotationStrategy === 'single' ? [instanceId] : selectedInstanceIds)
    .map(id => evolutionInstances.find(i => i.id === id))
    .filter((i): i is NonNullable<typeof i> => !!i)
    .map(i => ({ id: i.id, name: i.name }));

  // Determine which content to render based on step + sourceType
  const renderStepContent = () => {
    // Step 0: source selection (always)
    if (step === 0) {
      return (
        <div className="space-y-4">
          <h3 className="text-sm font-medium text-foreground">Como deseja selecionar os destinatários?</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              onClick={() => setSourceType('contacts')}
              className={cn(
                "lift flex flex-col items-center gap-3 p-6 rounded-2xl border bg-card hover:border-[var(--via-navy-14)]",
                sourceType === 'contacts' ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]" : "border-[var(--via-navy-08)]"
              )}
            >
              <Users className={cn("w-10 h-10", sourceType === 'contacts' ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.5} />
              <div className="text-center">
                <p className="font-medium text-foreground">Contatos e listas</p>
                <p className="text-xs text-muted-foreground mt-1">Selecione da sua base de contatos</p>
              </div>
              {allContacts.length > 0 && <span className="font-mono text-xs tabular-nums text-muted-foreground">{allContacts.length} contatos disponíveis</span>}
            </button>
            <button
              onClick={() => setSourceType('csv')}
              className={cn(
                "lift flex flex-col items-center gap-3 p-6 rounded-2xl border bg-card hover:border-[var(--via-navy-14)]",
                sourceType === 'csv' ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]" : "border-[var(--via-navy-08)]"
              )}
            >
              <FileSpreadsheet className={cn("w-10 h-10", sourceType === 'csv' ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.5} />
              <div className="text-center">
                <p className="font-medium text-foreground">Importar CSV</p>
                <p className="text-xs text-muted-foreground mt-1">Envie um arquivo com números</p>
              </div>
            </button>
          </div>
        </div>
      );
    }

    if (sourceType === 'csv') {
      if (step === 1) return <CsvUploader onDataParsed={handleCsvParsed} />;
      if (step === 2) return (
        <div className="space-y-6">
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Telefone <span className="text-destructive">*</span></label>
            <Select value={mapping.phone || ''} onValueChange={val => setMapping({ ...mapping, phone: val })}>
              <SelectTrigger className="bg-background"><SelectValue placeholder="Selecione a coluna do telefone" /></SelectTrigger>
              <SelectContent>{headers.map(h => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground">Campos personalizados</label>
            {customFields.map(f => (
              <div key={f} className="flex items-center gap-2">
                <div className="min-w-[120px] px-3 py-2 bg-[var(--via-navy-05)] border border-[var(--via-navy-10)] rounded-lg text-sm font-mono text-foreground">{`{{${f}}}`}</div>
                <Select value={mapping[f] || ''} onValueChange={val => setMapping({ ...mapping, [f]: val })}>
                  <SelectTrigger className="flex-1 bg-background"><SelectValue placeholder="Selecione a coluna" /></SelectTrigger>
                  <SelectContent>{headers.map(h => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <Input value={newFieldName} onChange={e => setNewFieldName(e.target.value)} placeholder="Nome da variável" aria-label="Nome da variável" className="flex-1" onKeyDown={e => e.key === 'Enter' && addCustomField()} />
              <button onClick={addCustomField} disabled={!newFieldName.trim()} className="px-4 py-2 bg-primary text-primary-foreground rounded-full text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">Adicionar</button>
            </div>
          </div>
        </div>
      );
    }

    if (sourceType === 'contacts' && step === 1) {
      return (
        <div className="space-y-4">
          {/* Lists */}
          {lists.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-foreground">Listas</h4>
              <div className="grid grid-cols-2 gap-2">
                {lists.map(l => (
                  <button
                    key={l.id}
                    onClick={() => toggleList(l.id)}
                    className={cn(
                      "flex items-center gap-3 p-3 rounded-xl border transition-colors text-left",
                      selectedListIds.includes(l.id) ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]" : "border-[var(--via-navy-08)] hover:border-[var(--via-navy-14)]"
                    )}
                  >
                    <div className={cn(
                      "w-5 h-5 rounded border flex items-center justify-center shrink-0",
                      selectedListIds.includes(l.id) ? "bg-primary border-primary" : "border-border"
                    )}>
                      {selectedListIds.includes(l.id) && <Check className="w-3 h-3 text-primary-foreground" />}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{l.name}</p>
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">{l.contact_count} contatos</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Individual contacts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-medium text-foreground">Contatos individuais</h4>
              <button onClick={selectAllFiltered} className="text-xs font-medium text-foreground hover:underline">
                {filteredContacts.every(c => selectedContactIds.includes(c.id)) ? 'Desmarcar todos' : 'Selecionar todos'}
              </button>
            </div>
            <Input placeholder="Buscar contatos..." aria-label="Buscar contatos..." value={contactSearch} onChange={e => setContactSearch(e.target.value)} className="bg-background" />
            <div className="max-h-64 overflow-y-auto space-y-1 border border-[var(--via-navy-08)] rounded-xl p-2">
              {filteredContacts.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">Nenhum contato encontrado</p>
              ) : (
                filteredContacts.map(c => {
                  const isInList = c.list_id && selectedListIds.includes(c.list_id);
                  const isSelected = selectedContactIds.includes(c.id) || isInList;
                  return (
                    <button
                      key={c.id}
                      onClick={() => !isInList && toggleContact(c.id)}
                      className={cn(
                        "row-wash flex items-center gap-3 w-full p-2 rounded-lg text-left",
                        isSelected && "bg-[var(--via-navy-06)]",
                        isInList && "opacity-70 cursor-default"
                      )}
                    >
                      <div className={cn(
                        "w-4 h-4 rounded border flex items-center justify-center shrink-0",
                        isSelected ? "bg-primary border-primary" : "border-border"
                      )}>
                        {isSelected && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-foreground truncate">{c.name}</p>
                        <p className="text-xs text-muted-foreground font-mono">{c.phone}</p>
                      </div>
                      {c.company && <span className="text-xs text-muted-foreground truncate max-w-[120px]">{c.company}</span>}
                      {isInList && <span className="badge-status bg-[var(--via-navy-05)] text-muted-foreground">via lista</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[var(--via-navy-04)] border border-[var(--via-navy-10)]">
            <p className="text-sm text-foreground font-medium"><span className="font-mono tabular-nums">{selectedContacts.length}</span> contatos selecionados</p>
          </div>
        </div>
      );
    }

    // Message step (same for both sources)
    const messageStepIdx = sourceType === 'csv' ? 3 : 2;
    if (step === messageStepIdx) {
      // No CSV, cargo/gatilho/resumo_empresa vêm do contato da base com o mesmo número (quando houver).
      const availableFields = sourceType === 'contacts' ? CONTACT_FIELDS : [...customFields, ...SERVER_FIELDS.filter(f => !customFields.includes(f))];

      const channelToggle = officialInstance ? (
        <div className="space-y-1">
          <label className="text-sm font-medium text-foreground">Enviar por</label>
          <div className="flex gap-1 p-1 rounded-full bg-[var(--via-navy-05)] w-fit">
            {([['evolution', 'Número da Evolution', 'evolution'], ['meta', officialViaZernio ? 'Número oficial (Zernio)' : 'Número oficial (Meta)', officialViaZernio ? 'zernio' : 'meta_official']] as const).map(([id, label, marca]) => (
              <button key={id} type="button" onClick={() => chooseChannel(id)}
                className={cn('inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium transition-all', channel === id ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground')}>
                <BrandIcon id={marca} size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null;

      if (channel === 'meta') {
        const first = sourceType === 'contacts' ? getSelectedContacts()[0] : undefined;
        const sample: Record<string, string> = {};
        for (const f of availableFields) {
          if (first) sample[f] = CONTACT_FIELDS.includes(f) ? contactFieldValue(first, f) : '';
          else if (rows.length) { const idx = headers.indexOf(mapping[f] || f); if (idx >= 0) sample[f] = rows[0][idx] || ''; }
        }
        return (
          <div className="space-y-4">
            {channelToggle}
            <MetaTemplateStep
              templates={approvedTemplates}
              selectedId={metaTemplateId}
              params={metaParams}
              fields={availableFields}
              sample={sample}
              onChange={(id, params) => { setMetaTemplateId(id); setMetaParams(params); }}
            />
          </div>
        );
      }

      const templateTypeFilters = [
        { id: 'text', label: 'Texto', icon: Type, enabled: true },
        { id: 'audio', label: 'Áudio', icon: Mic, enabled: true },
        { id: 'media', label: 'Mídia', icon: Image, enabled: true },
      ] as const;

      const filteredTemplates = savedTemplates.filter(st => {
        if (templateTypeFilter === 'text') return st.message_type === 'text';
        if (templateTypeFilter === 'audio') return st.message_type === 'audio';
        return ['image', 'video', 'document'].includes(st.message_type);
      });

      // Extract {{variables}} from the selected template
      const templateVars = Array.from(new Set(
        (template.match(/\{\{([^}]+)\}\}/g) || []).map(m => m.replace(/\{\{|\}\}/g, ''))
      ));

      // Build preview variable values from mapping
      const previewVarValues: Record<string, string> = {};
      for (const v of templateVars) {
        const mappedField = variableMapping[v];
        if (mappedField) {
          // Show a sample value from first contact/row
          if (sourceType === 'contacts') {
            const selected = getSelectedContacts();
            if (selected.length > 0) {
              const value = CONTACT_FIELDS.includes(mappedField) ? contactFieldValue(selected[0], mappedField) : '';
              previewVarValues[v] = value || (mappedField === 'resumo_empresa' ? '[resumo da empresa]' : mappedField);
            } else {
              previewVarValues[v] = mappedField;
            }
          } else if ((SERVER_FIELDS as readonly string[]).includes(mappedField)) {
            previewVarValues[v] = `[${FIELD_HINT[mappedField]}]`;
          } else if (rows.length > 0) {
            const colIdx = headers.indexOf(mappedField);
            previewVarValues[v] = colIdx >= 0 ? (rows[0][colIdx] || mappedField) : mappedField;
          }
        }
      }

      return (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 space-y-4">
            {channelToggle}
            {/* Template selection */}
            <div className="space-y-3">
              <label className="text-sm font-medium text-foreground">Selecionar template</label>

              {/* Type filter tabs */}
              <div className="flex gap-1 p-1 rounded-full bg-[var(--via-navy-05)] w-fit">
                {templateTypeFilters.filter((f) => f.enabled).map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => f.enabled && setTemplateTypeFilter(f.id)}
                    disabled={!f.enabled}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all",
                      templateTypeFilter === f.id
                        ? "bg-card text-foreground shadow-card"
                        : f.enabled
                          ? "text-muted-foreground hover:text-foreground"
                          : "text-muted-foreground/50 cursor-not-allowed"
                    )}
                  >
                    {!f.enabled && <Lock className="w-3 h-3" />}
                    <f.icon className="w-3.5 h-3.5" />
                    {f.label}
                    {!f.enabled && <span className="text-[10px] opacity-60">em breve</span>}
                  </button>
                ))}
              </div>

              {filteredTemplates.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">Nenhum template de {templateTypeFilter === 'text' ? 'texto' : templateTypeFilter === 'audio' ? 'áudio' : 'mídia'} disponível</p>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                  {filteredTemplates.map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setTemplate(st.content);
                        setSelectedMessageType(st.message_type);
                        // Set media URLs and rotation from template
                        if (st.media_urls && st.media_urls.length > 0) {
                          setSelectedMediaUrls(st.media_urls);
                          setSelectedMediaRotationMode(st.media_rotation_mode || 'random');
                        } else {
                          setSelectedMediaUrls([]);
                        }
                        // Auto-map variables that match available fields
                        const vars = Array.from(new Set(
                          (st.content.match(/\{\{([^}]+)\}\}/g) || []).map(m => m.replace(/\{\{|\}\}/g, ''))
                        ));
                        const autoMap: Record<string, string> = {};
                        for (const v of vars) {
                          const match = availableFields.find(f => f.toLowerCase() === v.toLowerCase());
                          if (match) autoMap[v] = match;
                        }
                        setVariableMapping(autoMap);
                        // Auto-select default voice profile for audio templates
                        if (st.message_type === 'audio') {
                          const defaultVp = voiceProfiles.find(vp => vp.is_default) || voiceProfiles[0];
                          if (defaultVp) setSelectedVoiceProfileId(defaultVp.id);
                        }
                      }}
                      className={cn(
                        "lift p-3 rounded-xl border bg-card text-left",
                        template === st.content
                          ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]"
                          : "border-[var(--via-navy-08)] hover:border-[var(--via-navy-14)]"
                      )}
                    >
                      <p className="text-sm font-medium text-foreground truncate">{st.name}</p>
                      <p className="text-[11px] text-muted-foreground line-clamp-2 mt-1">{st.category}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {template && templateVars.length === 0 && (
              <div className="p-3 rounded-xl border border-[var(--via-navy-08)] bg-[var(--via-navy-03)]"><ContactVarsHint /></div>
            )}

            {/* Variable mapping */}
            {template && templateVars.length > 0 && (
              <div className="space-y-3 p-4 rounded-xl border border-[var(--via-navy-08)] bg-[var(--via-navy-03)]">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-muted-foreground" />
                  <label className="text-sm font-medium text-foreground">Vincular variáveis</label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Relacione cada variável do template com um campo {sourceType === 'contacts' ? 'do contato' : 'do CSV'}.
                </p>
                <ContactVarsHint />
                <div className="space-y-2">
                  {templateVars.map(v => (
                    <div key={v} className="flex items-center gap-3">
                      <div className="min-w-[120px] px-3 py-2 bg-[var(--via-navy-05)] border border-[var(--via-navy-10)] rounded-lg text-xs font-mono text-foreground shrink-0">
                        {`{{${v}}}`}
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <Select
                        value={variableMapping[v] || ''}
                        onValueChange={val => setVariableMapping(prev => ({ ...prev, [v]: val }))}
                      >
                        <SelectTrigger className="flex-1 bg-background h-9 text-xs">
                          <SelectValue placeholder="Selecione o campo" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableFields.map(f => (
                            <SelectItem key={f} value={f}>{f}</SelectItem>
                          ))}
                          {sourceType === 'csv' && headers.filter(h => !availableFields.includes(h)).map(h => (
                            <SelectItem key={h} value={h}>{h}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {variableMapping[v] && (
                        <Check className="w-4 h-4 text-success shrink-0" aria-label="Vinculada" />
                      )}
                    </div>
                  ))}
                </div>
                {templateVars.some(v => !variableMapping[v]) && (
                  <p className="text-[11px] text-destructive flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Variáveis não vinculadas serão exibidas como texto literal.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* WhatsApp Phone Preview */}
          <div className="lg:col-span-2">
            <WhatsAppPhonePreview
              content={template || "Selecione um template para visualizar..."}
              messageType={selectedMessageType}
              mediaUrl={selectedMediaUrls.length > 0 ? selectedMediaUrls[0] : undefined}
              variableValues={previewVarValues}
            />
          </div>
        </div>
      );
    }

    // Config step (last step for both)
    if (isLastStep) {
      const toggleInstanceSelection = (id: string) => {
        setSelectedInstanceIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
      };

      // Ritmo do perfil em texto (antes era semáforo de cor no nome).
      const getProfilePace = (delayMinS: number) => {
        if (delayMinS >= 40) return "conservador";
        if (delayMinS >= 20) return "moderado";
        return "agressivo";
      };

      return (
        <div className="space-y-6">
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Nome da campanha <span className="text-destructive">*</span></label>
            <Input value={campaignName} onChange={e => setCampaignName(e.target.value)} placeholder="Ex: Promoção Janeiro" aria-label="Ex: Promoção Janeiro" className="bg-background" />
          </div>

          <div className="space-y-2">
            <label htmlFor="campaign-legal-basis" className="text-sm font-medium text-foreground">Base legal desta lista</label>
            <Select value={legalBasis || 'none'} onValueChange={(v) => setLegalBasis(v === 'none' ? '' : (v as LegalBasis))}>
              <SelectTrigger id="campaign-legal-basis" className="bg-background" aria-label="Base legal desta lista"><SelectValue placeholder="Não informada" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Não informada</SelectItem>
                {LEGAL_BASES.map(b => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Número de planilha que não é contato da base só recebe com "Consentimento" ou "Cliente". Pessoa física sem
              consentimento não entra em campanha em massa: aborde 1 a 1.
            </p>
            {csvWithoutContact > 0 && legalBasis !== 'consentimento' && legalBasis !== 'cliente' && (
              <p className="text-xs text-foreground">
                <span className="font-mono tabular-nums">{csvWithoutContact}</span> número{csvWithoutContact === 1 ? '' : 's'} da planilha não {csvWithoutContact === 1 ? 'é contato' : 'são contatos'} da base e {csvWithoutContact === 1 ? 'fica' : 'ficam'} fora sem essa base legal.
              </p>
            )}
          </div>

          {/* Rotation strategy (o número oficial é um só) */}
          <div className={cn('space-y-3', channel === 'meta' && 'hidden')}>
            <label className="text-sm font-medium text-foreground">Estratégia de instâncias</label>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {[
                { id: 'single', label: 'Única', desc: 'Uma instância', icon: Smartphone },
                { id: 'roundrobin', label: 'Intercalar', desc: 'Alterna entre instâncias', icon: Repeat },
                { id: 'proportional', label: 'Proporcional', desc: 'Divide igualmente', icon: Scale },
                { id: 'random', label: 'Aleatória', desc: 'Escolha aleatória', icon: Shuffle },
              ].map(s => (
                <button key={s.id} type="button" onClick={() => setRotationStrategy(s.id)}
                  className={cn("lift p-3 rounded-xl border bg-card text-left", rotationStrategy === s.id ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]" : "border-[var(--via-navy-08)] hover:border-[var(--via-navy-14)]")}>
                  <div className="flex items-center gap-2 mb-1">
                    <s.icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                    <span className="text-sm font-medium text-foreground">{s.label}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{s.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Instance selection */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">
              {rotationStrategy === 'single' ? 'Instância WhatsApp' : 'Instâncias WhatsApp'}
            </label>
            {rotationStrategy === 'single' ? (
              <Select value={instanceId} onValueChange={setInstanceId}>
                <SelectTrigger className="bg-background"><SelectValue placeholder="Selecione a instância" /></SelectTrigger>
                <SelectContent>{instanceOptions.map(inst => <SelectItem key={inst.id} value={inst.id}>{inst.name} {inst.phone_number ? `(${inst.phone_number})` : ''}</SelectItem>)}</SelectContent>
              </Select>
            ) : (
              <div className="space-y-2 max-h-40 overflow-y-auto border border-[var(--via-navy-08)] rounded-xl p-2">
                {instanceOptions.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-2">Nenhuma instância conectada</p>
                ) : instanceOptions.map(inst => (
                  <button key={inst.id} type="button" onClick={() => toggleInstanceSelection(inst.id)}
                    className={cn("row-wash flex items-center gap-3 w-full p-2 rounded-lg text-left", selectedInstanceIds.includes(inst.id) && "bg-[var(--via-navy-06)]")}>
                    <div className={cn("w-4 h-4 rounded border flex items-center justify-center shrink-0", selectedInstanceIds.includes(inst.id) ? "bg-primary border-primary" : "border-border")}>
                      {selectedInstanceIds.includes(inst.id) && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                    </div>
                    <span className="text-sm text-foreground">{inst.name}</span>
                    {inst.phone_number && <span className="text-xs text-muted-foreground font-mono">{inst.phone_number}</span>}
                  </button>
                ))}
              </div>
            )}
            {!instanceOptions.length && <p className="text-xs text-destructive">Nenhuma instância conectada.</p>}

          {/* Voice Profile selector for audio campaigns */}
          {selectedMessageType === 'audio' && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Perfil de voz (TTS)</label>
              {voiceProfiles.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum perfil de voz disponível. Crie em Perfis de Voz</p>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                  {voiceProfiles.map(vp => (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() => setSelectedVoiceProfileId(vp.id)}
                      className={cn(
                        "lift p-3 rounded-xl border bg-card text-left",
                        selectedVoiceProfileId === vp.id ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]" : "border-[var(--via-navy-08)] hover:border-[var(--via-navy-14)]"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Mic className={cn("w-4 h-4", selectedVoiceProfileId === vp.id ? "text-foreground" : "text-muted-foreground")} />
                        <p className="text-sm font-medium text-foreground">{vp.name}</p>
                        {vp.is_default && <Badge variant="secondary" className="px-2 py-0">padrão</Badge>}
                      </div>
                      {vp.description && <p className="text-[11px] text-muted-foreground mt-1">{vp.description}</p>}
                      <div className="mt-1 font-mono text-[10px] text-[var(--via-ink-3)]">
                        Modelo: {vp.elevenlabs_model} · Vel: {vp.speed}x
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
            {rotationStrategy !== 'single' && selectedInstanceIds.length > 0 && (
              <p className="text-xs text-muted-foreground">{selectedInstanceIds.length} instância(s) selecionada(s)</p>
            )}
          </div>

          {/* Speed profile selector from DB */}
          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground">Perfil de velocidade</label>
            {profiles.length > 0 ? (
              <div className="grid grid-cols-3 gap-3">
                {profiles.map(p => (
                  <button key={p.id} type="button"
                    onClick={() => { setSpeedProfile(p.id); setDelayMin(p.delay_min_s); setDelayMax(p.delay_max_s); setBatchSize(p.batch_size); setDelayBetweenBatches(p.pause_between_batches_min); setDelayBetweenBatchesMax(p.pause_between_batches_max); }}
                    className={cn("lift p-3 rounded-xl border bg-card text-left", speedProfile === p.id ? "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]" : "border-[var(--via-navy-08)] hover:border-[var(--via-navy-14)]")}>
                    <p className="flex items-center justify-between gap-2 text-sm font-medium text-foreground">{p.name}<span className="badge-status bg-[var(--via-navy-05)] text-muted-foreground">{getProfilePace(p.delay_min_s)}</span></p>
                    {p.description && <p className="text-[11px] text-muted-foreground mt-0.5">{p.description}</p>}
                    <div className="mt-2 space-y-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                      <p>Delay: {p.delay_min_s}-{p.delay_max_s}s</p>
                      <p>Lote: {p.batch_size} msgs</p>
                      <p>Pausa: {p.pause_between_batches_min}-{p.pause_between_batches_max} min</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhum perfil disponível. Crie em Motor de Disparo</p>
            )}
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground">Personalizar</label>
            <div className="flex items-center justify-between"><span className="font-mono text-xs tabular-nums text-muted-foreground">mín {delayMin}s</span><span className="font-mono text-xs tabular-nums text-muted-foreground">máx {delayMax}s</span></div>
            <Slider value={[delayMin]} onValueChange={([v]) => { setDelayMin(v); setSpeedProfile('custom'); if (v > delayMax) setDelayMax(v); }} min={1} max={120} step={1} />
            <Slider value={[delayMax]} onValueChange={([v]) => { setDelayMax(v); setSpeedProfile('custom'); if (v < delayMin) setDelayMin(v); }} min={1} max={120} step={1} />
            {delayMin < 3 && <div className="flex items-center gap-2 p-2.5 bg-destructive/5 border border-destructive/20 rounded-xl"><AlertTriangle className="w-4 h-4 text-destructive" /><span className="text-xs text-destructive">Delay abaixo de 3s aumenta risco de bloqueio</span></div>}
          </div>
          <div className="space-y-3 p-4 bg-[var(--via-navy-03)] border border-[var(--via-navy-08)] rounded-xl">
            <label className="text-sm font-medium text-foreground">Lotes</label>
            <div><span className="text-xs text-muted-foreground">Mensagens por lote: <strong className="font-mono font-medium tabular-nums text-foreground">{batchSize}</strong></span></div>
            <Slider value={[batchSize]} onValueChange={([v]) => { setBatchSize(v); setSpeedProfile('custom'); }} min={1} max={50} step={1} />
            <div><span className="text-xs text-muted-foreground">Pausa entre lotes: <strong className="font-mono font-medium tabular-nums text-foreground">{delayBetweenBatches}-{delayBetweenBatchesMax} min</strong></span></div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-xs text-muted-foreground">Mín: {delayBetweenBatches} min</span>
                <Slider value={[delayBetweenBatches]} onValueChange={([v]) => { setDelayBetweenBatches(v); setSpeedProfile('custom'); if (v > delayBetweenBatchesMax) setDelayBetweenBatchesMax(v); }} min={1} max={60} step={1} />
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Máx: {delayBetweenBatchesMax} min</span>
                <Slider value={[delayBetweenBatchesMax]} onValueChange={([v]) => { setDelayBetweenBatchesMax(v); setSpeedProfile('custom'); if (v < delayBetweenBatches) setDelayBetweenBatches(v); }} min={1} max={90} step={1} />
              </div>
            </div>
          </div>

          {/* Flow linkage */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-muted-foreground" />
              Fluxo de follow-up (opcional)
            </label>
            <p className="text-xs text-muted-foreground">Quando o lead responder, será direcionado automaticamente para este fluxo</p>
            <Select value={selectedFlowId || "none"} onValueChange={(v) => setSelectedFlowId(v === "none" ? "" : v)}>
              <SelectTrigger className="bg-background"><SelectValue placeholder="Nenhum fluxo vinculado" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Nenhum</SelectItem>
                {activeFlows.map(f => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.name} <span className="text-muted-foreground">({f.status === 'active' ? 'Ativo' : 'Rascunho'})</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <SendRiskNotice instances={riskInstances} planned={compliance.allowed.length} />

          <ComplianceSummary
            checking={checkingCompliance}
            error={suppressionQuery.error ? `Não deu para conferir a lista de supressão. ${explicarErro(suppressionQuery.error)}` : null}
            blocked={compliance.blocked.map(b => ({
              key: `${b.item.phone_number}-${b.item.contact_id ?? ''}`,
              label: (b.item.contact_id && contactById.get(b.item.contact_id)?.name) || b.item.phone_number,
              reason: b.reason,
            }))}
            summary={blockedSummary(compliance.counts)}
          />

          <div className="glass-card p-4 space-y-2">
            <h4 className="eyebrow">Resumo</h4>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <span className="text-muted-foreground">Destinatários</span><span className="text-foreground font-medium font-mono tabular-nums">{compliance.allowed.length}</span>
              {compliance.blocked.length > 0 && <>
                <span className="text-muted-foreground">Fora da campanha</span><span className="text-foreground font-medium font-mono tabular-nums">{compliance.blocked.length}</span>
              </>}
              <span className="text-muted-foreground">Lotes</span><span className="text-foreground font-medium font-mono tabular-nums">{Math.ceil(compliance.allowed.length / batchSize)}</span>
              <span className="text-muted-foreground">Rotação</span><span className="text-foreground font-medium capitalize">{rotationStrategy === 'single' ? 'Única' : rotationStrategy}</span>
              <span className="text-muted-foreground">Instâncias</span><span className="text-foreground font-medium font-mono tabular-nums">{rotationStrategy === 'single' ? '1' : selectedInstanceIds.length}</span>
              <span className="text-muted-foreground">Fonte</span><span className="text-foreground font-medium">{sourceType === 'csv' ? 'CSV' : 'Contatos'}</span>
              {selectedFlowId && <>
                <span className="text-muted-foreground">Fluxo</span>
                <span className="text-foreground font-medium">{activeFlows.find(f => f.id === selectedFlowId)?.name || '-'}</span>
              </>}
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-6 border-b border-[var(--via-navy-08)]">
        <div className="flex items-center gap-3">
          <button onClick={step === 0 ? onClose : () => setStep(step - 1)} className="p-2 rounded-lg hover:bg-[var(--via-navy-05)] transition-colors" aria-label="Voltar"><ArrowLeft className="w-5 h-5 text-muted-foreground" /></button>
          <div><p className="eyebrow mb-1">Passo <span className="tabular-nums">{step + 1} de {STEPS.length}</span></p><h2 className="text-[22px] font-medium tracking-[-0.025em] text-foreground">Nova campanha</h2></div>
        </div>
      </div>

      <div className="flex items-center gap-1 px-6 py-3 border-b border-[var(--via-navy-06)]">
        {STEPS.map((label, i) => (
          <div key={i} className="flex items-center gap-1 flex-1">
            <div className={`flex items-center justify-center w-6 h-6 rounded-full font-mono text-xs font-medium transition-colors ${i === step ? 'bg-primary text-primary-foreground' : i < step ? 'bg-[var(--via-navy-10)] text-foreground' : 'bg-[var(--via-navy-04)] text-muted-foreground'}`}>{i + 1}</div>
            <span className={`text-xs hidden sm:block ${i === step ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>{label}</span>
            {i < STEPS.length - 1 && <div className="flex-1 h-px bg-[var(--via-navy-08)] mx-1" />}
          </div>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {renderStepContent()}
      </div>

      <div className="flex items-center justify-between p-4 border-t border-[var(--via-navy-08)]">
        <button onClick={step === 0 ? onClose : () => setStep(step - 1)} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground">{step === 0 ? 'Cancelar' : 'Voltar'}</button>
        {!isLastStep ? (
          <button onClick={() => setStep(step + 1)} disabled={!canAdvance()} className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-full text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">Próximo<ArrowRight className="w-4 h-4" /></button>
        ) : (
          <button data-via-event="criar_campanha" onClick={handleSubmit} disabled={!canAdvance() || isSubmitting || checkingCompliance || !compliance.allowed.length} className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-full text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">
            {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" />Criando...</> : <><Send className="w-4 h-4" />Disparar</>}
          </button>
        )}
      </div>
    </div>
  );
};

// Variáveis que o servidor preenche pelo contato da base.
function ContactVarsHint() {
  return (
    <p className="text-[11px] text-muted-foreground">
      Também dá para usar{' '}
      {SERVER_FIELDS.map((f, i) => (
        <React.Fragment key={f}>
          {i > 0 && ', '}
          <code className="font-mono text-foreground">{`{{${f}}}`}</code> ({FIELD_HINT[f]})
        </React.Fragment>
      ))}
      . Ficam vazias quando o contato não tem o dado.
    </p>
  );
}

type ComplianceSummaryProps = {
  checking: boolean;
  error: string | null;
  blocked: Array<{ key: string; label: string; reason: BlockReason }>;
  summary: string;
};

// Quem fica fora da campanha e por quê, antes de criar.
function ComplianceSummary({ checking, error, blocked, summary }: ComplianceSummaryProps) {
  if (checking) {
    return <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin" />Conferindo opt-out, bloqueio e supressão...</p>;
  }
  if (error) {
    return <p className="text-xs text-destructive">{error} O servidor confere de novo no envio.</p>;
  }
  if (!blocked.length) {
    return <p className="flex items-center gap-2 text-xs text-muted-foreground"><Check className="w-3.5 h-3.5 text-success" />Ninguém em opt-out, bloqueio ou supressão.</p>;
  }
  const rest = blocked.length - BLOCKED_PREVIEW;
  return (
    <div className="space-y-2 p-3 rounded-xl border border-[var(--via-navy-10)] bg-[var(--via-navy-03)]">
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <UserX className="w-4 h-4 text-muted-foreground" strokeWidth={1.75} />
        <span className="font-mono tabular-nums">{summary}</span>
      </p>
      <p className="text-xs text-muted-foreground">Ficam fora da campanha por opt-out, bloqueio ou supressão. Nada é enviado para eles.</p>
      <ul className="flex flex-wrap gap-1.5">
        {blocked.slice(0, BLOCKED_PREVIEW).map(b => (
          <li key={b.key} className="pill pill--soft">{b.label} · {BLOCK_REASON_LABEL[b.reason]}</li>
        ))}
        {rest > 0 && <li className="pill pill--soft font-mono tabular-nums">e mais {rest}</li>}
      </ul>
    </div>
  );
}

export default CampaignWizard;
