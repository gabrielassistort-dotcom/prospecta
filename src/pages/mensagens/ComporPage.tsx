// Abordagem 1 a 1: escolher contatos, gerar 3 aberturas com IA, revisar e enviar por WhatsApp ou e-mail.
// Instagram é tarefa manual: em vez de enviar, cria a tarefa (sdr_tasks) com a mensagem escolhida.
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, Mail, MessageCircle, Send, Users, CheckCircle2, RefreshCw, ArrowLeft, ListTodo } from "lucide-react";
import { BrandIcon } from "@/components/brand/brand-icon";
import PageHeader from "@/components/layout/PageHeader";
import { toast } from "sonner";
import { toastErro, explicarErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { asRecord, chunk, cfString, hasPhone } from "@/lib/contactFields";
import {
  invokeOutreach, isChannelReady, useComposeContacts, useContactListOptions, useOutreachChannels,
  type ComposeContact,
} from "@/hooks/useOutreachMessages";
import { emailOf } from "@/components/mensagens/outreach";
import { ChannelReadiness } from "@/components/mensagens/ChannelReadiness";
import { ContactPicker } from "@/components/mensagens/ContactPicker";
import { OpenerReview, type SendState } from "@/components/mensagens/OpenerReview";
import { contactBlockReason, SKIP_REASON_LABEL, splitByCompliance, type BlockReason } from "@/components/mensagens/sendCompliance";
import { useComposeBlocked, useSuppressedPhones } from "@/components/mensagens/useComposeBlocked";
import { SendRiskNotice } from "@/components/instances/SendRiskNotice";
import { buildSendContacts, nextVariant, variantAt } from "@/components/mensagens/openerVariant";

type Channel = "whatsapp" | "email" | "instagram";
type Step = "select" | "review" | "results";

// Lotes pequenos: o WhatsApp espera 3 a 8 s entre mensagens e a função tem limite de tempo.
const WA_BATCH = 10;
const EMAIL_BATCH = 50;
const OPENER_BATCH = 25;
const MAX_SELECTION = 100;

// variants[i] é o rótulo (A, B, C) de openers[i]; vai de volta no envio como opener_variant.
interface OpenerResult { contact_id: string; openers: string[]; variants?: string[]; error?: string }
interface BulkResult {
  sent: number; failed: number; skipped: number; pending: string[];
  results: Array<{ contact_id: string; success: boolean; skipped?: boolean; reason?: string; error?: string | null; row_id?: string | null }>;
}

// Pulado pelo servidor: o rótulo curto do motivo quando ele é conhecido, senão o texto do servidor.
function skipText(r: { skipped?: boolean; reason?: string; error?: string | null }): string | undefined {
  const label = r.skipped && r.reason ? (SKIP_REASON_LABEL as Record<string, string>)[r.reason] : undefined;
  return label ?? r.error ?? undefined;
}

function whatsappOf(c: ComposeContact): string {
  const cf = asRecord(c.custom_fields);
  return hasPhone(c.phone) ? c.phone : cfString(cf, "whatsapp");
}

function instagramOf(c: ComposeContact): string {
  const handle = cfString(asRecord(c.custom_fields), "instagram").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@/, "");
  return handle ? `@${handle}` : "";
}

// Tarefa de DM no Instagram: o SDR abre o perfil, cola a mensagem e marca como feita em Tarefas.
async function createInstagramTasks(items: Array<{ contact: ComposeContact; text: string }>): Promise<number> {
  if (!items.length) return 0;
  const now = new Date().toISOString();
  const { data: auth } = await supabase.auth.getUser();
  const rows = items.map(({ contact, text }) => ({
    contact_id: contact.id,
    type: "instagram_dm",
    title: `DM no Instagram para ${contact.name}${instagramOf(contact) ? ` (${instagramOf(contact)})` : ""}`,
    body: text,
    due_at: now,
    owner_id: auth.user?.id ?? null,
  }));
  const { error } = await supabase.from("sdr_tasks").insert(rows);
  if (error) throw new Error(`Não consegui criar as tarefas: ${error.message}`);
  return rows.length;
}

