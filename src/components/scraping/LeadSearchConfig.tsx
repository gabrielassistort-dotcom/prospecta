import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Play, Loader2, Info, PlugZap, Building2, User, Check } from "lucide-react";
import PageHeader from "@/components/layout/PageHeader";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLeadSearches } from "@/hooks/useLeadSearches";
import { useContacts } from "@/hooks/useContacts";
import { useProviders } from "@/hooks/useProviders";
import { EVALUATION_MAX_PER_SEARCH, useWorkspacePrefs } from "@/hooks/useWorkspacePrefs";
import { useModules } from "@/hooks/useModules";
import { BrandTile } from "@/components/brand/brand-icon";
import { EMPLOYEE_RANGES, SEARCH_SOURCES, sourceBrand, isUsable, phoneWaterfall, providerById, type Audience, type SearchSource } from "@/lib/providers";
import type { SearchConfig } from "@/lib/playbooks";
import { cn } from "@/lib/utils";
import { SCHEDULE_OPTIONS } from "@/lib/searchSchedule";
import PresetBar, { type PresetSelection } from "./PresetBar";

interface Props {
  onBack: () => void;
}

const FIRECRAWL_TIME_FILTERS = [
  { value: "any", label: "Qualquer período" },
  { value: "qdr:d", label: "Último dia" },
  { value: "qdr:w", label: "Última semana" },
  { value: "qdr:m", label: "Último mês" },
  { value: "qdr:y", label: "Último ano" },
];

// Fontes que buscam pessoa por cargo/empresa num banco de perfis.
const PEOPLE_SOURCES = ["linkedin", "crustdata", "apollo", "pdl_search"];
// Fontes que buscam por texto livre nas redes e na web.
const SOCIAL_SOURCES = ["twitter", "tiktok", "tavily"];
const SENIORITIES = ["Júnior", "Pleno", "Sênior", "Coordenador", "Gerente", "Diretor", "VP", "C-Level", "Fundador/Sócio"];
const INSTAGRAM_SOURCES = ["instagram", "instagram_comments", "instagram_followers"];

const pillClass = (on: boolean) =>
  cn("px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors",
    on ? "border-transparent bg-primary text-primary-foreground" : "border-[var(--via-navy-12)] text-muted-foreground hover:text-foreground hover:bg-[var(--via-navy-04)]");

function InfoTip({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Info className="w-3.5 h-3.5 text-muted-foreground inline-block ml-1 cursor-help" />
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">{text}</TooltipContent>
    </Tooltip>
  );
}

