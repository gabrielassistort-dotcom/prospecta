import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useWorkspacePrefs } from "@/hooks/useWorkspacePrefs";
import {
  Search, Plus, Play, Clock, CheckCircle2, AlertCircle,
  Globe, RefreshCw, Trash2, Eye, Compass, Layers, Settings2, AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PageHeader from "@/components/layout/PageHeader";
import MetricCard from "@/components/layout/MetricCard";
import { useScrapingJobs, type ScrapingJob } from "@/hooks/useScrapingJobs";
import { useLeadSearches, type LeadSearch } from "@/hooks/useLeadSearches";
import { useContacts } from "@/hooks/useContacts";
import LeadSearchChat from "@/components/scraping/LeadSearchChat";
import LeadSearchDetail from "@/components/scraping/LeadSearchDetail";
import LeadSearchConfig from "@/components/scraping/LeadSearchConfig";
import { SOURCE_LABELS } from "@/lib/providers";
import { scheduleLabel, timeAgo } from "@/lib/searchSchedule";
import { cn } from "@/lib/utils";
import { BrandIcon } from "@/components/brand/brand-icon";

// O que a raspagem de site grava em scraping_jobs.result_data (resposta da IA).
interface ScrapedKeyPerson {
  name?: string;
  role?: string;
  email?: string;
  phone?: string;
}

interface ScrapedCompanyData {
  company_name?: string;
  description?: string;
  industry?: string;
  services?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  cnpj?: string;
  founding_year?: string;
  employees_count?: string;
  opening_hours?: string;
  website?: string;
  linkedin_url?: string;
  instagram?: string;
  facebook?: string;
  youtube?: string;
  tiktok?: string;
  differentials?: string;
  certifications?: string;
  clients_or_partners?: string;
  extra_info?: string;
  key_people?: ScrapedKeyPerson[];
}

const statusConfig: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  // Pills do DS: família navy pela etapa, coral só na falha. Ícone animado só no que está rodando.
  draft: { label: "rascunho", className: "bg-[var(--via-navy-04)] text-muted-foreground border-[var(--via-navy-08)]", icon: <Clock className="w-3 h-3" /> },
  pending: { label: "na fila", className: "bg-[var(--via-navy-04)] text-muted-foreground border-[var(--via-navy-08)]", icon: <Clock className="w-3 h-3" /> },
  running: { label: "buscando", className: "bg-[var(--via-navy-08)] text-foreground border-[var(--via-navy-12)]", icon: <RefreshCw className="w-3 h-3 animate-spin" /> },
  enriching: { label: "enriquecendo", className: "bg-[var(--via-navy-08)] text-foreground border-[var(--via-navy-12)]", icon: <Layers className="w-3 h-3 animate-pulse" /> },
  completed: { label: "concluída", className: "bg-card text-muted-foreground border-[var(--via-navy-10)]", icon: <CheckCircle2 className="w-3 h-3" /> },
  failed: { label: "falhou", className: "pill--danger", icon: <AlertCircle className="w-3 h-3" /> },
};


const STEP_LABELS: Record<string, string> = {
  website_discovery: "Sites",
  firecrawl: "Scrape",
  phone_waterfall: "Telefone",
  persist_companies: "Salvando",
  ai_summaries: "IA",
  update_contacts: "Atualizando",
};

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// Campo de rede ou canal (WhatsApp, LinkedIn, Instagram, Facebook) leva o logo oficial ao lado do rótulo (DS Viver de IA).
const FIELD_BRAND: Record<string, string> = { WhatsApp: "whatsapp", LinkedIn: "linkedin", Instagram: "instagram", Facebook: "facebook" };
function InfoField({ label, value, isLink, className }: { label: string; value: string; isLink?: boolean; className?: string }) {
  const marca = FIELD_BRAND[label];
  return (
    <div className={className}>
      <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--via-ink-3)]">
        {marca && <span aria-hidden className="inline-flex"><BrandIcon id={marca} size={12} /></span>}
        {label}
      </span>
      {isLink ? (
        <a href={value.startsWith("http") ? value : `https://${value}`} target="_blank" rel="noopener noreferrer" className="block text-sm text-foreground underline-offset-4 hover:underline truncate">{value}</a>
      ) : (
        <p className="text-sm text-foreground">{value}</p>
      )}
    </div>
  );
}

// Exemplo da primeira busca (fim do assistente): 10 contatos, para ver uma lista real sem gastar muito.
const EXAMPLE_QUERY = {
  b2b: "Agências de marketing em Curitiba, 10 contatos, com site e telefone.",
  b2c: "Dentistas em Belo Horizonte, 10 contatos, com Instagram e telefone.",
};