export default function ComporPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: channels, isLoading: loadingChannels } = useOutreachChannels();
  const { data: lists = [] } = useContactListOptions();

  const [channel, setChannel] = useState<Channel>("whatsapp");
  const [instanceId, setInstanceId] = useState("");
  const [listId, setListId] = useState("");
  const [status, setStatus] = useState("novo");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hint, setHint] = useState("");
  const [subject, setSubject] = useState("");
  const [openers, setOpeners] = useState<Record<string, OpenerResult>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  // Variante de origem do texto de cada contato (a sugestão escolhida), mesmo depois de editado.
  const [variants, setVariants] = useState<Record<string, string | undefined>>({});
  const [sendStates, setSendStates] = useState<Record<string, SendState>>({});
  const [step, setStep] = useState<Step>("select");
  const [busy, setBusy] = useState<"openers" | "bulk" | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [summary, setSummary] = useState({ sent: 0, failed: 0, skipped: 0 });

  const { data: loaded = [], isLoading: loadingContacts } = useComposeContacts({ listId, status, search: deferredSearch });
  const { data: blockedExtra = [] } = useComposeBlocked({ listId, status, search: deferredSearch });
  const addressOf = (c: ComposeContact) => (channel === "whatsapp" ? whatsappOf(c) : channel === "email" ? emailOf(c.custom_fields) : instagramOf(c));
  const withAddress = useMemo(
    () => loaded.filter((c) => (channel === "whatsapp" ? !!whatsappOf(c) : channel === "email" ? !!emailOf(c.custom_fields) : !!instagramOf(c))),
    [loaded, channel],
  );
  // Mesma regra do servidor: perdido, telefone geral da empresa e número na supressão não podem ser marcados.
  const { data: suppressed } = useSuppressedPhones(withAddress.map(whatsappOf), channel === "whatsapp");
  const split = useMemo(
    () => splitByCompliance(withAddress, (c) => (channel === "whatsapp" ? whatsappOf(c) : ""), (c) => c, suppressed ?? new Set<string>()),
    [withAddress, channel, suppressed],
  );
  const eligible = split.allowed;
  const blocked = useMemo(() => {
    const seen = new Set(split.blocked.map((b) => b.item.id));
    const extra = blockedExtra
      .filter((c) => !seen.has(c.id))
      .map((c) => ({ contact: c, reason: (contactBlockReason(c) ?? "bloqueado") as BlockReason }));
    return [...split.blocked.map((b) => ({ contact: b.item, reason: b.reason })), ...extra];
  }, [split, blockedExtra]);
  const byId = useMemo(() => new Map(loaded.map((c) => [c.id, c])), [loaded]);
  const allowedIds = useMemo(() => new Set(eligible.map((c) => c.id)), [eligible]);
  const reviewList = [...selected].filter((id) => allowedIds.has(id)).map((id) => byId.get(id)).filter((c): c is ComposeContact => !!c);
  const isTaskChannel = channel === "instagram";
  const ready = isTaskChannel || isChannelReady(channel, channels);
  const connected = channels?.connectedInstances ?? [];
  const effectiveInstance = instanceId || connected[0]?.id || "";
  const effectiveInstanceName = connected.find((i) => i.id === effectiveInstance);
  const channelLabel = channel === "whatsapp" ? "telefone" : channel === "email" ? "e-mail" : "Instagram";

  const resetFlow = () => {
    setSelected(new Set()); setOpeners({}); setTexts({}); setVariants({}); setSendStates({}); setStep("select");
  };
  const switchChannel = (c: Channel) => { if (c !== channel) { setChannel(c); resetFlow(); } };

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else if (next.size >= MAX_SELECTION) toast.warning(`Marque no máximo ${MAX_SELECTION} contatos por vez.`);
    else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected((prev) => {
    if (eligible.length && eligible.every((c) => prev.has(c.id))) return new Set();
    if (eligible.length > MAX_SELECTION) toast.info(`Marcados os ${MAX_SELECTION} primeiros.`);
    return new Set(eligible.slice(0, MAX_SELECTION).map((c) => c.id));
  });

  const generate = async () => {
    const ids = [...selected].filter((id) => allowedIds.has(id));
    if (!ids.length) return;
    setBusy("openers");
    setProgress({ done: 0, total: ids.length });
    try {
      const merged: Record<string, OpenerResult> = {};
      // A function para antes do limite de tempo e devolve em `pending` quem ficou: volta para a fila.
      const queue = chunk(ids, OPENER_BATCH);
      while (queue.length) {
        const part = queue.shift()!;
        const data = await invokeOutreach<{ results: OpenerResult[]; pending?: string[]; warning?: string }>("generate-opener", {
          // Instagram usa o tom curto do WhatsApp (DM).
          contact_ids: part, template_hint: hint, channel: channel === "email" ? "email" : "whatsapp",
        });
        for (const r of data.results ?? []) merged[r.contact_id] = r;
        const pending = data.pending ?? [];
        setProgress((p) => ({ ...p, done: p.done + part.length - pending.length }));
        if (data.warning) { toast.warning(data.warning); break; }
        if (pending.length) queue.unshift(pending);
      }
      setOpeners(merged);
      // Quem ainda não tinha texto começa com a 1ª sugestão (variante A); quem já tinha mantém o texto e a origem.
      const fresh = ids.filter((id) => !texts[id] && merged[id]?.openers[0]);
      setTexts((prev) => ({ ...prev, ...Object.fromEntries(fresh.map((id) => [id, merged[id].openers[0]])) }));
      setVariants((prev) => ({ ...prev, ...Object.fromEntries(fresh.map((id) => [id, variantAt(merged[id], 0)])) }));
      setStep("review");
    } catch (e) {
      toastErro("gerar as mensagens", e);
    } finally {
      setBusy(null);
    }
  };

  // Entra no lote quem tem texto e ainda não foi. Quem falhou com linha gravada usa "Tentar de novo"
  // (reenvia a mesma linha), para não duplicar na Fila.
  const isQueued = (c: ComposeContact) => {
    const st = sendStates[c.id];
    if (!(texts[c.id] || "").trim() || st?.state === "sent" || st?.state === "skipped") return false;
    return !(st?.state === "failed" && st.rowId);
  };

  const sendFn = channel === "whatsapp" ? "outreach-send" : "email-send";
  const extraBody = () => (channel === "whatsapp"
    ? { instance_id: effectiveInstance || undefined }
    : { subject: subject.trim() || "Olá" });

  const createTasksFor = async (items: ComposeContact[]) => {
    setSendStates((s) => ({ ...s, ...Object.fromEntries(items.map((c) => [c.id, { state: "sending" } as SendState])) }));
    try {
      const n = await createInstagramTasks(items.map((c) => ({ contact: c, text: texts[c.id].trim() })));
      setSendStates((s) => ({ ...s, ...Object.fromEntries(items.map((c) => [c.id, { state: "sent" } as SendState])) }));
      toast.success(`${n} tarefa${n === 1 ? "" : "s"} criada${n === 1 ? "" : "s"}. Estão em Tarefas.`);
      queryClient.invalidateQueries({ queryKey: ["sdr-tasks"] });
      return n;
    } catch (e) {
      const msg = explicarErro(e);
      setSendStates((s) => ({ ...s, ...Object.fromEntries(items.map((c) => [c.id, { state: "failed", error: msg } as SendState])) }));
      toastErro("criar as tarefas", e);
      return 0;
    }
  };

  const sendOne = async (c: ComposeContact) => {
    const text = (texts[c.id] || "").trim();
    if (!text) return;
    if (isTaskChannel) { await createTasksFor([c]); return; }
    // Se já falhou antes, reenvia a mesma linha (assim ela sai da Fila) com o texto editado.
    const retryId = sendStates[c.id]?.state === "failed" ? sendStates[c.id]?.rowId : undefined;
    setSendStates((s) => ({ ...s, [c.id]: { state: "sending" } }));
    try {
      const r = await invokeOutreach<{ success: boolean; skipped?: boolean; reason?: string; error?: string; row_id?: string | null }>(sendFn, {
        action: "send_single", contacts: buildSendContacts([c.id], texts, variants), origin: "compor",
        ...(retryId ? { retry_message_id: retryId } : {}), ...extraBody(),
      });
      setSendStates((s) => ({ ...s, [c.id]: { state: r.success ? "sent" : r.skipped ? "skipped" : "failed", error: r.skipped ? skipText(r) : r.error ? explicarErro(r.error) : undefined, rowId: r.row_id ?? retryId } }));
      if (r.success) toast.success(`Enviada para ${c.name}`);
      else if (r.skipped) toast.info(skipText(r) || "Mensagem não enviada.");
      else toastErro("enviar a mensagem", r.error);
    } catch (e) {
      const msg = explicarErro(e);
      setSendStates((s) => ({ ...s, [c.id]: { state: "failed", error: msg } }));
      toastErro("enviar a mensagem", e);
    } finally {
      queryClient.invalidateQueries({ queryKey: ["outreach-messages"] });
    }
  };

  const sendAll = async () => {
    const queue = reviewList.filter(isQueued);
    if (!queue.length) { toast.error("Nenhuma mensagem pronta para enviar."); return; }
    if (isTaskChannel) {
      setBusy("bulk");
      const n = await createTasksFor(queue);
      setBusy(null);
      if (n) { setSummary({ sent: n, failed: 0, skipped: 0 }); setStep("results"); }
      return;
    }
    setBusy("bulk");
    setProgress({ done: 0, total: queue.length });
    const totals = { sent: 0, failed: 0, skipped: 0 };
    let rest = buildSendContacts(queue.map((c) => c.id), texts, variants);
    try {
      while (rest.length) {
        const part = rest.slice(0, channel === "whatsapp" ? WA_BATCH : EMAIL_BATCH);
        setSendStates((s) => ({ ...s, ...Object.fromEntries(part.map((p) => [p.contact_id, { state: "sending" } as SendState])) }));
        const data = await invokeOutreach<BulkResult>(sendFn, { action: "send_bulk", contacts: part, origin: "compor", ...extraBody() });
        setSendStates((s) => {
          const next = { ...s };
          for (const r of data.results) {
            next[r.contact_id] = { state: r.success ? "sent" : r.skipped ? "skipped" : "failed", error: r.skipped ? skipText(r) : r.error ? explicarErro(r.error) : undefined, rowId: r.row_id ?? undefined };
          }
          for (const id of data.pending) next[id] = { state: "failed", error: "Ficou para a próxima rodada." };
          return next;
        });
        totals.sent += data.sent; totals.failed += data.failed; totals.skipped += data.skipped;
        const pending = new Set(data.pending);
        rest = [...part.filter((p) => pending.has(p.contact_id)), ...rest.slice(part.length)];
        setProgress((p) => ({ ...p, done: p.done + part.length - pending.size }));
      }
      setSummary(totals);
      setStep("results");
    } catch (e) {
      toastErro("enviar as mensagens", e);
      setSendStates((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.state === "sending" ? { state: "failed", error: "Envio interrompido." } : v])));
    } finally {
      setBusy(null);
      queryClient.invalidateQueries({ queryKey: ["outreach-messages"] });
      queryClient.invalidateQueries({ queryKey: ["outreach-compose-contacts"] });
    }
  };

  const readyToSend = reviewList.filter(isQueued).length;

  return (
    <div className="space-y-6 animate-fade-in-up max-w-5xl">
      <PageHeader
        className="mb-0"
        eyebrow="Mensagens"
        title="Compor abordagem"
        description="Primeira mensagem personalizada, um contato por vez ou em lote pequeno."
        actions={
          <div className="inline-flex rounded-xl border border-[var(--via-navy-08)] p-0.5 bg-[var(--via-navy-03)]" role="tablist" aria-label="Canal">
            <ChannelTab active={channel === "whatsapp"} onClick={() => switchChannel("whatsapp")} icon={<BrandIcon id="whatsapp" size={14} />} label="WhatsApp" />
            <ChannelTab active={channel === "email"} onClick={() => switchChannel("email")} icon={<Mail className="h-3.5 w-3.5" />} label="E-mail" />
            <ChannelTab active={channel === "instagram"} onClick={() => switchChannel("instagram")} icon={<BrandIcon id="instagram" size={14} />} label="Instagram (tarefa manual)" />
          </div>
        }
      />

      {!loadingChannels && channels && channel !== "instagram" && <ChannelReadiness channel={channel} channels={channels} />}
      {channel === "instagram" && (
        <p className="flex items-start gap-2 rounded-xl border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] p-3 text-xs text-muted-foreground">
          <ListTodo className="h-4 w-4 shrink-0 text-foreground" strokeWidth={1.75} />
          Nada é enviado daqui. Cada mensagem vira uma tarefa de DM em Tarefas: abra o perfil, cole o texto e marque como feita.
        </p>
      )}

      <ol className="flex items-center gap-2 text-xs" aria-label="Etapas">
        <StepPill active={step === "select"} done={step !== "select"} label="1. Escolher contatos" />
        <ChevronRight className="h-3 w-3 text-muted-foreground" aria-hidden />
        <StepPill active={step === "review"} done={step === "results"} label="2. Revisar mensagens" />
        <ChevronRight className="h-3 w-3 text-muted-foreground" aria-hidden />
        <StepPill active={step === "results"} done={false} label="3. Resultado" />
      </ol>

      {step === "select" && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2"><Users className="h-4 w-4" /> Quem vai receber</CardTitle>
              <CardDescription>Quem pediu para sair, está bloqueado ou na supressão aparece desabilitado com o motivo. Só entra quem tem {channelLabel}.</CardDescription>
            </CardHeader>
            <CardContent>
              <ContactPicker
                lists={lists} listId={listId} status={status} search={search}
                onListChange={(v) => { setListId(v); setSelected(new Set()); }}
                onStatusChange={(v) => { setStatus(v); setSelected(new Set()); }}
                onSearchChange={setSearch}
                contacts={eligible} totalLoaded={loaded.length - split.blocked.length} isLoading={loadingContacts} blocked={blocked}
                selected={selected} onToggle={toggle} onToggleAll={toggleAll}
                channelLabel={channelLabel} addressOf={addressOf}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2"><MessageCircle className="h-4 w-4" /> O que a IA precisa saber</CardTitle>
              <CardDescription>Quem você é e o que oferece. Ela usa isso junto com os dados de cada contato.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Textarea value={hint} onChange={(e) => setHint(e.target.value)} className="text-sm min-h-[96px]"
                placeholder="Ex.: Sou a Ana, da Clínica Sorriso. Oferecemos avaliação gratuita para empresas com mais de 20 funcionários."
                aria-label="Contexto para a IA" />
              <div className="space-y-3">
                {channel === "whatsapp" ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium" htmlFor="compor-instancia">Enviar pelo número</label>
                    <Select value={effectiveInstance} onValueChange={setInstanceId} disabled={!connected.length}>
                      <SelectTrigger id="compor-instancia"><SelectValue placeholder="Nenhum número conectado" /></SelectTrigger>
                      <SelectContent>
                        {(channels?.instances ?? []).map((i) => (
                          <SelectItem key={i.id} value={i.id} disabled={i.status !== "connected"}>
                            {i.name || i.instance_name}{i.phone_number ? ` · ${i.phone_number}` : ""}{i.status !== "connected" ? " (desconectado)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : channel === "instagram" ? (
                  <p className="text-xs text-muted-foreground">A IA escreve uma DM curta. Você revisa e cria a tarefa; o envio é manual no Instagram.</p>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium" htmlFor="compor-assunto">Assunto do e-mail</label>
                    <Input id="compor-assunto" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Uma ideia para a equipe de vocês" />
                    {channels?.resendFromEmail && (
                      <p className="text-[11px] text-[var(--via-ink-3)]">Sai como {channels.resendFromName ? `${channels.resendFromName} <${channels.resendFromEmail}>` : channels.resendFromEmail}</p>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {channel === "whatsapp" && effectiveInstanceName && (
            <SendRiskNotice
              instances={[{ id: effectiveInstanceName.id, name: effectiveInstanceName.name || effectiveInstanceName.instance_name }]}
              planned={reviewList.length}
            />
          )}

          <Button size="lg" className="w-full" disabled={!reviewList.length || busy !== null || !ready} onClick={generate}>
            {busy === "openers"
              ? <><Loader2 className="h-4 w-4 animate-spin mr-2" /> Escrevendo <span className="mx-1 font-mono tabular-nums">{progress.done} de {progress.total}</span>...</>
              : <><MessageCircle className="h-4 w-4 mr-2" /> Gerar mensagens para {reviewList.length} contato{reviewList.length === 1 ? "" : "s"}</>}
          </Button>
        </>
      )}

      {step === "review" && (
        <>
          <Card>
            <CardHeader className="pb-3 flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="text-sm">Revise antes de enviar</CardTitle>
                <CardDescription>Escolha uma das 3 sugestões ou escreva a sua. Nada sai sem você clicar.</CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setStep("select")} disabled={busy !== null} className="gap-1"><ArrowLeft className="h-3.5 w-3.5" /> Voltar</Button>
            </CardHeader>
            <CardContent>
              <ScrollArea className="h-[460px] pr-3">
                <div className="space-y-3">
                  {reviewList.map((c) => (
                    <OpenerReview
                      key={c.id}
                      contact={c}
                      address={addressOf(c)}
                      openers={openers[c.id]?.openers ?? []}
                      error={openers[c.id]?.error}
                      value={texts[c.id] ?? ""}
                      onChange={(t) => {
                        setTexts((prev) => ({ ...prev, [c.id]: t }));
                        setVariants((prev) => ({ ...prev, [c.id]: nextVariant(prev[c.id], t, openers[c.id]) }));
                      }}
                      onSend={() => sendOne(c)}
                      sendState={sendStates[c.id]}
                      isBusy={busy !== null || !ready}
                      {...(isTaskChannel ? { actionLabel: "Criar tarefa", doneLabel: "Em Tarefas" } : {})}
                    />
                  ))}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>

          {busy === "bulk" && (
            <div className="space-y-1.5" aria-live="polite">
              <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} />
              <p className="text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{progress.done} de {progress.total}</span> enviadas.{channel === "whatsapp" ? " Há uma pausa de 3 a 8 segundos entre cada uma para proteger o número." : ""}
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={generate} disabled={busy !== null} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" /> Gerar de novo
            </Button>
            <Button size="lg" className="flex-1" disabled={busy !== null || !readyToSend || !ready} data-via-event="enviar_mensagens" onClick={sendAll}>
              {busy === "bulk"
                ? <><Loader2 className="h-4 w-4 animate-spin mr-2" /> {isTaskChannel ? "Criando tarefas..." : "Enviando..."}</>
                : isTaskChannel
                  ? <><ListTodo className="h-4 w-4 mr-2" /> Criar {readyToSend} tarefa{readyToSend === 1 ? "" : "s"} de DM</>
                  : <><Send className="h-4 w-4 mr-2" /> Enviar {readyToSend} mensage{readyToSend === 1 ? "m" : "ns"}</>}
            </Button>
          </div>
        </>
      )}

      {step === "results" && (
        <Card>
          <CardContent className="flex flex-col items-center py-12 gap-4 text-center">
            <CheckCircle2 className="h-14 w-14 text-success" strokeWidth={1.5} />
            <div>
              <p className="text-xl font-medium tracking-[-0.022em]">{isTaskChannel ? "Tarefas criadas" : "Abordagem concluída"}</p>
              <p className="text-sm text-muted-foreground mt-1 tabular-nums">
                {isTaskChannel
                  ? `${summary.sent} tarefa${summary.sent === 1 ? "" : "s"} de DM no Instagram. Estão em Tarefas, para enviar à mão.`
                  : `${summary.sent} enviada${summary.sent === 1 ? "" : "s"}`}
                {summary.failed > 0 && ` · ${summary.failed} com falha (estão na Fila para reenviar)`}
                {summary.skipped > 0 && ` · ${summary.skipped} pulada${summary.skipped === 1 ? "" : "s"}`}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <Button variant="outline" onClick={resetFlow}>Nova abordagem</Button>
              {!isTaskChannel && <Button variant="outline" onClick={() => navigate("/mensagens/enviados")}>Ver enviados</Button>}
              {summary.failed > 0 && <Button variant="outline" className="text-destructive" onClick={() => navigate("/mensagens/fila")}>Ver falhas</Button>}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ChannelTab({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      type="button" role="tab" aria-selected={active} onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors active:scale-[0.98]",
        active ? "bg-card text-foreground shadow-card" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {/* canal de marca com o logo oficial (DS Viver de IA); o rótulo é o nome acessível */}
      <span aria-hidden className="inline-flex">{icon}</span> {label}
    </button>
  );
}

function StepPill({ active, done, label }: { active: boolean; done: boolean; label: string }) {
  return (
    <li className={cn(
      "pill list-none",
      active ? "pill--solid" : done ? "pill--soft" : "text-muted-foreground",
    )} aria-current={active ? "step" : undefined}>
      {label}
    </li>
  );
}
