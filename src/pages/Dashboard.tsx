import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowRight, ArrowUpRight, List, Users } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import SetupWizard from "@/components/onboarding/SetupWizard";
import SetupChecklist from "@/components/onboarding/SetupChecklist";
import { useModules } from "@/hooks/useModules";
import PageHeader from "@/components/layout/PageHeader";
import MetricCard from "@/components/layout/MetricCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { useProspectingOverview, type ProspectingOverview } from "@/hooks/useProspectingOverview";
import { useContactStats } from "@/hooks/useContactStats";
import { useAwaitingReply } from "@/hooks/useAwaitingReply";
import { supabase } from "@/integrations/supabase/client";
import { isUsable, providerById, sourceLabel } from "@/lib/providers";
import { useProviders } from "@/hooks/useProviders";
import { FirstSteps, HomeHero, type Passo } from "@/components/patterns/FirstSteps";
import { searchStatusLabel, searchStatusTone } from "@/lib/contactFields";
import { cn } from "@/lib/utils";
import { explicarErro } from "@/lib/erros";
import SourceName from "@/components/brand/SourceName";

const nf = new Intl.NumberFormat("pt-BR");

function useRecentLists() {
  return useQuery({
    queryKey: ["dashboard-contact-lists"],
    queryFn: async () => {
      const { data: lists } = await supabase
        .from("contact_lists")
        .select("id, name, source, created_at")
        .order("created_at", { ascending: false })
        .limit(4);
      if (!lists?.length) return [];
      return Promise.all(
        lists.map(async (list) => {
          const { count } = await supabase.from("contacts").select("*", { count: "exact", head: true }).eq("list_id", list.id);
          return { ...list, contact_count: count || 0 };
        }),
      );
    },
  });
}

interface NextStep {
  eyebrow: string;
  title: string;
  detail: string;
  cta: string;
  to: string;
}

// Um destaque por tela: o passo que mais destrava a operação agora, lido dos números.
// Sem o recurso de abordagem ligado, o passo de abordar não aparece.
function nextStep(p: ProspectingOverview | undefined, awaiting: number, abordagem = true): NextStep | null {
  if (!p) return null;
  if (awaiting > 0 && abordagem) {
    return { eyebrow: "Agora", title: `Responder ${nf.format(awaiting)} ${awaiting === 1 ? "lead que está esperando" : "leads que estão esperando"}`, detail: "Responderam e ninguém respondeu de volta. Resposta no mesmo dia converte mais.", cta: "Caixa de entrada", to: "/mensagens/inbox" };
  }
  if (p.recentSearches.length === 0) {
    return { eyebrow: "Primeiro passo", title: "Fazer a primeira busca de público", detail: "Escolha empresas ou pessoas, marque as fontes conectadas e defina quantos contatos quer.", cta: "Nova busca", to: "/scraping" };
  }
  const missing = p.total - p.enriched;
  if (p.total > 0 && p.enrichedPct < 50) {
    return { eyebrow: "Próximo passo recomendado", title: `Enriquecer ${nf.format(missing)} contatos sem telefone ou e-mail`, detail: `${p.enrichedPct}% da base está completa. Telefone e e-mail destravam a abordagem.`, cta: "Abrir contatos", to: "/contacts" };
  }
  const fresh = p.total - p.contacted;
  if (fresh > 0 && abordagem) {
    return { eyebrow: "Próximo passo recomendado", title: `Abordar ${nf.format(fresh)} contatos que ainda não receberam mensagem`, detail: "Três aberturas por contato, geradas por IA, por WhatsApp ou e-mail.", cta: "Compor abordagem", to: "/mensagens/compor" };
  }
  return { eyebrow: "Próximo passo recomendado", title: "Ver o funil por fonte e o custo por conversa", detail: `${nf.format(p.replies)} contatos já responderam. Descubra qual fonte traz conversa e reunião pelo menor custo.`, cta: "Abrir o funil", to: "/analytics" };
}

