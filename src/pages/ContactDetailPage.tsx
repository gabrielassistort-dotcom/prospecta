import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AlertTriangle, ArrowLeft, Briefcase, Copy, ExternalLink, Globe, Instagram, Linkedin, Loader2, Mail,
  Layers, MapPin, MessageCircle, Phone, Tag, Trash2, Users,
} from "lucide-react";
import { toast } from "sonner";
import { explicarErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { LeadStatusSelect } from "@/components/contacts/LeadStatusSelect";
import { AssignOwnerSelect } from "@/components/contacts/OwnerControls";
import { ContactConsentCard } from "@/components/contacts/ContactConsentCard";
import { cn } from "@/lib/utils";
import { BrandIcon } from "@/components/brand/brand-icon";
import { sourceLabel } from "@/lib/providers";
import { contactExtras, hasPhone, initials, instagramUrl, isAwaitingReply, otherCustomFields, parseDecisores, safeUrl } from "@/lib/contactFields";
import { useContactDetail, useContactMessages, MESSAGES_LIMIT, type ContactMessage } from "@/hooks/useContactDetail";
import { useContactActions } from "@/hooks/useContactActions";

// marca: rede ou canal com logo oficial no brand-icon (DS Viver de IA); sem marca, ícone genérico.
type InfoRowProps = { icon: typeof Mail; marca?: string; label: string; value: string; href?: string; canCopy?: boolean };

function InfoRow({ icon: Icon, marca, label, value, href, canCopy }: InfoRowProps) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiado`);
    } catch {
      toast.error("Não deu para copiar. Selecione o texto e copie à mão.");
    }
  };
  return (
    <div className="flex items-center gap-2 text-sm">
      {marca ? (
        <span aria-hidden className="inline-flex shrink-0"><BrandIcon id={marca} size={16} /></span>
      ) : (
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      )}
      <span className="sr-only">{label}:</span>
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="truncate text-foreground underline-offset-4 hover:underline">{value}</a>
      ) : (
        <span className="truncate text-foreground">{value}</span>
      )}
      {canCopy && (
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={copy} aria-label={`Copiar ${label.toLowerCase()}`}>
          <Copy className="h-3 w-3" />
        </Button>
      )}
    </div>
  );
}

function MessageBubble({ message }: { message: ContactMessage }) {
  const isInbound = message.direction === "inbound";
  const failed = message.status === "failed" || !!message.error_message;
  return (
    <li className={cn("flex", isInbound ? "justify-start" : "justify-end")}>
      <div className={cn(
        "max-w-[80%] rounded-xl px-3 py-2 text-sm",
        isInbound ? "bg-[var(--via-navy-04)] text-foreground" : "bg-primary text-primary-foreground",
        failed && "border border-destructive/40",
      )}>
        <p className="whitespace-pre-wrap break-words">{message.content || (message.media_url ? "(arquivo de mídia)" : "(mensagem vazia)")}</p>
        <p className={cn("mt-1 font-mono text-[13px] tabular-nums", isInbound ? "text-[var(--via-ink-3)]" : "text-primary-foreground/70")}>
          {isInbound ? "Recebida" : "Enviada"} · {message.channel} · {format(new Date(message.created_at), "dd/MM/yyyy HH:mm")}
          {!isInbound && message.status && ` · ${message.status}`}
        </p>
        {message.error_message && (
          <p className="mt-1 flex items-start gap-1 text-[11px] text-destructive">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{message.error_message}
          </p>
        )}
      </div>
    </li>
  );
}

function MessagesCard({ contactId }: { contactId: string }) {
  const { data: messages = [], isLoading, error, refetch } = useContactMessages(contactId);
  return (
    <section className="glass-card p-5" aria-labelledby="messages-title">
      <h2 id="messages-title" className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
        <MessageCircle className="h-4 w-4 text-muted-foreground" /> Histórico de mensagens
        {messages.length > 0 && <span className="font-mono text-xs font-normal tabular-nums text-[var(--via-ink-3)]">({messages.length})</span>}
      </h2>
      {isLoading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-2/3" />)}</div>
      ) : error ? (
        <div className="text-sm text-destructive">
          Não deu para carregar as mensagens. {explicarErro(error)}{" "}
          <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button>
        </div>
      ) : messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma mensagem trocada com este contato ainda.</p>
      ) : (
        <>
          {messages.length >= MESSAGES_LIMIT && (
            <p className="mb-2 font-mono text-xs tabular-nums text-[var(--via-ink-3)]">Mostrando as {MESSAGES_LIMIT} mensagens mais recentes.</p>
          )}
          <ul className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
            {messages.map((m) => <MessageBubble key={m.id} message={m} />)}
          </ul>
        </>
      )}
    </section>
  );
}

function DetailSkeleton() {
  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center gap-4">
        <Skeleton className="h-16 w-16 rounded-full" />
        <div className="space-y-2"><Skeleton className="h-6 w-56" /><Skeleton className="h-4 w-40" /></div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Skeleton className="h-40" /><Skeleton className="h-40" />
      </div>
    </div>
  );
}

export default function ContactDetailPage() {
  const { contactId } = useParams<{ contactId: string }>();
  const navigate = useNavigate();
  const { data: contact, isLoading, error } = useContactDetail(contactId);
  const { updateStatus, assignOwner, enrich, remove } = useContactActions();
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (isLoading) return <DetailSkeleton />;

  if (error || !contact) {
    return (
      <div className="glass-card mx-auto max-w-md p-8 text-center">
        <p className="eyebrow mb-1">Contato</p>
        <h1 className="text-[30px] font-medium tracking-[-0.025em] text-foreground">{error ? "Não deu para abrir o contato" : "Contato não encontrado"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{error ? explicarErro(error) : "Ele pode ter sido excluído."}</p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/contacts"><ArrowLeft className="mr-2 h-4 w-4" />Voltar para contatos</Link>
        </Button>
      </div>
    );
  }

  const x = contactExtras(contact);
  const extraFields = otherCustomFields(contact);
  const decisores = parseDecisores(contact.custom_fields);
  const backTo = contact.list ? `/lists/${contact.list.id}` : "/contacts";
  const digits = contact.phone.replace(/\D/g, "");
  const socials = [
    x.linkedin && { icon: Linkedin, marca: "linkedin", label: "LinkedIn", value: x.linkedin.replace(/^https?:\/\/(www\.)?/, ""), href: safeUrl(x.linkedin) },
    x.instagram && { icon: Instagram, marca: "instagram", label: "Instagram", value: x.instagram.startsWith("@") || x.instagram.includes("/") ? x.instagram : `@${x.instagram}`, href: instagramUrl(x.instagram) },
    x.website && { icon: Globe, marca: undefined, label: "Site", value: x.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), href: safeUrl(x.website) },
  ].filter((s): s is { icon: typeof Mail; marca: string | undefined; label: string; value: string; href: string | undefined } => !!s);

  const handleDelete = async () => {
    try {
      await remove.mutateAsync(contact.id);
      setConfirmDelete(false);
      navigate(backTo);
    } catch {
      // o aviso de erro já sai no onError do hook; o diálogo fica aberto para tentar de novo
    }
  };

  return (
    <div className="max-w-4xl space-y-6 animate-fade-in-up">
      <Link to={backTo} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> {contact.list ? contact.list.name : "Contatos"}
      </Link>

      <header className="flex flex-wrap items-start gap-4">
        <Avatar className="h-16 w-16">
          {x.profilePic && <AvatarImage src={safeUrl(x.profilePic)} alt="" />}
          <AvatarFallback className="bg-primary text-lg font-medium text-primary-foreground">{initials(contact.name)}</AvatarFallback>
        </Avatar>
        <PageHeader
          className="mb-0 min-w-0 flex-1"
          eyebrow="Contato"
          title={contact.name || "Sem nome"}
          description={
            <span className="block">
              {(x.title || contact.company) && (
                <span className="block">{[x.title, contact.company].filter(Boolean).join(" · ")}</span>
              )}
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <span className="pill pill--soft">{sourceLabel(contact.source || "manual")}</span>
                <span className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">score {contact.score}</span>
                {contact.is_blacklisted && <span className="pill pill--danger">na lista de bloqueio</span>}
                {contact.whatsapp_valid === true && <span className="pill pill--success">WhatsApp válido</span>}
                {contact.whatsapp_valid === false && <span className="pill pill--danger">WhatsApp inválido</span>}
                {isAwaitingReply(contact) && (
                  <Link to={`/mensagens/inbox?contato=${contact.id}`} className="pill pill--solid hover:opacity-90">aguardando sua resposta</Link>
                )}
              </span>
              {(contact.first_outbound_at || contact.first_reply_at) && (
                <span className="mt-2 block font-mono text-[12px] tabular-nums text-[var(--via-ink-3)]">
                  {contact.first_outbound_at && `1ª abordagem ${format(new Date(contact.first_outbound_at), "dd/MM/yyyy HH:mm")}`}
                  {contact.first_outbound_at && contact.first_reply_at && " · "}
                  {contact.first_reply_at && `1ª resposta ${format(new Date(contact.first_reply_at), "dd/MM/yyyy HH:mm")}`}
                </span>
              )}
            </span>
          }
          actions={<div className="flex flex-wrap items-center gap-2">
          <LeadStatusSelect
            value={contact.status}
            onChange={(s) => updateStatus.mutate({ ids: [contact.id], status: s })}
            disabled={updateStatus.isPending}
            className="h-9"
          />
          <AssignOwnerSelect
            value={contact.owner_id ?? null}
            onAssign={(ownerId, ownerLabel) => assignOwner.mutate({ ids: [contact.id], ownerId, ownerLabel })}
            disabled={assignOwner.isPending}
            className="h-9"
          />
          <Button variant="outline" size="sm" className="gap-1.5" disabled={enrich.isPending} onClick={() => enrich.mutate([contact.id])}>
            {enrich.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
            Enriquecer
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)} aria-label="Excluir contato">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>}
        />
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="glass-card space-y-3 p-5" aria-labelledby="info-title">
          <h2 id="info-title" className="text-sm font-medium text-foreground">Dados de contato</h2>
          {hasPhone(contact.phone) && <InfoRow icon={Phone} label="Telefone" value={contact.phone} canCopy />}
          {hasPhone(contact.phone) && (
            <InfoRow icon={MessageCircle} marca="whatsapp" label="WhatsApp" value="Abrir conversa no WhatsApp" href={`https://wa.me/${digits}`} />
          )}
          {x.email && <InfoRow icon={Mail} label="E-mail" value={x.email} canCopy />}
          {x.companyPhone && <InfoRow icon={Phone} label="Telefone da empresa" value={x.companyPhone} canCopy />}
          {x.companyEmail && <InfoRow icon={Mail} label="E-mail da empresa" value={x.companyEmail} canCopy />}
          {contact.company && <InfoRow icon={Briefcase} label="Empresa" value={contact.company} />}
          {contact.city && <InfoRow icon={MapPin} label="Cidade" value={contact.city} />}
          {contact.list && (
            <div className="flex items-center gap-2 text-sm">
              <Users className="h-4 w-4 text-muted-foreground" aria-hidden />
              <Link to={`/lists/${contact.list.id}`} className="text-foreground underline-offset-4 hover:underline">{contact.list.name}</Link>
            </div>
          )}
          {!hasPhone(contact.phone) && !x.email && (
            <p className="text-sm text-muted-foreground">Sem telefone nem e-mail. Use “Enriquecer” para procurar nas fontes conectadas.</p>
          )}
          {x.enrichedAt && (
            <p className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">Enriquecido em {format(new Date(x.enrichedAt), "dd MMM yyyy, HH:mm", { locale: ptBR })}</p>
          )}
        </section>

        <section className="glass-card space-y-3 p-5" aria-labelledby="social-title">
          <h2 id="social-title" className="text-sm font-medium text-foreground">Redes e site</h2>
          {socials.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma rede social encontrada para este contato.</p>
          ) : socials.map((s) => (
            <InfoRow key={s.label} icon={s.icon} marca={s.marca} label={s.label} value={s.value} href={s.href} />
          ))}
          {x.followers && <p className="font-mono text-xs tabular-nums text-muted-foreground">{x.followers} seguidores</p>}
          {x.bio && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{x.bio}</p>}
          {(contact.tags ?? []).length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {(contact.tags ?? []).map((t) => (
                <span key={t} className="pill pill--soft text-muted-foreground">
                  <Tag className="h-2.5 w-2.5" />{t}
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      <ContactConsentCard contact={contact} />

      {decisores.length > 0 && (
        <section className="glass-card p-5" aria-labelledby="decisores-title">
          <h2 id="decisores-title" className="text-sm font-medium text-foreground">Sócios na Receita</h2>
          <p className="mb-3 text-xs text-muted-foreground">Quadro societário do CNPJ. Quem decide costuma estar aqui.</p>
          <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
            {decisores.map((d) => (
              <li key={`${d.nome}-${d.qualificacao}`} className="flex items-center justify-between gap-3 border-b border-[var(--via-navy-06)] py-1.5 text-sm">
                <span className="truncate font-medium text-foreground">{d.nome}</span>
                {d.qualificacao && <span className="pill shrink-0">{d.qualificacao.toLowerCase()}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {extraFields.length > 0 && (
        <section className="glass-card p-5" aria-labelledby="extra-title">
          <h2 id="extra-title" className="mb-3 text-sm font-medium text-foreground">Campos extras</h2>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
            {extraFields.map(([key, value]) => (
              <div key={key} className="flex justify-between gap-3 border-b border-[var(--via-navy-06)] py-1.5 text-sm">
                <dt className="capitalize text-muted-foreground">{key.replace(/_/g, " ")}</dt>
                <dd className="max-w-[60%] truncate text-right font-medium text-foreground" title={value}>
                  {safeUrl(value) && /^https?:\/\//i.test(value)
                    ? <a href={safeUrl(value)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">abrir <ExternalLink className="h-3 w-3" /></a>
                    : value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <MessagesCard contactId={contact.id} />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {contact.name || "este contato"}?</AlertDialogTitle>
            <AlertDialogDescription>
              O contato e os dados dele serão apagados da base. Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
              disabled={remove.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
