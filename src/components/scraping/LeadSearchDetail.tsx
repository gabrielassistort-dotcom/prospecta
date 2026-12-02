import { ArrowLeft, RefreshCw, CheckCircle2, AlertCircle, Clock, Layers, ExternalLink, Star, ListPlus, Building2, Users, ChevronDown, ChevronRight, Globe, Phone, Mail, MapPin, Briefcase, AlertTriangle, Copy, Calendar, Loader2, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { resultKey } from "@/lib/searchResults";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import PageHeader from "@/components/layout/PageHeader";
import MetricCard from "@/components/layout/MetricCard";
import { cn } from "@/lib/utils";
import { LeadSearch, LeadSearchResult, useLeadSearches } from "@/hooks/useLeadSearches";
import { useState, Fragment } from "react";
import GenerateListDialog from "./GenerateListDialog";
import { toast } from "sonner";
import { SOURCE_LABELS, sourceLabel } from "@/lib/providers";
import { parseSourceReports, reportPhone } from "@/lib/contactFields";
import type { Json } from "@/integrations/supabase/types";
import { BrandIcon } from "@/components/brand/brand-icon";

interface Props {
  search: LeadSearch;
  onBack: () => void;
}

const STEP_LABELS: Record<string, string> = {
  website_discovery: "sites e Maps",
  firecrawl: "scrape de sites",
  phone_waterfall: "telefone",
  persist_companies: "salvando empresas",
  ai_summaries: "resumos IA",
  update_contacts: "atualizando contatos",
};

const STEP_ORDER = ["website_discovery", "firecrawl", "phone_waterfall", "persist_companies", "ai_summaries", "update_contacts"];


const statusConfig: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  draft: { label: "rascunho", className: "bg-[var(--via-navy-04)] text-muted-foreground border-[var(--via-navy-08)]", icon: <Clock className="w-3 h-3" /> },
  pending: { label: "na fila", className: "bg-[var(--via-navy-04)] text-muted-foreground border-[var(--via-navy-08)]", icon: <Clock className="w-3 h-3" /> },
  running: { label: "buscando", className: "bg-[var(--via-navy-08)] text-foreground border-[var(--via-navy-12)]", icon: <RefreshCw className="w-3 h-3 animate-spin" /> },
  enriching: { label: "enriquecendo", className: "bg-[var(--via-navy-08)] text-foreground border-[var(--via-navy-12)]", icon: <Layers className="w-3 h-3 animate-pulse" /> },
  completed: { label: "concluída", className: "bg-card text-muted-foreground border-[var(--via-navy-10)]", icon: <CheckCircle2 className="w-3 h-3" /> },
  failed: { label: "falhou", className: "pill--danger", icon: <AlertCircle className="w-3 h-3" /> },
};

function formatDuration(ms: number | null): string {
  if (!ms) return "-";
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

// Build a wa.me link from a raw BR phone/whatsapp string
function waLink(raw: string): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("55") && digits.length > 11) {
    // already has country code
  } else if (digits.length === 10 || digits.length === 11) {
    digits = "55" + digits;
  }
  if (digits.length < 12) return null;
  return `https://wa.me/${digits}`;
}

function copyText(value: string, label: string) {
  navigator.clipboard?.writeText(value).then(
    () => toast.success(`${label} copiado`),
    () => toast.error("Não deu para copiar. Selecione o texto e copie à mão."),
  );
}

function ContactRow({
  icon, label, value, href, copyLabel,
}: { icon: React.ReactNode; label: string; value: string; href?: string | null; copyLabel?: string }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-2 text-xs group/row">
      {/* rede ou canal de marca leva o logo oficial (DS Viver de IA) */}
      <span aria-hidden className="text-muted-foreground shrink-0 inline-flex">{icon}</span>
      <span className="text-muted-foreground shrink-0 w-20">{label}</span>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="text-foreground underline-offset-4 hover:underline truncate" onClick={(e) => e.stopPropagation()}>{value}</a>
      ) : (
        <span className="text-foreground truncate">{value}</span>
      )}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); copyText(value, copyLabel || label); }}
        className="ml-auto opacity-0 group-hover/row:opacity-100 transition-opacity text-muted-foreground hover:text-foreground shrink-0"
        aria-label={`Copiar ${label}`}
      >
        <Copy className="w-3 h-3" />
      </button>
    </div>
  );
}

