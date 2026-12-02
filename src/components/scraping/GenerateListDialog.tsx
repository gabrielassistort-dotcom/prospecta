import { useMemo, useState } from "react";
import { BrandTile } from "@/components/brand/brand-icon";
import {
  Mail, Phone, ShieldCheck, Loader2, CheckCircle2, Users, XCircle,
  ChevronDown, ChevronUp, ListPlus, Plus,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useListFolders } from "@/hooks/useListFolders";
import { useContacts } from "@/hooks/useContacts";
import { useWhatsAppInstances } from "@/hooks/useWhatsAppInstances";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { NINA_VISIVEL } from "@/lib/modules";
import type { LeadSearchResult } from "@/hooks/useLeadSearches";
import { SCOPE_LABEL, channelCountLabel, channelTags, companyPhone, phoneToSave, selectForAllChannels, selectForChannel, type ListScope } from "@/lib/listChannels";

type Contact = LeadSearchResult;

interface Props {
  contacts: Contact[];
  searchName: string;
}

interface ValidationResult {
  phone: string;
  originalPhone: string;
  index: number;
  exists: boolean;
  jid: string | null;
}

interface UpsertLeadContactResult {
  id?: string;
  is_new?: boolean;
  skipped?: boolean;
}

const buildContactCustomFields = (contact: Contact) => ({
  email: contact.email || "",
  title: contact.title || "",
  linkedin: contact.linkedin_url || "",
  // Telefone e e-mail gerais da empresa: é o que a lista de ligação usa quando a pessoa não tem número próprio.
  ...(companyPhone(contact) ? { company_phone: companyPhone(contact) } : {}),
  ...(contact.company_email ? { company_email: contact.company_email } : {}),
});

const normalizeCustomFieldsRecord = (value: unknown): Record<string, unknown> => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
};

const isBlankText = (value?: string | null): boolean => !value || !value.trim();

const parseWaMe = (value: string): string => {
  if (!value) return "";
  const match = value.match(/wa\.me\/(\d+)/);
  return match ? match[1] : value;
};

const normalizePhone = (value: string): string => value.replace(/\D/g, "");

const getBestPhone = (contact: Contact): string => {
  const candidates = [contact.whatsapp_site, contact.phone, contact.company_phone];

  for (const raw of candidates) {
    const parsed = parseWaMe((raw || "").trim());
    if (normalizePhone(parsed).length >= 8) return parsed;
  }

  return "";
};

const getContactQuality = (contact: Contact): number => {
  let score = 0;

  if (contact.name?.trim() && contact.name !== "Sem nome") score += 3;
  if (contact.title?.trim()) score += 2;
  if (contact.email?.trim()) score += 2;
  if (contact.linkedin_url?.trim()) score += 1;
  if ((contact.company || contact.organization_name || "").trim()) score += 1;

  return score;
};

const dedupeContactsByPhone = (items: Contact[]): Contact[] => {
  const byPhone = new Map<string, Contact>();

  for (const contact of items) {
    const normalizedPhone = normalizePhone(getBestPhone(contact));
    if (!normalizedPhone) continue;

    const current = byPhone.get(normalizedPhone);
    if (!current || getContactQuality(contact) > getContactQuality(current)) {
      byPhone.set(normalizedPhone, contact);
    }
  }

  return Array.from(byPhone.values());
};