export default function Scraping() {
  const [params, setParams] = useSearchParams();
  const { data: prefs } = useWorkspacePrefs();
  // /scraping?exemplo=1 abre a busca com IA já com o exemplo escrito.
  const exampleRequested = params.has("exemplo");
  const [view, setView] = useState<"list" | "chat" | "detail" | "config">(exampleRequested ? "chat" : "list");
  const exampleQuery = exampleRequested ? EXAMPLE_QUERY[prefs?.default_audience === "b2c" ? "b2c" : "b2b"] : undefined;
  const leaveChat = () => {
    if (exampleRequested) setParams({}, { replace: true });
    setView("list");
  };
  const [selectedSearchId, setSelectedSearchId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [selectedFields, setSelectedFields] = useState<string[]>(["name", "phone", "company", "city"]);
  const [targetListId, setTargetListId] = useState<string>("");

  const { jobs, isLoading: jobsLoading, startJob, deleteJob } = useScrapingJobs();
  const { searches, stats, isLoading: searchesLoading, deleteSearch, enrichSearch, resumeEnrichment, stopSchedule, isSearchStuck } = useLeadSearches();
  const { lists } = useContacts();

  const selectedSearch = selectedSearchId ? searches.find(s => s.id === selectedSearchId) || null : null;

  if (view === "chat") {
    return <div className="animate-fade-in-up"><LeadSearchChat onBack={leaveChat} initialInput={exampleQuery} /></div>;
  }
  if (view === "detail" && selectedSearch) {
    return <LeadSearchDetail search={selectedSearch} onBack={() => { setView("list"); setSelectedSearchId(null); }} />;
  }
  if (view === "config") {
    return <LeadSearchConfig onBack={() => setView("list")} />;
  }

  const handleStartScrape = () => {
    if (!url.trim()) return;
    startJob.mutate({ url: url.trim(), fields: selectedFields, target_list_id: targetListId || null }, {
      onSuccess: () => setUrl(""),
    });
  };

  const runningSearch = searches.find((s) => s.status === "running" || s.status === "enriching");

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Prospecção"
        title="Busca de leads"
        description="LinkedIn, Instagram, grupos de Facebook, Maps e bases de pessoas, com telefone em cascata."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setView("config")} className="gap-1.5">
              <Settings2 className="w-4 h-4" /> Manual
            </Button>
            <Button size="sm" variant={searches.length ? "default" : "outline"} onClick={() => setView("chat")} className="gap-1.5">
              <Compass className="w-4 h-4" /> Buscar com IA
            </Button>
          </>
        }
      />

      {/* Stats */}
      {/* Sem busca feita, não há KPI zerado: a fileira só aparece com dado; o histórico vazio mostra o próximo passo. */}
      {stats.totalSearches > 0 && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total encontrados" value={stats.totalFound.toLocaleString("pt-BR")} hint={`${stats.totalSearches} buscas`} />
        <MetricCard label="Novos leads" value={stats.totalNew.toLocaleString("pt-BR")} hint="não duplicados" />
        <MetricCard label="Buscas ativas" value={String(stats.activeSearches)} hint="em execução" />
        <MetricCard label="Listas" value={String(lists.length)} hint="disponíveis" />
      </div>
      )}

      {/* Running progress */}
      {runningSearch && (
        <Card className="lift cursor-pointer" onClick={() => { setSelectedSearchId(runningSearch.id); setView("detail"); }}>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                {runningSearch.status === "enriching" ? (
                  <Layers className="w-4 h-4 text-foreground animate-pulse" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-foreground animate-spin" />
                )}
                <span className="text-sm font-medium">{runningSearch.name}</span>
                <span className="pill pill--soft">
                  <span className="pulse-dot h-1.5 w-1.5" />
                  {runningSearch.status === "enriching"
                    ? `enriquecendo · ${(STEP_LABELS[runningSearch.enrich_step || ""] || runningSearch.enrich_step || "...").toLowerCase()}`
                    : "executando"}
                </span>
                {runningSearch.enrich_cursor != null && runningSearch.enrich_cursor > 0 && (
                  <span className="font-mono text-xs text-[var(--via-ink-3)] tabular-nums">cursor: {runningSearch.enrich_cursor}</span>
                )}
              </div>
              <span className="font-mono text-[12px] text-muted-foreground tabular-nums">
                {runningSearch.contacts_found} encontrados • {runningSearch.contacts_new} novos
                {runningSearch.contacts_enriched > 0 && ` • ${runningSearch.contacts_enriched} enriquecidos`}
              </span>
            </div>
            <Progress
              value={runningSearch.status === "enriching" && runningSearch.contacts_found > 0
                ? (runningSearch.contacts_enriched / runningSearch.contacts_found) * 100
                : 50}
              className="h-2"
            />
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="searches" className="w-full">
        <TabsList>
          <TabsTrigger value="searches" className="gap-1.5"><Search className="w-4 h-4" /> Buscas de leads</TabsTrigger>
          <TabsTrigger value="scraping" className="gap-1.5"><Globe className="w-4 h-4" /> Pesquisa de empresa</TabsTrigger>
        </TabsList>

        {/* Lead Searches tab */}
        <TabsContent value="searches">
          <Card>
            <CardHeader><CardTitle className="text-base">Histórico de buscas</CardTitle></CardHeader>
            <CardContent>
              {searchesLoading ? (
                <p className="text-sm text-muted-foreground py-8 text-center">Carregando...</p>
              ) : searches.length === 0 ? (
                <div className="text-center py-12 space-y-3">
                  <Search className="w-10 h-10 text-muted-foreground mx-auto" />
                  <p className="text-sm text-muted-foreground">Nenhuma busca realizada ainda.</p>
                  <Button size="sm" onClick={() => setView("chat")} className="gap-1.5">
                    <Compass className="w-4 h-4" /> Criar primeira busca com IA
                  </Button>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nome</TableHead>
                      <TableHead>Fonte</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Encontrados</TableHead>
                      <TableHead className="text-right">Novos</TableHead>
                      <TableHead className="text-right">Enriquecidos</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {searches.map((s) => {
                      const sc = statusConfig[s.status] || statusConfig.draft;
                      const isPartial = s.status === "completed" && s.contacts_enriched === 0 && s.contacts_found > 0;
                      const stuck = isSearchStuck(s);
                      return (
                        <TableRow key={s.id} className="row-wash cursor-pointer" onClick={() => { setSelectedSearchId(s.id); setView("detail"); }}>
                          <TableCell className="font-medium">
                            {s.name || "Sem nome"}
                            {scheduleLabel(s.schedule_minutes) && (
                              <span className="mt-1 flex flex-wrap items-center gap-1.5 font-normal">
                                <span className="pill pill--soft">repete {scheduleLabel(s.schedule_minutes)}</span>
                                <span className="font-mono text-[11px] tabular-nums text-[var(--via-ink-3)]">
                                  {s.last_run_at ? `última: ${timeAgo(s.last_run_at)}` : "ainda não repetiu"}
                                </span>
                                <button
                                  type="button"
                                  className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                                  onClick={(e) => { e.stopPropagation(); stopSchedule.mutate(s.id); }}
                                  disabled={stopSchedule.isPending}
                                  aria-label={`Parar de repetir a busca ${s.name || ""}`}
                                >
                                  parar
                                </button>
                              </span>
                            )}
                          </TableCell>
                          <TableCell><span className="pill pill--soft">{SOURCE_LABELS[s.source] || s.source}</span></TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <span className={cn("pill", sc.className)}>{sc.icon}{sc.label}</span>
                              {isPartial && (
                                <span className="pill border-dashed text-muted-foreground">parcial</span>
                              )}
                              {stuck && (
                                <span className="pill pill--danger">
                                  <AlertTriangle className="w-2.5 h-2.5" /> travado
                                </span>
                              )}
                              {s.status === "enriching" && s.enrich_step && !stuck && (
                                <span className="pill pill--soft font-mono tabular-nums">
                                  {(STEP_LABELS[s.enrich_step] || s.enrich_step).toLowerCase()}
                                  {s.enrich_cursor != null && s.enrich_cursor > 0 ? ` (${s.enrich_cursor})` : ""}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-foreground">{s.contacts_found}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-foreground">{s.contacts_new}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{s.contacts_enriched}</TableCell>
                          <TableCell className="font-mono text-[12px] tabular-nums text-[var(--via-ink-3)]">{formatDate(s.created_at)}</TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {/* Resume/reprocess button — visible for any search with a checkpoint or incomplete enrichment */}
                              {(stuck || isPartial || (s.status === "completed" && s.enrich_step) || s.status === "failed") && (
                                <Button
                                  variant="ghost" size="icon"
                                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                  onClick={() => resumeEnrichment.mutate(s.id)}
                                  disabled={resumeEnrichment.isPending}
                                  title={
                                    stuck ? "Retomar enriquecimento travado"
                                    : s.status === "failed" ? "Retomar do último checkpoint"
                                    : s.enrich_step ? `Retomar de ${STEP_LABELS[s.enrich_step] || s.enrich_step}${s.enrich_cursor ? ` (${s.enrich_cursor})` : ""}`
                                    : "Continuar enriquecimento"
                                  }
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${resumeEnrichment.isPending ? "animate-spin" : ""}`} />
                                </Button>
                              )}
                              <Button variant="ghost" size="icon" aria-label="Excluir busca" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => deleteSearch.mutate(s.id)}>
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Company info scrape tab */}
        <TabsContent value="scraping">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pesquisa de empresa</CardTitle>
              <CardDescription>Informe a URL de um site para extrair informações completas da empresa</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-3">
                <div className="relative flex-1">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input placeholder="https://empresa.com.br" aria-label="https://empresa.com.br" value={url} onChange={(e) => setUrl(e.target.value)} className="pl-10" onKeyDown={(e) => e.key === "Enter" && handleStartScrape()} />
                </div>
                <Button className="gap-2" onClick={handleStartScrape} disabled={!url.trim() || startJob.isPending}>
                  <Search className="w-4 h-4" />{startJob.isPending ? "Analisando..." : "Analisar empresa"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {jobs.length > 0 && (
            <div className="mt-4 space-y-4">
              {jobs.map((job) => {
                const sc = statusConfig[job.status] || statusConfig.pending;
                const companyData = job.result_data && typeof job.result_data === "object" && !Array.isArray(job.result_data) ? job.result_data as ScrapedCompanyData : null;

                return (
                  <Card key={job.id}>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <CardTitle className="text-base">{companyData?.company_name || job.url}</CardTitle>
                          <span className={cn("pill", sc.className)}>{sc.icon}{sc.label}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs tabular-nums text-[var(--via-ink-3)]">{formatDate(job.created_at)}</span>
                          <Button variant="ghost" size="icon" aria-label="Excluir pesquisa" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => deleteJob.mutate(job.id)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                      {companyData?.description && (
                        <CardDescription className="mt-2 line-clamp-3">{companyData.description}</CardDescription>
                      )}
                    </CardHeader>
                    {companyData && (
                      <CardContent className="pt-0">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                          {companyData.industry && <InfoField label="Setor" value={companyData.industry} />}
                          {companyData.services && <InfoField label="Serviços" value={companyData.services} className="md:col-span-2" />}
                          {companyData.phone && <InfoField label="Telefone" value={companyData.phone} />}
                          {companyData.whatsapp && <InfoField label="WhatsApp" value={companyData.whatsapp} />}
                          {companyData.email && <InfoField label="E-mail" value={companyData.email} />}
                          {companyData.address && <InfoField label="Endereço" value={companyData.address} />}
                          {companyData.city && <InfoField label="Cidade" value={`${companyData.city}${companyData.state ? ` - ${companyData.state}` : ""}`} />}
                          {companyData.cnpj && <InfoField label="CNPJ" value={companyData.cnpj} />}
                          {companyData.founding_year && <InfoField label="Fundação" value={companyData.founding_year} />}
                          {companyData.employees_count && <InfoField label="Funcionários" value={companyData.employees_count} />}
                          {companyData.opening_hours && <InfoField label="Horário" value={companyData.opening_hours} />}
                          {companyData.website && <InfoField label="Website" value={companyData.website} isLink />}
                          {companyData.linkedin_url && <InfoField label="LinkedIn" value={companyData.linkedin_url} isLink />}
                          {companyData.instagram && <InfoField label="Instagram" value={companyData.instagram} isLink={String(companyData.instagram).startsWith("http")} />}
                          {companyData.facebook && <InfoField label="Facebook" value={companyData.facebook} isLink />}
                          {companyData.youtube && <InfoField label="YouTube" value={companyData.youtube} isLink />}
                          {companyData.tiktok && <InfoField label="TikTok" value={companyData.tiktok} isLink={String(companyData.tiktok).startsWith("http")} />}
                          {companyData.differentials && <InfoField label="Diferenciais" value={companyData.differentials} className="md:col-span-2" />}
                          {companyData.certifications && <InfoField label="Certificações" value={companyData.certifications} />}
                          {companyData.clients_or_partners && <InfoField label="Clientes/Parceiros" value={companyData.clients_or_partners} className="md:col-span-2" />}
                          {companyData.extra_info && <InfoField label="Outras informações" value={companyData.extra_info} className="lg:col-span-3" />}
                        </div>

                        {Array.isArray(companyData.key_people) && companyData.key_people.length > 0 && (
                          <div className="mt-4 pt-4 border-t border-[var(--via-navy-06)]">
                            <h4 className="eyebrow mb-3">Pessoas-chave · <span className="tabular-nums">{companyData.key_people.length}</span></h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                              {companyData.key_people.map((person, idx: number) => (
                                <div key={idx} className="rounded-xl border border-[var(--via-navy-06)] bg-[var(--via-navy-02)] p-3 space-y-1">
                                  <p className="font-medium text-sm">{person.name}</p>
                                  {person.role && <p className="text-xs text-muted-foreground">{person.role}</p>}
                                  {person.email && <p className="text-xs text-foreground">{person.email}</p>}
                                  {person.phone && <p className="font-mono text-xs tabular-nums text-muted-foreground">{person.phone}</p>}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </CardContent>
                    )}
                    {job.error_message && (
                      <CardContent className="pt-0">
                        <p className="text-xs text-destructive">{job.error_message}</p>
                      </CardContent>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