function CompanyContactBlock({ group }: { group: CompanyGroup }) {
  const wa = group.whatsapp || group.phone || "";
  const waHref = waLink(wa);
  const hasAny = group.whatsapp || group.phone || group.email || group.address ||
    group.website || group.instagram || group.facebook || group.company_linkedin || group.services;
  if (!hasAny) return null;
  return (
    <div className="my-2 p-3 rounded-xl border border-[var(--via-navy-06)] bg-[var(--via-navy-02)] space-y-1.5">
      <h4 className="text-xs font-medium text-foreground flex items-center gap-1.5 mb-1">
        <Building2 className="w-3.5 h-3.5 text-[var(--via-ink-3)]" /> Contato da empresa
      </h4>
      <ContactRow icon={<BrandIcon id="whatsapp" size={14} />} label="WhatsApp" value={group.whatsapp || ""} href={waHref} copyLabel="WhatsApp" />
      <ContactRow icon={<Phone className="w-3.5 h-3.5" />} label="Telefone" value={group.phone || ""} href={group.phone ? `tel:${group.phone.replace(/[^\d+]/g, "")}` : null} copyLabel="Telefone" />
      <ContactRow icon={<Mail className="w-3.5 h-3.5" />} label="Email" value={group.email || ""} href={group.email ? `mailto:${group.email}` : null} copyLabel="Email" />
      <ContactRow icon={<MapPin className="w-3.5 h-3.5" />} label="Endereço" value={group.address || ""} copyLabel="Endereço" />
      <ContactRow icon={<Globe className="w-3.5 h-3.5" />} label="Site" value={group.website || ""} href={group.website ? (group.website.startsWith("http") ? group.website : `https://${group.website}`) : null} copyLabel="Site" />
      <ContactRow icon={<BrandIcon id="instagram" size={14} />} label="Instagram" value={group.instagram || ""} href={group.instagram?.startsWith("http") ? group.instagram : null} copyLabel="Instagram" />
      <ContactRow icon={<BrandIcon id="facebook" size={14} />} label="Facebook" value={group.facebook || ""} href={group.facebook?.startsWith("http") ? group.facebook : null} copyLabel="Facebook" />
      <ContactRow icon={<BrandIcon id="linkedin" size={14} />} label="LinkedIn" value={group.company_linkedin || ""} href={group.company_linkedin?.startsWith("http") ? group.company_linkedin : null} copyLabel="LinkedIn" />
      <ContactRow icon={<Calendar className="w-3.5 h-3.5" />} label="Fundação" value={group.founding_year || ""} />
      {group.services && (
        <div className="flex items-start gap-2 text-xs pt-1">
          <Briefcase className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
          <span className="text-muted-foreground shrink-0 w-20">Serviços</span>
          <span className="text-foreground">{group.services}</span>
        </div>
      )}
    </div>
  );
}