function FunnelRow({ label, value, base }: { label: string; value: number; base: number }) {
  const pct = base > 0 ? (value / base) * 100 : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-foreground">
          {nf.format(value)} <span className="text-[var(--via-ink-3)]">· {pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--via-navy-06)]">
        <div className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out-soft" style={{ width: `${Math.max(pct, value > 0 ? 1.5 : 0)}%` }} />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { isAdmin, user } = useAuth();
  const { data: overview, isLoading, error } = useProspectingOverview();
  const { data: stats, isLoading: statsLoading } = useContactStats();
  const { data: lists, isLoading: listsLoading } = useRecentLists();
  const { data: awaiting } = useAwaitingReply();
  const awaitingCount = awaiting?.count ?? 0;
  const modules = useModules();
  const providers = useProviders();
  const navigate = useNavigate();
  const [showWizard, setShowWizard] = useState(false);
  // Assistente não concluído: abre sozinho uma vez por sessão; depois fica o cartão "Configuração X de Y".
  const [setupPending, setSetupPending] = useState(false);
  // React 18 não conhece o atributo inert: liga direto no DOM.
  const fundoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fundoRef.current?.toggleAttribute("inert", showWizard);
  }, [showWizard]);

  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      const { data } = await supabase.from("app_settings").select("value").eq("key", "setup_wizard_completed").maybeSingle();
      if (!data || data.value !== "true") {
        setSetupPending(true);
        let seen = false;
        try { seen = sessionStorage.getItem("prospecta-wizard-seen") === "1"; } catch { /* sem storage: abre sempre */ }
        if (!seen) {
          setShowWizard(true);
          try { sessionStorage.setItem("prospecta-wizard-seen", "1"); } catch { /* idem */ }
        }
      }
      // Endereço público do app para o link de descadastro dos e-mails (fora do preview e do localhost).
      const { hostname, origin } = window.location;
      if (!hostname.startsWith("id-preview") && hostname !== "localhost" && !hostname.startsWith("127.")) {
        await supabase.from("app_settings").upsert({ key: "app_url", value: origin, updated_at: new Date().toISOString() }, { onConflict: "key" });
      }
    })();
  }, [isAdmin]);

  const step = nextStep(overview, awaitingCount, modules.state.abordagem);
  // Sem dado não existe KPI zerado (DS Viver de IA · Revenue-Centric): só o próximo passo e o checklist.
  const semDado = !isLoading && !!overview && overview.total === 0 && overview.recentSearches.length === 0;
  // Home sem dado (DS Viver de IA · 04-telas §3): promessa + checklist na ordem do momento de valor, uma ação navy.
  // A conta criada já conta como passo feito (endowed progress).
  const fonteConectada = providers.connections.some((c) => isUsable(c) && providerById(c.provider)?.roles.includes("discovery"));
  const passos: Passo[] = [
    { label: "Conta criada", detail: "", done: true },
    {
      label: "Conectar uma fonte de público", detail: "LinkedIn, Instagram, Google Maps ou uma base de pessoas. A lista sai daqui.",
      done: fonteConectada, acao: { label: "Conectar uma fonte", onClick: () => navigate("/settings") },
    },
    {
      label: "Fazer a primeira busca", detail: "Escolha empresas ou pessoas, marque as fontes e defina quantos contatos quer.",
      done: false, acao: { label: "Fazer a primeira busca", onClick: () => navigate("/scraping") },
    },
    ...(modules.state.abordagem
      ? [{ label: "Abordar os primeiros contatos", detail: "Três aberturas por contato, geradas por IA, por WhatsApp ou e-mail.", done: false }]
      : []),
  ];
  const byDay = useMemo(() => (stats?.summary.byDay ?? []).slice(-14), [stats]);
  const firstName = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  return (
    <div className="space-y-6">
      <SetupWizard isOpen={showWizard} onClose={() => setShowWizard(false)} />

      {/* Com o assistente aberto, a home fica inerte por trás do modal (sem foco nem clique): a ação é a do passo. */}
      <div ref={fundoRef} className="space-y-6">
      {semDado ? (
        <div className="mx-auto max-w-3xl pt-4">
          <HomeHero titulo="Ache quem compra. Fale primeiro." subtitulo="Comece por uma fonte de público. A primeira lista nasce dela." />
          <FirstSteps
            passos={passos}
            secundaria={<Link to="/ajuda" className="font-medium text-foreground underline underline-offset-4">Antes, veja como funciona a busca →</Link>}
          />
        </div>
      ) : (
      <>
      <PageHeader
        eyebrow="Operação de prospecção"
        title={`${greeting}${firstName ? `, ${firstName}` : ""}.`}
        meta={format(new Date(), "EEEE, d 'de' MMMM", { locale: ptBR })}
        actions={
          <Button asChild>
            <Link to="/scraping">Nova busca</Link>
          </Button>
        }
      />

      {!semDado && (
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* North Star primeiro: quem respondeu é o que vira conversa e venda. Todos comparam com a semana anterior. */}
        <MetricCard
          label="Responderam em 7 dias"
          value={nf.format(overview?.periodo.replies.atual ?? 0)}
          isLoading={isLoading}
          comparacao={overview && { ...overview.periodo.replies, periodo: "vs. 7 dias anteriores" }}
          hint={
            <Link to="/mensagens/inbox" className="underline-offset-4 hover:text-foreground hover:underline">
              aguardando sua resposta: {nf.format(awaitingCount)}{awaiting?.isTruncated ? "+" : ""}
            </Link>
          }
        />
        <MetricCard
          label="Reuniões em 7 dias"
          value={nf.format(overview?.periodo.meetings.atual ?? 0)}
          isLoading={isLoading}
          comparacao={overview && { ...overview.periodo.meetings, periodo: "vs. 7 dias anteriores" }}
          hint={overview ? `${nf.format(overview.meetings)} em reunião ou venda agora` : undefined}
        />
        <MetricCard
          label="Abordados em 7 dias"
          value={nf.format(overview?.periodo.contacted.atual ?? 0)}
          isLoading={isLoading}
          comparacao={overview && { ...overview.periodo.contacted, periodo: "vs. 7 dias anteriores" }}
          hint={overview ? `${nf.format(overview.contacted)} abordados no total` : undefined}
        />
        <MetricCard
          label="Contatos novos em 7 dias"
          value={nf.format(overview?.periodo.novos.atual ?? 0)}
          isLoading={isLoading}
          comparacao={overview && { ...overview.periodo.novos, periodo: "vs. 7 dias anteriores" }}
          hint={overview ? `${nf.format(overview.total)} na base · ${overview.enrichedPct}% enriquecidos` : undefined}
        />
      </section>
      )}

      {isAdmin && setupPending && !semDado && <SetupChecklist onOpenWizard={() => setShowWizard(true)} />}

      {step && (
        <section className="via-hero-navy flex flex-col gap-6 p-8 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.06em] text-white/60">{step.eyebrow}</p>
            <h2 className="text-[24px] font-medium leading-tight tracking-[-0.028em] text-white">{step.title}</h2>
            <p className="mt-3 max-w-2xl text-[13.5px] leading-relaxed text-white/70">{step.detail}</p>
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-4 md:min-w-[260px] md:items-end">
            {overview && overview.total > 0 && (
              <div className="w-full">
                <div className="mb-2 flex justify-between font-mono text-[11px] text-white/60">
                  <span>{nf.format(overview.enriched)} de {nf.format(overview.total)} completos</span>
                  <span>{overview.enrichedPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-white" style={{ width: `${Math.max(overview.enrichedPct, 2)}%` }} />
                </div>
              </div>
            )}
            <Button asChild className="bg-white text-[var(--via-navy)] hover:bg-white/90">
              <Link to={step.to}>{step.cta} <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </div>
        </section>
      )}

      {!semDado && (
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="glass-card overflow-hidden">
            <div className="flex items-center justify-between p-5 pb-3">
              <h3 className="text-base font-medium tracking-[-0.015em] text-foreground">Buscas recentes</h3>
              <Link to="/scraping" className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground">
                Ver todas <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
            {isLoading ? (
              <div className="space-y-2 px-5 pb-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}</div>
            ) : error ? (
              <p className="px-5 pb-5 text-[13px] text-destructive">Não deu para carregar as buscas. {explicarErro(error)}</p>
            ) : overview?.recentSearches.length ? (
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-y border-[var(--via-border-soft)] bg-[var(--via-navy-04)] text-[13px] text-muted-foreground">
                    <th className="px-5 py-2.5 font-medium">Busca</th>
                    <th className="px-5 py-2.5 font-medium">Fonte</th>
                    <th className="px-5 py-2.5 text-right font-medium">Encontrados</th>
                    <th className="px-5 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentSearches.map((s) => (
                    <tr key={s.id} className="row-wash border-b border-[var(--via-navy-04)] last:border-0">
                      <td className="max-w-[260px] px-5 py-3">
                        {s.target_list_id ? (
                          <Link to={`/lists/${s.target_list_id}`} className="block truncate font-medium text-foreground hover:underline">{s.name}</Link>
                        ) : (
                          <span className="block truncate font-medium text-foreground">{s.name}</span>
                        )}
                        <span className="font-mono text-[11px] text-[var(--via-ink-3)]">{format(new Date(s.created_at), "dd/MM, HH:mm")}</span>
                      </td>
                      <td className="px-5 py-3 text-muted-foreground"><SourceName source={s.source} /></td>
                      <td className="px-5 py-3 text-right font-mono text-foreground">{nf.format(s.contacts_found)}</td>
                      <td className="px-5 py-3"><span className={cn("badge-status", searchStatusTone(s.status))}>{searchStatusLabel(s.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="px-5 pb-8 pt-4 text-center">
                <p className="text-[13px] text-muted-foreground">Nenhuma busca feita ainda.</p>
                <Link to="/scraping" className="mt-1 inline-block text-[12px] font-medium text-foreground underline underline-offset-4">Fazer a primeira busca</Link>
              </div>
            )}
          </div>

          <div className="glass-card p-5">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-base font-medium tracking-[-0.015em] text-foreground">Contatos por dia</h3>
              <span className="font-mono text-[11px] text-[var(--via-ink-3)]">últimos 14 dias</span>
            </div>
            {statsLoading ? (
              <Skeleton className="h-[200px] w-full rounded-xl" />
            ) : byDay.some((d) => d.total > 0) ? (
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={byDay} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                    <defs>
                      <linearGradient id="dash-area" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--via-navy)" stopOpacity={0.18} />
                        <stop offset="100%" stopColor="var(--via-navy)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--via-navy-06)" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 13, fontFamily: "var(--via-font)", fill: "var(--via-ink-3)" }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 13, fontFamily: "var(--via-font)", fill: "var(--via-ink-3)" }} />
                    <Tooltip
                      cursor={{ stroke: "var(--via-navy-20)" }}
                      contentStyle={{ borderRadius: 12, border: "0.5px solid var(--via-navy-10)", boxShadow: "var(--shadow-elevated)", fontSize: 12 }}
                      formatter={(v: number) => [nf.format(v), "contatos"]}
                    />
                    <Area type="monotone" dataKey="total" stroke="var(--via-navy)" strokeWidth={1.75} fill="url(#dash-area)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="py-12 text-center text-[13px] text-muted-foreground">O gráfico aparece quando entrarem os primeiros contatos.</p>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="glass-card p-5">
            <h3 className="mb-5 text-base font-medium tracking-[-0.015em] text-foreground">Funil de abordagem</h3>
            {isLoading || !overview ? (
              <div className="space-y-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full rounded-lg" />)}</div>
            ) : (
              <div className="space-y-4">
                <FunnelRow label="Na base" value={overview.total} base={overview.total} />
                <FunnelRow label="Enriquecidos" value={overview.enriched} base={overview.total} />
                <FunnelRow label="Abordados" value={overview.contacted} base={overview.total} />
                <FunnelRow label="Responderam" value={overview.replies} base={overview.total} />
                <FunnelRow label="Reunião ou venda" value={overview.meetings} base={overview.total} />
                <Link to="/mensagens/inbox" className="row-wash -mx-2 flex items-center justify-between rounded-xl px-2 py-2 text-[12px]">
                  <span className="text-muted-foreground">Aguardando sua resposta</span>
                  <span className="inline-flex items-center gap-1 font-mono font-medium text-foreground">
                    {nf.format(awaitingCount)}{awaiting?.isTruncated ? "+" : ""} <ArrowUpRight className="h-3 w-3" />
                  </span>
                </Link>
              </div>
            )}
          </div>

          <div className="glass-card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-medium tracking-[-0.015em] text-foreground">Listas recentes</h3>
              <Link to="/contacts" className="text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground">Ver todas</Link>
            </div>
            {listsLoading ? (
              <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}</div>
            ) : lists?.length ? (
              <ul className="space-y-1">
                {lists.map((list) => (
                  <li key={list.id}>
                    <Link to={`/lists/${list.id}`} className="row-wash -mx-2 flex items-center gap-3 rounded-xl px-2 py-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary text-primary-foreground">
                        <List className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">{list.name}</span>
                        <span className="flex items-center gap-1 font-mono text-[11px] text-[var(--via-ink-3)]">
                          <Users className="h-3 w-3" /> {nf.format(list.contact_count)} · {format(new Date(list.created_at), "dd/MM")}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-[13px] text-muted-foreground">Nenhuma lista ainda. Toda busca pode salvar numa lista.</p>
            )}
          </div>
        </div>
      </section>
      )}
      </>
      )}
      </div>
    </div>
  );
}