const splitList = (s: string): string[] => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const joinList = (v: unknown, sep = ", "): string => (Array.isArray(v) ? v.filter(Boolean).join(sep) : "");
const toggle = (list: string[], v: string): string[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export default function LeadSearchConfig({ onBack }: Props) {
  const { createSearch } = useLeadSearches();
  const { lists } = useContacts();
  const providers = useProviders();
  const { data: prefs } = useWorkspacePrefs();
  const modules = useModules();
  // Públicos ligados em Configurações › Geral › Quem você prospecta. Com um só, não há escolha.
  const audiences = (["b2b", "b2c"] as const).filter((a) => modules.state[a]);

  const available = (s: SearchSource) => isUsable(providers.byId(s.provider));

  const [audience, setAudience] = useState<Audience>("b2b");
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [targetListId, setTargetListId] = useState("");
  const [scheduleMinutes, setScheduleMinutes] = useState<number | null>(null);

  // Quem buscar
  const [query, setQuery] = useState("");
  const [titles, setTitles] = useState("");
  const [companies, setCompanies] = useState("");
  const [industries, setIndustries] = useState("");
  const [seniority, setSeniority] = useState<string[]>([]);
  const [interests, setInterests] = useState("");
  const [excludeWords, setExcludeWords] = useState("");
  const [locations, setLocations] = useState("");
  const [country, setCountry] = useState("BR");

  // Específico da fonte
  const [hashtags, setHashtags] = useState("");
  const [profiles, setProfiles] = useState("");
  const [groupUrls, setGroupUrls] = useState("");
  const [newerThanDays, setNewerThanDays] = useState(30);
  const [mapsTerms, setMapsTerms] = useState("");
  const [siteDomain, setSiteDomain] = useState("");
  const [timePeriod, setTimePeriod] = useState("any");
  const [postUrls, setPostUrls] = useState("");
  const [competitors, setCompetitors] = useState("");
  const [fbIntent, setFbIntent] = useState<"procura" | "todos">("procura");
  const [employeeRanges, setEmployeeRanges] = useState<string[]>([]);
  const [openerHint, setOpenerHint] = useState("");
  const [presetLabel, setPresetLabel] = useState<string | null>(null);

  // Filtros de resultado (vieram do B2C)
  const [requirePhone, setRequirePhone] = useState(false);
  const [requireEmail, setRequireEmail] = useState(false);
  const [requireInstagram, setRequireInstagram] = useState(false);
  const [minFollowers, setMinFollowers] = useState(0);
  const [gender, setGender] = useState("any");

  // Volume e telefone
  const [volume, setVolume] = useState(50);
  const [findPhone, setFindPhone] = useState(true);
  const [phoneShare, setPhoneShare] = useState(100);

  // As preferências do workspace só definem o ponto de partida; a busca pode mudar tudo.
  useEffect(() => {
    if (!prefs) return;
    const preferred: Audience = prefs.default_audience === "b2c" ? "b2c" : "b2b";
    setAudience(audiences.includes(preferred) ? preferred : (audiences[0] ?? preferred));
    setVolume(prefs.evaluation_mode ? Math.min(EVALUATION_MAX_PER_SEARCH, prefs.default_volume) : prefs.default_volume);
    // audiences deriva de modules.state; a lista muda só quando o estado muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs, modules.state]);

  const ordered = useMemo(() => {
    const fits = SEARCH_SOURCES.filter((s) => s.audience.includes(audience));
    const others = SEARCH_SOURCES.filter((s) => !s.audience.includes(audience));
    return { fits, others };
  }, [audience]);

  // Sem escolha manual, começa pela primeira fonte conectada do público.
  const sources = picked.length ? picked : [ordered.fits.find(available)?.value].filter((v): v is string => !!v);
  const has = (v: string) => sources.includes(v);
  const anyOf = (list: string[]) => sources.some((s) => list.includes(s));
  const isFirecrawl = anyOf(["firecrawl", "firecrawl_site"]);
  const waterfall = phoneWaterfall(providers.connections);

  const toggleSource = (v: string) =>
    setPicked((prev) => {
      const base = prev.length ? prev : sources;
      return base.includes(v) ? base.filter((x) => x !== v) : [...base, v];
    });

  const changeAudience = (a: Audience) => {
    setAudience(a);
    setPicked([]);
  };

  const missing = useMemo(() => {
    if (!sources.length) return "Escolha pelo menos uma fonte conectada.";
    const who = query || splitList(titles).length || splitList(companies).length || splitList(interests).length;
    if (has("instagram") && !splitList(hashtags).length && !splitList(profiles).length && !query) return "Instagram: informe uma hashtag, um perfil ou um termo de busca.";
    if (has("facebook_groups") && !splitList(groupUrls).length) return "Grupos de Facebook: cole o link de pelo menos um grupo público.";
    if (has("instagram_comments") && !splitList(postUrls).length) return "Comentaram no post: cole o link de pelo menos um post do Instagram.";
    if (has("instagram_followers") && !splitList(competitors).length) return "Público de concorrente: informe pelo menos um @ de concorrente.";
    if (has("google_maps") && !splitList(mapsTerms).length && !query) return "Google Maps: informe o que procurar (ex.: arena de beach tennis).";
    if (has("firecrawl_site") && !siteDomain) return "Informe o domínio do site.";
    if ((anyOf(PEOPLE_SOURCES) || anyOf(SOCIAL_SOURCES) || isFirecrawl) && !who) return "Informe um cargo, um interesse, uma empresa ou um termo de busca.";
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources.join(), hashtags, profiles, query, groupUrls, mapsTerms, siteDomain, titles, companies, interests, isFirecrawl, postUrls, competitors]);

  const buildConfig = (): Record<string, unknown> => {
    const config: Record<string, unknown> = { query: query || undefined, audience };
    const persona: Record<string, unknown> = {};
    if (splitList(titles).length) persona.titles = splitList(titles);
    if (seniority.length) persona.seniority = seniority;
    if (splitList(interests).length) persona.keywords = splitList(interests);
    if (splitList(excludeWords).length) persona.exclude_keywords = splitList(excludeWords);
    if (splitList(industries).length) persona.industries = splitList(industries);
    if (Object.keys(persona).length) config.persona = persona;
    const companiesArr = splitList(companies);
    const industriesArr = splitList(industries);
    if (companiesArr.length || industriesArr.length || (audience === "b2b" && employeeRanges.length)) {
      config.company = { names: companiesArr, industries: industriesArr, ...(audience === "b2b" && employeeRanges.length ? { employee_ranges: employeeRanges } : {}) };
    }
    config.location = { person_locations: splitList(locations), country };

    if (anyOf(INSTAGRAM_SOURCES)) {
      config.instagram = {
        hashtags: splitList(hashtags).map((h) => h.replace(/^#/, "")),
        profiles: splitList(profiles).map((p) => p.replace(/^@/, "")),
        post_urls: splitList(postUrls),
        competitors: splitList(competitors).map((p) => p.replace(/^@/, "")),
      };
    }
    if (has("facebook_groups")) config.facebook = { group_urls: splitList(groupUrls), newer_than_days: newerThanDays, intent: fbIntent };
    if (openerHint.trim()) config.opener_hint = openerHint.trim().slice(0, 1500);
    if (has("google_maps")) config.maps = { search_terms: splitList(mapsTerms).length ? splitList(mapsTerms) : [query] };
    if (has("firecrawl_site")) config.advanced = { site_domain: siteDomain };
    if (isFirecrawl && timePeriod !== "any") config.filters = { time_period: timePeriod };

    if (requirePhone || requireEmail) config.contact_requirements = { require_phone: requirePhone, require_email: requireEmail };
    if (requireInstagram || minFollowers > 0) config.social = { require_instagram: requireInstagram, min_followers: minFollowers };
    if (gender !== "any") config.demographics = { gender };

    config.volume = { per_page: volume, volume_unit: "contacts" };
    config.enrichment = { phone_waterfall: findPhone, phone_share: phoneShare / 100, auto: prefs?.auto_enrich ?? true };
    return config;
  };

  // Playbook ou ICP salvo: troca o formulário inteiro pelo modelo (o que o modelo não traz fica vazio).
  const applyPreset = ({ audience: a, sources: srcs, config: c, label, scheduleMinutes: every }: PresetSelection) => {
    setAudience(a);
    setScheduleMinutes(every);
    // Só as fontes conectadas: as outras ficam visíveis na tela como "conecte ...".
    setPicked(srcs.filter((v) => { const src = SEARCH_SOURCES.find((s) => s.value === v); return !!src && available(src); }));
    setQuery(c.query || "");
    setTitles(joinList(c.persona?.titles));
    setSeniority(c.persona?.seniority || []);
    setInterests(joinList(c.persona?.keywords));
    setExcludeWords(joinList(c.persona?.exclude_keywords));
    setIndustries(joinList(c.company?.industries?.length ? c.company.industries : c.persona?.industries));
    setCompanies(joinList(c.company?.names));
    setEmployeeRanges(c.company?.employee_ranges || []);
    setLocations(joinList(c.location?.person_locations));
    setCountry(c.location?.country || "BR");
    setHashtags(joinList(c.instagram?.hashtags));
    setProfiles(joinList(c.instagram?.profiles));
    setPostUrls(joinList(c.instagram?.post_urls, "\n"));
    setCompetitors(joinList(c.instagram?.competitors));
    setGroupUrls(joinList(c.facebook?.group_urls, "\n"));
    setNewerThanDays(c.facebook?.newer_than_days || 30);
    setFbIntent(c.facebook?.intent === "todos" ? "todos" : "procura");
    setMapsTerms(joinList(c.maps?.search_terms, "\n"));
    setRequirePhone(!!c.contact_requirements?.require_phone);
    setRequireEmail(!!c.contact_requirements?.require_email);
    setRequireInstagram(!!c.social?.require_instagram);
    setMinFollowers(c.social?.min_followers || 0);
    setOpenerHint(c.opener_hint || "");
    setPresetLabel(label);
    if (!name) setName(label);
  };

  // Uma busca por fonte: cada uma tem o próprio status, relatório e custo.
  const handleSubmit = async () => {
    const config = buildConfig();
    const base = name || new Date().toLocaleDateString("pt-BR");
    const listId = targetListId && targetListId !== "none" ? targetListId : null;
    for (const src of sources) {
      const label = SEARCH_SOURCES.find((s) => s.value === src)?.label || src;
      await createSearch.mutateAsync({
        name: sources.length > 1 || !name ? `${label} · ${base}` : name,
        source: src,
        audience,
        config,
        target_list_id: listId,
        autoExecute: true,
        scheduleMinutes,
      });
    }
    onBack();
  };

  const costLine = sources
    .map((v) => SEARCH_SOURCES.find((s) => s.value === v))
    .filter((s): s is SearchSource => !!s)
    .map((s) => `${s.label}: ${s.costHint}`)
    .join(" · ");

  const SourceButton = ({ s }: { s: SearchSource }) => {
    const ok = available(s);
    const selected = has(s.value);
    return (
      <button type="button" disabled={!ok} onClick={() => toggleSource(s.value)} aria-pressed={selected}
        className={cn(
          "relative flex flex-col items-start gap-1 rounded-2xl border bg-card p-4 text-left text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
          // Selecionado: contorno navy (Von Restorff), card plano. Sem sombra.
          selected
            ? "border-[var(--via-navy)] shadow-[inset_0_0_0_1px_var(--via-navy)]"
            : "border-[var(--via-border-soft)] hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02)]",
        )}>
        {selected && <Check className="absolute top-3 right-3 w-4 h-4 text-foreground" />}
        <BrandTile id={sourceBrand(s.value) ?? s.value} size={28} className="mb-1" />
        <span className="font-medium text-foreground pr-5">{s.label}</span>
        <span className="text-xs text-muted-foreground">{s.desc}</span>
        <span className="text-[13px] font-mono tabular-nums text-[var(--via-text-soft)]">
          {ok ? s.costHint : `conecte ${providerById(s.provider)?.name ?? s.provider}`}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Voltar" className="mt-6"><ArrowLeft className="w-4 h-4" /></Button>
        <PageHeader
          className="mb-0 flex-1"
          eyebrow="Busca de público"
          title="Nova busca"
          description="Escolha o público e as fontes, diga quem procurar e quantos. O telefone vem pela cascata de Integrações."
        />
      </div>

      <PresetBar
        activeLabel={presetLabel}
        onApply={applyPreset}
        current={() => ({ audience, sources, config: buildConfig() as SearchConfig })}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Público e fontes</CardTitle>
          <CardDescription>Dá para marcar várias fontes: cada uma vira uma busca, com o próprio relatório. Só ficam ativas as conectadas.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {audiences.length > 1 && (
          <div className="inline-flex rounded-xl border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] p-1 gap-1" role="radiogroup" aria-label="Público">
            {([["b2b", "Empresas (B2B)", Building2], ["b2c", "Pessoas (B2C)", User]] as const).filter(([id]) => audiences.includes(id)).map(([id, label, Icon]) => (
              <button key={id} type="button" role="radio" aria-checked={audience === id} onClick={() => changeAudience(id)}
                className={cn("flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors active:scale-[0.98]",
                  audience === id ? "bg-card text-foreground shadow-card" : "text-muted-foreground hover:text-foreground")}>
                <Icon className="w-4 h-4" /> {label}
              </button>
            ))}
          </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {ordered.fits.map((s) => <SourceButton key={s.value} s={s} />)}
          </div>
          {ordered.others.length > 0 && (
            <details className="group">
              <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">Outras fontes <span className="font-mono tabular-nums">({ordered.others.length})</span></summary>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
                {ordered.others.map((s) => <SourceButton key={s.value} s={s} />)}
              </div>
            </details>
          )}
          {SEARCH_SOURCES.some((s) => !available(s)) && (
            <Link to="/settings" className="text-xs font-medium text-foreground underline-offset-4 hover:underline inline-flex items-center gap-1">
              <PlugZap className="w-3.5 h-3.5" /> Conectar mais fontes
            </Link>
          )}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="search-name">Nome da busca</Label>
              <Input id="search-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Professores de beach tennis · Floripa" />
            </div>
            <div className="space-y-2">
              <Label>Salvar na lista</Label>
              <Select value={targetListId} onValueChange={setTargetListId}>
                <SelectTrigger aria-label="Salvar na lista"><SelectValue placeholder="Selecionar lista..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Não salvar</SelectItem>
                  {lists.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quem procurar</CardTitle>
          <CardDescription>{audience === "b2b" ? "Decisores por cargo, empresa e setor." : "Pessoas por profissão, interesse e onde estão."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="search-query">Termo de busca <InfoTip text="Palavras que descrevem o público. Vai para a busca de cada fonte escolhida." /></Label>
            <Input id="search-query" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex.: professor de beach tennis" />
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="titles">{audience === "b2b" ? "Cargos" : "Profissões ou cargos"}</Label>
              <Input id="titles" value={titles} onChange={(e) => setTitles(e.target.value)} placeholder={audience === "b2b" ? "diretor comercial, CEO" : "dentista, personal trainer"} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="interests">Interesses e palavras-chave</Label>
              <Input id="interests" value={interests} onChange={(e) => setInterests(e.target.value)} placeholder={audience === "b2b" ? "SaaS, expansão, ERP" : "corrida, maternidade, pets"} />
            </div>
            {audience === "b2b" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="companies">Empresas</Label>
                  <Input id="companies" value={companies} onChange={(e) => setCompanies(e.target.value)} placeholder="opcional" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="industries">Setores</Label>
                  <Input id="industries" value={industries} onChange={(e) => setIndustries(e.target.value)} placeholder="varejo, saúde, logística" />
                </div>
              </>
            )}
          </div>

          {anyOf(["apollo", "crustdata"]) && (
            <div className="space-y-2">
              <Label>Senioridade</Label>
              <div className="flex flex-wrap gap-2">
                {SENIORITIES.map((s) => {
                  const on = seniority.includes(s);
                  return (
                    <button key={s} type="button" aria-pressed={on} onClick={() => setSeniority((p) => toggle(p, s))} className={pillClass(on)}>
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {audience === "b2b" && anyOf(["apollo"]) && (
            <div className="space-y-2">
              <Label>Porte da empresa (funcionários) <InfoTip text="Filtro nativo do Apollo. Sem marcar, vale qualquer porte." /></Label>
              <div className="flex flex-wrap gap-2">
                {EMPLOYEE_RANGES.map((r) => {
                  const on = employeeRanges.includes(r.value);
                  return (
                    <button key={r.value} type="button" aria-pressed={on} onClick={() => setEmployeeRanges((p) => toggle(p, r.value))} className={cn(pillClass(on), "font-mono tabular-nums")}>
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {has("instagram") && (
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ig-hashtags">Instagram · hashtags</Label>
                <Input id="ig-hashtags" value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="beachtennis, beachtennisfloripa" />
                <p className="text-xs text-muted-foreground">Lê os posts da hashtag: quem postou vira lead e a legenda vira o gatilho da abertura.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ig-profiles">Instagram · perfis (o próprio perfil de cada @)</Label>
                <Input id="ig-profiles" value={profiles} onChange={(e) => setProfiles(e.target.value)} placeholder="@arenabeachfloripa" />
                <p className="text-xs text-muted-foreground">Traz o dono do perfil. Para quem interage com um concorrente, use a fonte Público de concorrente.</p>
              </div>
            </div>
          )}

          {has("instagram_comments") && (
            <div className="space-y-2">
              <Label htmlFor="ig-posts">Links dos posts do Instagram (um por linha)</Label>
              <Textarea id="ig-posts" value={postUrls} onChange={(e) => setPostUrls(e.target.value)} rows={3}
                placeholder="https://www.instagram.com/p/ABC123/" className="font-mono text-xs" />
              <p className="text-xs text-muted-foreground">Quem comentou vira lead, e o comentário entra como gatilho da abertura.</p>
            </div>
          )}

          {has("instagram_followers") && (
            <div className="space-y-2">
              <Label htmlFor="ig-competitors">Concorrentes no Instagram</Label>
              <Input id="ig-competitors" value={competitors} onChange={(e) => setCompetitors(e.target.value)} placeholder="@clinicaconcorrente, @outroperfil" />
              <p className="text-xs text-muted-foreground">Quem comentou nos posts recentes do @concorrente vira lead, e o comentário entra como gatilho da abertura.</p>
            </div>
          )}

          {has("facebook_groups") && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="fb-groups">Links dos grupos públicos do Facebook (um por linha)</Label>
                <Textarea id="fb-groups" value={groupUrls} onChange={(e) => setGroupUrls(e.target.value)} rows={3}
                  placeholder="https://www.facebook.com/groups/beachtennisbrasil" className="font-mono text-xs" />
                <p className="text-xs text-muted-foreground">Grupo privado não funciona: a coleta é sem login.</p>
              </div>
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--via-navy-08)]">
                <div>
                  <p className="text-sm text-foreground">Quais posts viram lead</p>
                  <p className="text-xs text-muted-foreground">A IA lê cada post e separa quem procura de quem oferece.</p>
                </div>
                <Select value={fbIntent} onValueChange={(v) => setFbIntent(v === "todos" ? "todos" : "procura")}>
                  <SelectTrigger className="w-[190px] h-8" aria-label="Intenção dos posts"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="procura">Só quem procura</SelectItem>
                    <SelectItem value="todos">Todos os posts</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Posts dos últimos <span className="font-mono tabular-nums">{newerThanDays}</span> dias</Label>
                <Slider value={[newerThanDays]} onValueChange={([v]) => setNewerThanDays(v)} min={1} max={90} step={1} aria-label="Dias de posts" />
              </div>
            </div>
          )}

          {has("google_maps") && (
            <div className="space-y-2">
              <Label htmlFor="maps-terms">O que procurar no Maps (um por linha)</Label>
              <Textarea id="maps-terms" value={mapsTerms} onChange={(e) => setMapsTerms(e.target.value)} rows={2} placeholder={"arena de beach tennis\nescola de beach tennis"} />
            </div>
          )}

          {has("firecrawl_site") && (
            <div className="space-y-2">
              <Label htmlFor="site-domain">Domínio do site</Label>
              <Input id="site-domain" value={siteDomain} onChange={(e) => setSiteDomain(e.target.value)} placeholder="instagram.com" />
            </div>
          )}

          {isFirecrawl && (
            <div className="space-y-2">
              <Label>Período (busca na web)</Label>
              <Select value={timePeriod} onValueChange={setTimePeriod}>
                <SelectTrigger className="w-[220px]" aria-label="Período"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {FIRECRAWL_TIME_FILTERS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid md:grid-cols-[1fr_140px] gap-4">
            <div className="space-y-2">
              <Label htmlFor="locations">Cidades ou regiões</Label>
              <Input id="locations" value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="Florianópolis, São José" />
            </div>
            <div className="space-y-2">
              <Label>País</Label>
              <Select value={country} onValueChange={setCountry}>
                <SelectTrigger aria-label="País"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="BR">Brasil</SelectItem>
                  <SelectItem value="PT">Portugal</SelectItem>
                  <SelectItem value="US">Estados Unidos</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="exclude">Excluir quem tiver estas palavras</Label>
            <Input id="exclude" value={excludeWords} onChange={(e) => setExcludeWords(e.target.value)} placeholder="estudante, vaga, curso" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="opener-hint">Orientação para a abertura <InfoTip text="Vai junto com a busca. A IA usa como contexto ao escrever a primeira mensagem." /></Label>
            <Textarea id="opener-hint" value={openerHint} onChange={(e) => setOpenerHint(e.target.value)} rows={2}
              placeholder="Ex.: cite o post da pessoa e ofereça uma avaliação sem compromisso." />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quantos, com quais dados</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label>Pessoas por fonte: <span className="font-mono tabular-nums">{volume}</span></Label>
            <Slider value={[volume]} onValueChange={([v]) => setVolume(v)} min={10} max={prefs?.evaluation_mode ? EVALUATION_MAX_PER_SEARCH : 500} step={10} aria-label="Quantidade de pessoas" />
            {prefs?.evaluation_mode && (
              <p className="text-xs text-muted-foreground">Modo avaliação ligado: no máximo {EVALUATION_MAX_PER_SEARCH} por busca. Desligue em Configurações › Geral.</p>
            )}
            {costLine && <p className="text-xs text-muted-foreground">Custo de descoberta, por pessoa: {costLine}.</p>}
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {([
              ["Só quem tem telefone", requirePhone, setRequirePhone],
              ["Só quem tem e-mail", requireEmail, setRequireEmail],
              ["Só quem tem Instagram", requireInstagram, setRequireInstagram],
            ] as const).map(([label, value, set]) => (
              <div key={label} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--via-navy-08)]">
                <span className="text-sm text-foreground">{label}</span>
                <Switch checked={value} onCheckedChange={set} aria-label={label} />
              </div>
            ))}
            {audience === "b2c" && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--via-navy-08)]">
                <span className="text-sm text-foreground">Gênero</span>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger className="w-[140px] h-8" aria-label="Gênero"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Qualquer</SelectItem>
                    <SelectItem value="female">Feminino</SelectItem>
                    <SelectItem value="male">Masculino</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {anyOf([...INSTAGRAM_SOURCES, "twitter", "tiktok"]) && (
            <div className="space-y-2">
              <Label>Mínimo de seguidores: <span className="font-mono tabular-nums">{minFollowers}</span></Label>
              <Slider value={[minFollowers]} onValueChange={([v]) => setMinFollowers(v)} min={0} max={50000} step={500} aria-label="Mínimo de seguidores" />
            </div>
          )}
          {(requirePhone || requireEmail) && (
            <p className="text-xs text-muted-foreground">Os filtros valem para o que a fonte devolve. Quem vier sem telefone some antes da cascata, então pode sobrar pouca gente.</p>
          )}

          <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[var(--via-navy-04)]">
            <div>
              <p className="text-sm font-medium text-foreground">Buscar telefone de quem não publicou</p>
              <p className="text-xs text-muted-foreground">
                {waterfall.length
                  ? `Cascata: bio → ${waterfall.map((c) => providerById(c.provider)?.name).join(" → ")}`
                  : "Sem provedor de telefone ligado: só a bio e o site serão usados."}
              </p>
            </div>
            <Switch checked={findPhone} onCheckedChange={setFindPhone} aria-label="Buscar telefone" />
          </div>
          {findPhone && waterfall.length > 0 && (
            <div className="space-y-2">
              <Label>Enriquecer <span className="font-mono tabular-nums">{phoneShare}%</span> das pessoas encontradas</Label>
              <Slider value={[phoneShare]} onValueChange={([v]) => setPhoneShare(v)} min={10} max={100} step={10} aria-label="Percentual a enriquecer" />
              <p className="text-xs text-muted-foreground">Crustdata e People Data Labs só cobram quando acham o número. A Lusha cobra 1 crédito por consulta, mesmo sem achar.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-[14px] font-medium tracking-[-0.012em]">Repetir esta busca</CardTitle>
          <CardDescription>
            A busca roda de novo sozinha. Só itens novos entram (quem já está na base fica de fora) e cada lead novo com
            intenção vira tarefa imediata para o dono.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Repetir esta busca">
            {SCHEDULE_OPTIONS.map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={scheduleMinutes === o.minutes}
                onClick={() => setScheduleMinutes(o.minutes)}
                className={pillClass(scheduleMinutes === o.minutes)}
              >
                {o.label.toLowerCase()}
              </button>
            ))}
          </div>
          {scheduleMinutes && (
            <p className="mt-2 text-xs text-muted-foreground">
              Cada repetição consome a fonte como uma busca nova. Para parar, use "parar" na lista de buscas.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-3 flex-wrap">
        {missing && <span className="text-xs text-muted-foreground">{missing}</span>}
        <Button variant="outline" onClick={onBack}>Cancelar</Button>
        <Button data-via-event="criar_busca" onClick={handleSubmit} disabled={createSearch.isPending || !!missing} className="gap-2">
          {createSearch.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {sources.length > 1 ? `Executar ${sources.length} buscas` : "Executar busca"}
        </Button>
      </div>
    </div>
  );
}