export default function GenerateListDialog({ contacts, searchName }: Props) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<ListScope>("todos");
  const [listName, setListName] = useState(searchName || "");
  const [selectedListId, setSelectedListId] = useState<string>("new");
  const [instanceId, setInstanceId] = useState("");
  const [isValidating, setIsValidating] = useState(false);
  const [validationProgress, setValidationProgress] = useState(0);
  const [validationResults, setValidationResults] = useState<ValidationResult[]>([]);
  const [showInvalid, setShowInvalid] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [validationDone, setValidationDone] = useState(false);

  const { lists, addList } = useContacts();
  const { folders } = useListFolders();
  const [folderId, setFolderId] = useState("none");
  const { instances } = useWhatsAppInstances();
  const connectedInstances = instances.filter((i) => i.status === "connected");

  const rawContactsWithPhone = useMemo(
    () => contacts.filter((contact) => getBestPhone(contact).length > 0),
    [contacts],
  );

  const contactsWithPhone = useMemo(
    () => dedupeContactsByPhone(rawContactsWithPhone),
    [rawContactsWithPhone],
  );

  const duplicatePhoneCount = rawContactsWithPhone.length - contactsWithPhone.length;
  // E-mail e ligação: quem tem o dado do canal, sem repetir. WhatsApp segue pela seleção de sempre (acima).
  const byEmail = useMemo(() => selectForChannel(contacts, "email", getContactQuality), [contacts]);
  const byCall = useMemo(() => selectForChannel(contacts, "ligacao", getContactQuality), [contacts]);
  // Todos os canais: uma lista só com quem tem telefone ou e-mail, cada pessoa uma vez.
  const byAll = useMemo(() => selectForAllChannels(contacts, getContactQuality), [contacts]);
  const channelCount = channel === "todos" ? byAll.items.length : channel === "email" ? byEmail.items.length : channel === "ligacao" ? byCall.items.length : contactsWithPhone.length;
  const duplicateCount = channel === "todos" ? byAll.duplicates : channel === "email" ? byEmail.duplicates : channel === "ligacao" ? byCall.duplicates : duplicatePhoneCount;
  const pickChannel = (next: ListScope) => { setChannel(next); resetState(); };
  const validCount = validationResults.filter((r) => r.exists).length;
  const invalidCount = validationResults.filter((r) => !r.exists).length;

  const ensureContactAssignedToList = async (contactId: string, targetListId: string) => {
    const { error } = await supabase
      .from("contacts")
      .update({ list_id: targetListId, updated_at: new Date().toISOString() })
      .eq("id", contactId);

    if (error) throw error;
  };

  const recoverExistingContactAssignment = async (
    contact: Contact,
    normalizedPhone: string,
    targetListId: string,
  ) => {
    const { data: existingContact, error: lookupError } = await supabase
      .from("contacts")
      .select("id, name, company, city, score, tags, custom_fields")
      .eq("phone", normalizedPhone)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!existingContact) return null;

    const mergedCustomFields = {
      ...normalizeCustomFieldsRecord(existingContact.custom_fields),
      ...buildContactCustomFields(contact),
    };

    const { error: updateError } = await supabase
      .from("contacts")
      .update({
        list_id: targetListId,
        name: isBlankText(existingContact.name) || existingContact.name === "Sem nome"
          ? (contact.name || existingContact.name)
          : existingContact.name,
        company: isBlankText(existingContact.company)
          ? (contact.company || contact.organization_name || existingContact.company || "")
          : existingContact.company,
        city: isBlankText(existingContact.city)
          ? (contact.city || existingContact.city || "")
          : existingContact.city,
        score: Math.max(existingContact.score || 0, contact.ai_score || 0),
        tags: Array.from(new Set([...(existingContact.tags || []), "lead-search"])),
        custom_fields: mergedCustomFields,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingContact.id);

    if (updateError) throw updateError;

    return existingContact.id;
  };

  const handleValidate = async () => {
    if (!instanceId || contactsWithPhone.length === 0) return;

    setIsValidating(true);
    setValidationProgress(0);
    setValidationResults([]);
    setValidationDone(false);

    const numbers = contactsWithPhone.map((contact) => getBestPhone(contact));

    try {
      const progressInterval = setInterval(() => {
        setValidationProgress((prev) => Math.min(prev + 3, 90));
      }, 400);

      const { data, error } = await supabase.functions.invoke("validate-whatsapp-numbers", {
        body: { instance_id: instanceId, numbers },
      });

      clearInterval(progressInterval);

      if (error) throw error;

      const apiResults: Array<{ phone: string; exists: boolean; jid: string | null; originalIndex: number; originalPhone: string }> = data.results || [];

      const mapped: ValidationResult[] = apiResults.map((result) => ({
        phone: result.phone,
        originalPhone: result.originalPhone || result.phone,
        index: result.originalIndex ?? 0,
        exists: result.exists,
        jid: result.jid,
      }));

      setValidationResults(mapped);
      setValidationProgress(100);
      setValidationDone(true);
    } catch (err: unknown) {
      console.error("Validation error:", err);
      toastErro("validar os números", err);
    } finally {
      setIsValidating(false);
    }
  };

  const handleGenerateList = async () => {
    setIsGenerating(true);

    try {
      let targetListId = selectedListId;

      if (selectedListId === "new") {
        if (!listName.trim()) {
          toast.error("Informe o nome da lista");
          setIsGenerating(false);
          return;
        }

        const newList = await addList.mutateAsync({ name: listName.trim(), source: "lead-search", folder_id: folderId === "none" ? null : folderId });
        targetListId = newList.id;
      }

      const validated = channel === "whatsapp" && validationDone && validationResults.length > 0;
      const tags = channelTags(channel, validated);
      // Quem entra e com qual telefone. WhatsApp grava o melhor número (como sempre). E-mail e ligação gravam só o
      // número da própria pessoa: o fixo da empresa fica em company_phone, para não juntar dois decisores no mesmo
      // telefone. Todos os canais: o número próprio; sem ele, o fixo da empresa vai para um contato só.
      let entries: { contact: Contact; phone: string }[];
      if (channel === "todos") {
        entries = byAll.items.map((i) => ({ contact: i.lead, phone: i.phone }));
      } else if (channel === "whatsapp") {
        let picked = contactsWithPhone;
        if (validated) {
          const validIndices = new Set(validationResults.filter((result) => result.exists).map((result) => result.index));
          picked = contactsWithPhone.filter((_, index) => validIndices.has(index));
        }
        entries = picked.map((c) => ({ contact: c, phone: normalizePhone(getBestPhone(c)) }));
      } else {
        const picked = channel === "email" ? byEmail.items : byCall.items;
        entries = picked.map((c) => ({ contact: c, phone: phoneToSave(c, channel) }));
      }

      let newCount = 0;
      let reusedCount = 0;
      let linkedCount = 0;
      let failedCount = 0;

      for (const { contact, phone: normalizedPhone } of entries) {
        const customFields = buildContactCustomFields(contact);

        try {
          const { data, error } = await supabase.rpc("upsert_lead_contact", {
            p_name: contact.name || "Sem nome",
            p_phone: normalizedPhone,
            p_company: contact.company || contact.organization_name || "",
            p_city: contact.city || "",
            p_tags: tags,
            p_list_id: targetListId,
            p_custom_fields: customFields,
            p_score: contact.ai_score || 0,
          });

          if (error) throw error;

          const result = data as UpsertLeadContactResult | null;
          if (result?.skipped || !result?.id) continue;

          if (result.is_new) {
            newCount++;
          } else {
            await ensureContactAssignedToList(result.id, targetListId);
            reusedCount++;
          }

          linkedCount++;
        } catch (err) {
          try {
            // Sem telefone não há como achar o contato antigo pelo número: a falha fica registrada.
            if (!normalizedPhone) throw err;
            const recoveredContactId = await recoverExistingContactAssignment(contact, normalizedPhone, targetListId);

            if (!recoveredContactId) throw err;

            linkedCount++;
            reusedCount++;
          } catch (fallbackErr) {
            failedCount++;
            console.error("Error upserting contact:", fallbackErr);
          }
        }
      }

      const summary = `${linkedCount} contatos vinculados (${newCount} novos${reusedCount > 0 ? `, ${reusedCount} reaproveitados` : ""})`;

      if (failedCount > 0) {
        toast.warning(`Lista gerada com ${summary} e ${failedCount} falhas`);
      } else {
        toast.success(`Lista gerada com ${summary}`);
      }

      // Lista (ou pasta) marcada para aquecer com a Nina: o primeiro contato dos novos sai agora, sem travar a tela.
      // Lista sem a marca, Nina desligada ou teto batido: a function devolve o motivo e nada é enviado.
      if (NINA_VISIVEL && targetListId) {
        void supabase.functions.invoke("deliver-nina", { body: { action: "auto", list_id: targetListId } })
          .then(({ data }) => { if ((data as { sent?: number } | null)?.sent) toast.success(`${(data as { sent: number }).sent} contatos da lista receberam o primeiro contato da Nina.`); })
          .catch(() => { /* o aquecimento tenta de novo no próximo ciclo */ });
      }

      setOpen(false);
      resetState();
    } catch (err: unknown) {
      toastErro("gerar a lista", err);
    } finally {
      setIsGenerating(false);
    }
  };

  const resetState = () => {
    setValidationResults([]);
    setValidationDone(false);
    setValidationProgress(0);
    setShowInvalid(false);
  };

  const invalidResults = validationResults.filter((result) => !result.exists);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) resetState(); }}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <ListPlus className="w-4 h-4" /> Gerar lista
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Gerar lista de contatos</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Canal de comunicação</Label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Canal de comunicação">
              {([
                { id: "todos", count: byAll.items.length },
                { id: "whatsapp", count: contactsWithPhone.length },
                { id: "email", count: byEmail.items.length },
                { id: "ligacao", count: byCall.items.length },
              ] as const).map((o) => (
                <button
                  key={o.id} type="button" role="radio" aria-checked={channel === o.id} onClick={() => pickChannel(o.id)}
                  className={`flex items-center gap-2 p-3 rounded-xl border transition-colors text-left active:scale-[0.99] ${
                    channel === o.id
                      ? "border-[var(--via-navy)] bg-card text-foreground shadow-[inset_0_0_0_1px_var(--via-navy)]"
                      : "border-[var(--via-border-soft)] bg-card text-muted-foreground hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02)]"
                  }`}
                >
                  {o.id === "whatsapp" ? <BrandTile id="whatsapp" size={32} />
                    : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--via-navy-06)] text-foreground">
                        {o.id === "todos" ? <Users className="h-4 w-4" /> : o.id === "email" ? <Mail className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
                      </span>}
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{SCOPE_LABEL[o.id]}</p>
                    <p className="font-mono text-[11px] tabular-nums text-[var(--via-ink-3)]">{channelCountLabel(o.id, o.count)}</p>
                  </div>
                </button>
              ))}
            </div>
            <p className="text-[13px] text-muted-foreground">
              {channel === "todos" && `Uma lista só para WhatsApp, e-mail e ligação: entra quem tem telefone ou e-mail, cada pessoa uma vez. Desta busca, ${byAll.withPhone} com telefone e ${byAll.withEmail} com e-mail.`}
              {channel === "email" && "Entra na lista quem veio com e-mail, mesmo sem telefone. O envio é feito depois, em Compor ou no Follow-up."}
              {channel === "ligacao" && "Entra na lista quem tem telefone para ligar: o da pessoa ou o geral da empresa. Sem validação de WhatsApp."}
              {channel === "whatsapp" && "Entra na lista quem tem número. Valide antes para tirar quem não tem WhatsApp."}
            </p>
            {duplicateCount > 0 && (
              <p className="text-[13px] text-muted-foreground">
                <span className="font-mono tabular-nums">{duplicateCount}</span> resultado(s) compartilhavam o mesmo {channel === "todos" ? "número ou e-mail" : channel === "email" ? "e-mail" : "número"} e foram consolidados para evitar duplicidade.
              </p>
            )}
            {channel !== "todos" && (
              <p className="text-[13px] text-muted-foreground">
                Cada contato fica em uma lista só. Se você gerar outra lista desta busca, quem estiver nas duas passa para a mais nova. Para usar mais de um canal, prefira Todos os canais.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Salvar em lista</Label>
            <Select value={selectedListId} onValueChange={setSelectedListId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione a lista" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="new">
                  <span className="flex items-center gap-1.5"><Plus className="w-3 h-3" /> Criar nova lista</span>
                </SelectItem>
                {lists.map((list) => (
                  <SelectItem key={list.id} value={list.id}>{list.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedListId === "new" && (
              <Input
                placeholder="Nome da nova lista"
                aria-label="Nome da nova lista"
                value={listName}
                onChange={(event) => setListName(event.target.value)}
                className="mt-2"
              />
            )}
            {selectedListId === "new" && folders.length > 0 && (
              <Select value={folderId} onValueChange={setFolderId}>
                <SelectTrigger className="mt-2" aria-label="Pasta da nova lista"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem pasta</SelectItem>
                  {folders.map((f) => <SelectItem key={f.id} value={f.id}>Pasta {f.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          {channel === "whatsapp" && (
            <div className="space-y-3 border-t border-[var(--via-navy-06)] pt-4">
              <div>
                <h4 className="text-sm font-medium text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-foreground" />
                  Validar números de WhatsApp
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  Verifica quais números possuem WhatsApp antes de adicionar à lista.
                </p>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Instância para validação</Label>
                <Select value={instanceId} onValueChange={setInstanceId}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Selecione a instância" />
                  </SelectTrigger>
                  <SelectContent>
                    {connectedInstances.map((instance) => (
                      <SelectItem key={instance.id} value={instance.id}>
                        {instance.name} {instance.phone_number ? `(${instance.phone_number})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {connectedInstances.length === 0 && (
                <p className="text-xs text-destructive">Nenhuma instância conectada para validação.</p>
              )}

              <Button
                variant="outline"
                size="sm"
                data-via-event="validar_whatsapp" onClick={handleValidate}
                disabled={isValidating || !instanceId || contactsWithPhone.length === 0}
                className="gap-2"
              >
                {isValidating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Validando... <span className="font-mono tabular-nums">({Math.round(validationProgress)}%)</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    Validar {contactsWithPhone.length} números
                  </>
                )}
              </Button>

              {isValidating && <Progress value={validationProgress} className="h-2" />}

              {validationResults.length > 0 && (
                <div className="space-y-2">
                  <div className="flex gap-2 flex-wrap">
                    <span className="pill pill--success tabular-nums">
                      <CheckCircle2 className="w-3 h-3" /> {validCount} com WhatsApp
                    </span>
                    <span className="pill pill--danger tabular-nums">
                      <XCircle className="w-3 h-3" /> {invalidCount} sem WhatsApp
                    </span>
                    <span className="pill pill--soft tabular-nums">
                      {validationResults.length > 0 ? Math.round((validCount / validationResults.length) * 100) : 0}% válidos
                    </span>
                  </div>

                  {invalidCount > 0 && (
                    <div className="border border-[var(--via-navy-08)] rounded-xl overflow-hidden">
                      <button
                        onClick={() => setShowInvalid((value) => !value)}
                        className="w-full flex items-center justify-between px-3 py-2 bg-[var(--via-navy-03)] hover:bg-[var(--via-navy-06)] transition-colors text-xs font-medium text-muted-foreground"
                      >
                        <span>Ver números sem WhatsApp <span className="font-mono tabular-nums">({invalidCount})</span></span>
                        {showInvalid ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                      {showInvalid && (
                        <div className="max-h-[150px] overflow-y-auto">
                          {invalidResults.map((result, index) => (
                            <div key={index} className="flex items-center gap-2 px-3 py-1.5 border-t border-[var(--via-navy-06)]">
                              <XCircle className="w-3 h-3 text-destructive flex-shrink-0" />
                              <span className="text-xs font-mono text-muted-foreground">{result.originalPhone}</span>
                              <span className="text-xs text-[var(--via-ink-3)] font-mono ml-auto">{result.phone}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <Button
            className="w-full gap-2"
            data-via-event="gerar_lista" onClick={handleGenerateList}
            disabled={isGenerating || channelCount === 0}
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Gerando lista...
              </>
            ) : (
              <>
                <ListPlus className="w-4 h-4" />
                {channel === "whatsapp" && validationDone
                  ? `Gerar lista com ${validCount} números válidos`
                  : `Gerar lista com ${channelCountLabel(channel, channelCount)}`}
              </>
            )}
          </Button>

          {!validationDone && channel === "whatsapp" && instanceId && (
            <p className="text-[11px] text-muted-foreground text-center">
              Recomendado: valide os números antes de gerar a lista.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