function ScoreBar({ score }: { score: number }) {
  // Série única: tinta navy pela intensidade, sem semáforo.
  const color = score >= 70 ? "bg-chart-1" : score >= 40 ? "bg-chart-3" : "bg-chart-5";
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 rounded-full bg-[var(--via-navy-06)] overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${score}%` }} />
      </div>
      <span className="text-xs font-mono tabular-nums text-muted-foreground">{score}</span>
    </div>
  );
}

interface CompanyGroup {
  companyName: string;
  companyId?: string;
  contacts: LeadSearchResult[];
  website?: string;
  city?: string;
  industry?: string;
  revenue?: string;
  employees_count?: string;
  company_description?: string;
  company_linkedin?: string;
  instagram?: string;
  phone?: string;
  email?: string;
  whatsapp?: string;
  address?: string;
  facebook?: string;
  services?: string;
  founding_year?: string;
  avgScore: number;
  hasExpanded: boolean;
}

function groupByCompany(results: LeadSearchResult[]): { grouped: CompanyGroup[]; ungrouped: LeadSearchResult[] } {
  const companyMap = new Map<string, LeadSearchResult[]>();
  const ungrouped: LeadSearchResult[] = [];

  for (const c of results) {
    const company = (c.company || c.organization_name || "").trim();
    if (!company || company.length < 2) { ungrouped.push(c); continue; }
    const key = company.toLowerCase();
    if (!companyMap.has(key)) companyMap.set(key, []);
    companyMap.get(key)!.push(c);
  }

  const grouped: CompanyGroup[] = [];
  for (const [_, contacts] of companyMap.entries()) {
    const ref = contacts[0];
    const scores = contacts.map((c) => c.ai_score || 0).filter((s: number) => s > 0);
    grouped.push({
      companyName: ref.company || ref.organization_name || "",
      companyId: ref._lead_company_id,
      contacts,
      website: ref.website, city: ref.city, industry: ref.industry,
      revenue: ref.revenue, employees_count: ref.employees_count,
      company_description: ref.company_description, company_linkedin: ref.company_linkedin,
      instagram: ref.instagram,
      phone: ref.company_phone || "",
      email: ref.company_email || "",
      whatsapp: ref.whatsapp_site || "",
      address: ref.company_address || "",
      facebook: ref.facebook || "",
      services: ref.company_services || "",
      founding_year: ref.founding_year || "",
      avgScore: scores.length > 0 ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length) : 0,
      hasExpanded: contacts.some((c) => c._source === "expansion"),
    });
  }

  grouped.sort((a, b) => {
    if (b.contacts.length !== a.contacts.length) return b.contacts.length - a.contacts.length;
    return b.avgScore - a.avgScore;
  });

  return { grouped, ungrouped };
}

/** Seleção no resultado: só existe com a busca parada (concluída ou com falha). */
interface Selection {
  keyOf: (c: LeadSearchResult) => string;
  selected: ReadonlySet<string>;
  toggle: (keys: string[], on: boolean) => void;
}

function CompanyAccordion({ group, hasEnrichedResults, selection }: { group: CompanyGroup; hasEnrichedResults: boolean; selection: Selection | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const [expandedContact, setExpandedContact] = useState<number | null>(null);
  const groupKeys = selection ? group.contacts.map(selection.keyOf) : [];
  const pickedInGroup = selection ? groupKeys.filter((k) => selection.selected.has(k)).length : 0;
  const groupChecked = pickedInGroup === 0 ? false : pickedInGroup === groupKeys.length ? true : "indeterminate";

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger asChild>
        <div className="row-wash flex items-center gap-3 p-3 rounded-xl border border-[var(--via-navy-06)] bg-card cursor-pointer">
          {selection && (
            <Checkbox
              checked={groupChecked}
              onClick={(e) => e.stopPropagation()}
              onCheckedChange={() => selection.toggle(groupKeys, groupChecked !== true)}
              aria-label={`Selecionar os contatos de ${group.companyName}`}
            />
          )}
          <div className="flex items-center justify-center w-9 h-9 rounded-[10px] bg-[var(--via-navy-06)]">
            <Building2 className="w-4.5 h-4.5 text-foreground" strokeWidth={1.75} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-medium text-foreground truncate">{group.companyName}</h3>
              {group.hasExpanded && (
                <span className="pill pill--soft">expandido</span>
              )}
              {(group.whatsapp || group.phone) && (
                <span className="pill">
                  <span aria-hidden className="inline-flex"><BrandIcon id="whatsapp" size={11} /></span> WhatsApp
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
              {group.industry && <span>{group.industry}</span>}
              {group.city && <span className="flex items-center gap-0.5"><MapPin className="w-3 h-3" />{group.city}</span>}
              {group.employees_count && <span className="flex items-center gap-0.5 tabular-nums"><Users className="w-3 h-3" />{group.employees_count} func.</span>}
              {group.website && (
                <a href={group.website.startsWith("http") ? group.website : `https://${group.website}`} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 text-foreground underline-offset-4 hover:underline" onClick={(e) => e.stopPropagation()}>
                  <Globe className="w-3 h-3" />
                  {(() => { try { return new URL(group.website!.startsWith("http") ? group.website! : `https://${group.website}`).hostname; } catch { return "site"; } })()}
                </a>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{group.contacts.length}</span>
              <span className="text-xs text-muted-foreground">contatos</span>
            </div>
            {group.avgScore > 0 && <ScoreBar score={group.avgScore} />}
            {isOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
          </div>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-4 mt-1 pl-4 space-y-0">
          <CompanyContactBlock group={group} />
          {group.company_description && (
            <p className="text-xs text-muted-foreground py-2 leading-relaxed">{group.company_description}</p>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                {selection && <TableHead className="w-8"></TableHead>}
                <TableHead className="w-8"></TableHead>
                <TableHead>Nome</TableHead>
                <TableHead>Cargo</TableHead>
                <TableHead>Telefone</TableHead>
                <TableHead>Email</TableHead>
                {hasEnrichedResults && <TableHead className="w-20">Score</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody data-via-mask>
              {group.contacts.map((c, i: number) => (
                <Fragment key={`contato-${i}`}>
                  <TableRow
                    key={`contact-${i}`}
                    data-selected={expandedContact === i}
                    className="row-wash cursor-pointer"
                    onClick={() => setExpandedContact(expandedContact === i ? null : i)}
                  >
                    {selection && (
                      <TableCell className="w-8" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selection.selected.has(selection.keyOf(c))}
                          onCheckedChange={(v) => selection.toggle([selection.keyOf(c)], v === true)}
                          aria-label={`Selecionar ${c.name || "contato"}`}
                        />
                      </TableCell>
                    )}
                    <TableCell className="text-center">
                      {c._source === "expansion" ? <Users className="w-3.5 h-3.5 text-foreground inline" aria-label="Expandido" /> : c.ai_summary ? <Layers className="w-3.5 h-3.5 text-[var(--via-ink-3)] inline" aria-label="Com resumo IA" /> : <span className="font-mono text-xs tabular-nums text-muted-foreground">{i + 1}</span>}
                    </TableCell>
                    <TableCell>
                      <div>
                        <span className="text-sm font-medium">{c.name || "-"}</span>
                        {c.seniority && <span className="pill ml-1.5">{c.seniority}</span>}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{c.title || "-"}</TableCell>
                    <TableCell className="text-xs font-mono">{c.phone || "-"}</TableCell>
                    <TableCell className="text-xs">{c.email || "-"}</TableCell>
                    {hasEnrichedResults && (
                      <TableCell>{c.ai_score ? <ScoreBar score={c.ai_score} /> : <span className="text-xs text-muted-foreground">-</span>}</TableCell>
                    )}
                  </TableRow>
                  {expandedContact === i && (
                    <TableRow key={`detail-${i}`}>
                      <TableCell colSpan={(hasEnrichedResults ? 6 : 5) + (selection ? 1 : 0)} className="bg-[var(--via-navy-02)] p-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <h4 className="text-sm font-medium text-foreground">Detalhes</h4>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              {c.linkedin_url && <div><span className="text-muted-foreground">LinkedIn: </span><a href={c.linkedin_url} target="_blank" rel="noreferrer" className="text-foreground underline-offset-4 hover:underline inline-flex items-center gap-1">Perfil <ExternalLink className="w-3 h-3" /></a></div>}
                              {c.instagram && <div><span className="text-muted-foreground">Instagram: </span><span className="text-foreground">{c.instagram}</span></div>}
                              {c.revenue && <div><span className="text-muted-foreground">Receita: </span><span className="text-foreground">{c.revenue}</span></div>}
                              {c._source && <div><span className="text-muted-foreground">Fonte: </span><span className={cn("pill", c._source === "expansion" && "pill--soft")}>{c._source === "expansion" ? "expansão" : c._source}</span></div>}
                            </div>
                          </div>
                          {c.ai_summary ? (
                            <div className="space-y-2">
                              <h4 className="text-sm font-medium text-foreground flex items-center gap-1.5"><Layers className="w-3.5 h-3.5 text-[var(--via-ink-3)]" /> Resumo IA</h4>
                              <p className="text-xs text-foreground leading-relaxed">{c.ai_summary}</p>
                              {c.ai_tags?.length > 0 && <div className="flex flex-wrap gap-1">{c.ai_tags.map((tag: string, ti: number) => <span key={ti} className="pill pill--soft">{tag}</span>)}</div>}
                              {c.ai_insights && <div className="mt-1 p-2 rounded-lg bg-[var(--via-navy-04)] border border-[var(--via-navy-08)]"><p className="text-xs text-foreground flex items-start gap-1.5"><Star className="w-3 h-3 mt-0.5 shrink-0" />{c.ai_insights}</p></div>}
                            </div>
                          ) : (
                            <div className="flex items-center justify-center text-xs text-muted-foreground"><p>Resumo IA não disponível</p></div>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export default function LeadSearchDetail({ search, onBack }: Props) {
  const { executeSearch, enrichSearch, resumeEnrichment, removeResults, isSearchStuck } = useLeadSearches();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sc = statusConfig[search.status] || statusConfig.draft;
  const results = Array.isArray(search.result_data) ? search.result_data : [];
  const duplicates = search.contacts_found - search.contacts_new;
  const enrichedResults = results.filter((c) => c.ai_summary);
  const expandedResults = results.filter((c) => c._source === "expansion");
  const isPartialComplete = search.status === "completed" && search.contacts_enriched === 0 && search.contacts_found > 0;
  const canEnrich = (["completed", "failed"].includes(search.status) && results.length > 0);

  const { grouped, ungrouped } = groupByCompany(results);

  // Seleção: a busca em andamento regrava o resultado, então só dá para marcar com ela parada.
  const canSelect = ["completed", "failed"].includes(search.status) && results.length > 0;
  const keyByItem = new Map(results.map((c, i) => [c, resultKey(c, i)] as const));
  const keyOf = (c: LeadSearchResult) => keyByItem.get(c) ?? "";
  const allKeys = [...new Set(keyByItem.values())];
  const pickedCount = results.filter((c) => selected.has(keyOf(c))).length;
  const allPicked = allKeys.length > 0 && allKeys.every((k) => selected.has(k));
  const toggle = (keys: string[], on: boolean) => setSelected((prev) => {
    const next = new Set(prev);
    for (const k of keys) { if (on) next.add(k); else next.delete(k); }
    return next;
  });
  const selection: Selection | null = canSelect ? { keyOf, selected, toggle } : null;
  const savedCount = results.filter((c) => selected.has(keyOf(c)) && c._contact_id).length;

  const handleDelete = async () => {
    try {
      await removeResults.mutateAsync({ searchId: search.id, keys: allKeys.filter((k) => selected.has(k)) });
      setSelected(new Set());
      setConfirmDelete(false);
    } catch {
      // o aviso de erro já sai no onError do hook; a seleção fica para tentar de novo
    }
  };
  const hasEnrichedResults = enrichedResults.length > 0;

  // Enrichment step info
  const enrichStep = search.enrich_step;
  const enrichCursor = search.enrich_cursor;
  const enrichHeartbeat = search.enrich_heartbeat;

  // Compute step progress for progress bar
  const currentStepIdx = enrichStep ? STEP_ORDER.indexOf(enrichStep) : -1;
  const stepProgress = currentStepIdx >= 0 ? ((currentStepIdx + 1) / STEP_ORDER.length) * 100 : 0;

  // Check if heartbeat is stale (>3 min)
  const isHeartbeatStale = isSearchStuck(search);
  // O que a cascata de telefone fez (ou por que não fez): sem isso a busca termina sem telefone e sem motivo.
  const phoneReports = parseSourceReports(search.source_reports as Json | undefined)
    .filter((r) => reportPhone(r) || r.phoneMissing || r.phoneNote || r.emailNote);

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Voltar" className="mt-6"><ArrowLeft className="w-4 h-4" /></Button>
        <PageHeader
          className="mb-0 flex-1"
          eyebrow="Busca de público"
          title={search.name || "Busca sem nome"}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span className={cn("pill", sc.className)}>{sc.icon}{sc.label}</span>
              {isPartialComplete && <span className="pill border-dashed text-muted-foreground">concluída parcial</span>}
              <span className="pill pill--soft">{SOURCE_LABELS[search.source] || search.source}</span>
              {search.duration_ms && <span className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">{formatDuration(search.duration_ms)}</span>}
            </span>
          }
          actions={<div className="flex items-center gap-2">
          {results.length > 0 && search.status === "completed" && (
            <GenerateListDialog contacts={results} searchName={search.name} />
          )}
          {(canEnrich || isPartialComplete || search.status === "failed") && (
            <Button
              variant="outline" size="sm"
              onClick={() => resumeEnrichment.mutate(search.id)}
              disabled={resumeEnrichment.isPending || enrichSearch.isPending}
            >
              <Layers className="w-4 h-4 mr-1" />
              {resumeEnrichment.isPending
                ? "Retomando..."
                : search.enrich_step
                  ? `Retomar de ${search.enrich_step}${search.enrich_cursor ? ` (${search.enrich_cursor})` : ""}`
                  : isPartialComplete ? "Continuar enriquecimento"
                  : "Enriquecer"}
            </Button>
          )}
          {search.status !== "running" && search.status !== "enriching" && (
            <Button variant="outline" size="sm" onClick={() => executeSearch.mutate(search.id)}>
              <RefreshCw className="w-4 h-4 mr-1" /> Re-executar
            </Button>
          )}
        </div>}
        />
      </div>

      {search.status === "running" && (
        <Card><CardContent className="pt-6"><Progress value={50} className="h-2" /><p className="text-xs text-muted-foreground mt-2">Processando...</p></CardContent></Card>
      )}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <MetricCard label="Encontrados" value={String(search.contacts_found)} hint="total" />
        <MetricCard label="Novos" value={String(search.contacts_new)} hint="adicionados" />
        <MetricCard label="Empresas" value={String(grouped.length)} hint="únicas" />
        <MetricCard label="Expandidos" value={String(expandedResults.length)} hint="descobertos" />
        <MetricCard label="Enriquecidos" value={String(search.contacts_enriched)} hint="com IA" />
      </div>

      {(search.source_reports || []).some((r) => r.error) && (
        <Card>
          <CardContent className="pt-6 space-y-1">
            {(search.source_reports || []).filter((r) => r.error).map((r) => (
              <p key={r.source} className="text-sm text-destructive">{sourceLabel(r.source)}: {r.error}</p>
            ))}
          </CardContent>
        </Card>
      )}
      {search.error_message && (
        <Card><CardContent className="pt-6"><p className="text-sm text-destructive">{search.error_message}</p></CardContent></Card>
      )}
      {phoneReports.length > 0 && (
        <Card>
          <CardContent className="pt-6 space-y-1">
            {phoneReports.map((r) => (
              <p key={r.source} className="text-sm text-muted-foreground">
                <Phone className="mr-1.5 inline h-3.5 w-3.5" />
                {[reportPhone(r), r.phoneMissing ? `${r.phoneMissing} sem o telefone/e-mail exigido ficaram fora do resultado (continuam em Contatos)` : ""].filter(Boolean).join(" · ")}
                {r.phoneNote && <span className="block text-foreground">{r.phoneNote}</span>}
                {r.emailNote && <span className="block text-foreground">{r.emailNote}</span>}
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {search.status === "enriching" && (
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center gap-3">
              {isHeartbeatStale ? (
                <AlertTriangle className="w-4 h-4 text-destructive" />
              ) : (
                <span className="pulse-dot" aria-hidden />
              )}
              <div className="flex-1">
                <p className={cn("text-sm font-medium", isHeartbeatStale ? "text-destructive" : "text-foreground")}>
                  {isHeartbeatStale ? "Enriquecimento possivelmente travado" : "Enriquecimento com IA em andamento"}
                </p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <p className="font-mono text-xs tabular-nums text-muted-foreground">
                    {search.contacts_enriched}/{search.contacts_found} contatos
                  </p>
                  {enrichStep && (
                    <span className="pill pill--soft tabular-nums">
                      {STEP_LABELS[enrichStep] || enrichStep}
                      {enrichCursor != null && enrichCursor > 0 ? ` (${enrichCursor})` : ""}
                    </span>
                  )}
                  {enrichHeartbeat && (
                    <span className="font-mono text-[11px] tabular-nums text-[var(--via-ink-3)]">
                      Último sinal: {new Date(enrichHeartbeat).toLocaleTimeString("pt-BR")}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Progress value={stepProgress} className="w-32 h-2" />
                {isHeartbeatStale && (
                  <Button
                    variant="outline" size="sm"
                    onClick={() => resumeEnrichment.mutate(search.id)}
                    disabled={resumeEnrichment.isPending}
                    className="text-xs"
                  >
                    <RefreshCw className={`w-3 h-3 mr-1 ${resumeEnrichment.isPending ? "animate-spin" : ""}`} />
                    Retomar
                  </Button>
                )}
              </div>
            </div>
            {/* Step progress indicators */}
            {enrichStep && (
              <div className="flex items-center gap-1 mt-3">
                {STEP_ORDER.map((step, idx) => {
                  const isCurrent = step === enrichStep;
                  const isDone = idx < currentStepIdx;
                  return (
                    <div key={step} className="flex items-center gap-1">
                      <div className={`h-1.5 rounded-full flex-1 min-w-[20px] ${isDone ? "bg-primary" : isCurrent ? "bg-chart-3" : "bg-[var(--via-navy-06)]"}`} />
                      {idx < STEP_ORDER.length - 1 && <div className="w-0.5" />}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {selection && (
        <div className="glass-card flex flex-wrap items-center gap-3 px-4 py-2" role="region" aria-label="Seleção do resultado">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
            <Checkbox
              checked={allPicked ? true : pickedCount > 0 ? "indeterminate" : false}
              onCheckedChange={() => toggle(allKeys, !allPicked)}
              aria-label="Selecionar todos os contatos da busca"
            />
            {pickedCount > 0
              ? <span className="font-medium tabular-nums">{pickedCount} selecionado{pickedCount > 1 ? "s" : ""} de {results.length}</span>
              : <span>Selecionar todos os {results.length} contatos</span>}
          </label>
          {pickedCount > 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive"
                onClick={() => setConfirmDelete(true)} disabled={removeResults.isPending}
              >
                <Trash2 className="h-3.5 w-3.5" /> Excluir
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())} disabled={removeResults.isPending}>Limpar seleção</Button>
            </div>
          )}
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={(o) => !removeResults.isPending && setConfirmDelete(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {pickedCount === 1 ? "1 contato" : `${pickedCount} contatos`} desta busca?</AlertDialogTitle>
            <AlertDialogDescription>
              {savedCount > 0
                ? `Eles saem do resultado da busca e também da base de contatos e das listas, junto com o histórico de conversa (${savedCount} ${savedCount === 1 ? "está gravado" : "estão gravados"} em Contatos). Essa ação não pode ser desfeita.`
                : "Eles saem do resultado da busca. Essa ação não pode ser desfeita."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeResults.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); void handleDelete(); }} disabled={removeResults.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removeResults.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Excluir {pickedCount === 1 ? "1 contato" : `${pickedCount} contatos`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Company Accordion View */}
      {grouped.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Building2 className="w-4 h-4" />
              Empresas <span className="font-mono tabular-nums text-[var(--via-ink-3)]">{grouped.length}</span>
              {expandedResults.length > 0 && (
                <span className="pill pill--soft tabular-nums">
                  <Users className="w-3 h-3" /> +{expandedResults.length} expandidos
                </span>
              )}
              {hasEnrichedResults && (
                <span className="pill tabular-nums">
                  <Layers className="w-3 h-3" /> {enrichedResults.length} com resumo IA
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {grouped.map((group, i) => (
              <CompanyAccordion key={i} group={group} hasEnrichedResults={hasEnrichedResults} selection={selection} />
            ))}
          </CardContent>
        </Card>
      )}

      {/* Ungrouped contacts */}
      {ungrouped.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">Contatos sem empresa <span className="font-mono tabular-nums text-[var(--via-ink-3)]">{ungrouped.length}</span></CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  {selection && <TableHead className="w-8"></TableHead>}
                  <TableHead className="w-8">#</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead>Cargo</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Cidade</TableHead>
                  {hasEnrichedResults && <TableHead className="w-20">Score</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody data-via-mask>
                {ungrouped.map((c, i: number) => (
                  <TableRow key={i} data-selected={!!selection && selected.has(keyOf(c))}>
                    {selection && (
                      <TableCell className="w-8">
                        <Checkbox
                          checked={selected.has(keyOf(c))}
                          onCheckedChange={(v) => toggle([keyOf(c)], v === true)}
                          aria-label={`Selecionar ${c.name || "contato"}`}
                        />
                      </TableCell>
                    )}
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">{i + 1}</TableCell>
                    <TableCell className="text-sm font-medium">{c.name || "-"}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{c.title || "-"}</TableCell>
                    <TableCell className="text-xs font-mono">{c.phone || "-"}</TableCell>
                    <TableCell className="text-xs">{c.email || "-"}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{c.city || "-"}</TableCell>
                    {hasEnrichedResults && (
                      <TableCell>{c.ai_score ? <ScoreBar score={c.ai_score} /> : <span className="text-xs text-muted-foreground">-</span>}</TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
