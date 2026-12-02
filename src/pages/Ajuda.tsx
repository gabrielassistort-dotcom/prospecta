import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, BookOpen, HelpCircle, LifeBuoy, MessageCircle, Rocket, Search, Users, type LucideIcon } from "lucide-react";
import PageHeader from "@/components/layout/PageHeader";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AJUDA_ATUALIZADO_EM, GUIAS, buscarAjuda, guiaBySlug } from "@/content/ajuda";

const atualizado = new Date(`${AJUDA_ATUALIZADO_EM}T12:00:00`).toLocaleDateString("pt-BR");

function GuiaPage({ slug }: { slug: string }) {
  const guia = guiaBySlug(slug);
  if (!guia) {
    return (
      <div className="glass-card mx-auto max-w-md p-8 text-center">
        <HelpCircle className="mx-auto mb-3 h-10 w-10 text-[var(--via-navy-20)]" strokeWidth={1.5} />
        <p className="font-medium text-foreground">Guia não encontrado</p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/ajuda"><ArrowLeft className="mr-2 h-4 w-4" />Voltar para a ajuda</Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-6 animate-fade-in-up">
      <div>
        <Link to="/ajuda" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Ajuda
        </Link>
        <PageHeader className="mb-0 mt-2" eyebrow="Guia" title={guia.titulo} description={guia.resumo} meta={`atualizado em ${atualizado}`} />
      </div>

      {guia.video && (
        <div className="glass-card overflow-hidden">
          <div className="aspect-video w-full">
            <iframe src={guia.video} title={`Vídeo: ${guia.titulo}`} className="h-full w-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
          </div>
        </div>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Passo a passo</CardTitle></CardHeader>
        <CardContent>
          <ol className="space-y-3">
            {guia.passos.map((p, i) => (
              <li key={i} className="flex gap-3 text-[14px] leading-relaxed text-foreground">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--via-navy-06)] font-mono text-[11px] tabular-nums text-foreground">{i + 1}</span>
                <span>{p}</span>
              </li>
            ))}
          </ol>
          {guia.notas && guia.notas.length > 0 && (
            <ul className="mt-5 space-y-1 border-t border-[var(--via-navy-06)] pt-4 text-[13px] text-muted-foreground">
              {guia.notas.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// Seções da central (DS Viver de IA · 04-telas §10): cada uma junta os guias e as perguntas do mesmo assunto.
const SECOES: { id: string; titulo: string; icon: LucideIcon; guias: string[]; faq: string[] }[] = [
  { id: "comecar", titulo: "Comece por aqui", icon: Rocket, guias: ["primeiro-acesso", "fluxo-principal"], faq: ["chaves", "onde-chaves", "custo", "empresas-pessoas"] },
  { id: "fontes", titulo: "Fontes e telefone", icon: Search, guias: ["fontes", "apollo", "telefone", "cnpj"], faq: ["apollo-vazio", "idade", "pessoa-fisica"] },
  { id: "canais", titulo: "WhatsApp e e-mail", icon: MessageCircle, guias: ["whatsapp", "whatsapp-oficial", "email"], faq: ["whatsapp"] },
  { id: "equipe", titulo: "Equipe, recursos e entregas", icon: Users, guias: ["equipe", "recursos", "flowcrm", "nina"], faq: ["equipe", "recursos", "flowcrm-nina"] },
  { id: "problemas", titulo: "Quando algo não funciona", icon: LifeBuoy, guias: [], faq: ["ia-parou", "glossario"] },
];

// As perguntas que mais trazem alguém à Ajuda, cada uma levando direto à resposta.
const ATALHOS: { q: string; alvo: string }[] = [
  { q: "Preciso de todas as chaves?", alvo: "faq-chaves" },
  { q: "Quanto custa usar?", alvo: "faq-custo" },
  { q: "A busca da Apollo voltou vazia", alvo: "faq-apollo-vazio" },
  { q: "Como convido minha equipe?", alvo: "faq-equipe" },
];

export default function Ajuda() {
  const { slug } = useParams<{ slug?: string }>();
  const [termo, setTermo] = useState("");
  const [ativa, setAtiva] = useState(SECOES[0].id);
  const refs = useRef<Record<string, HTMLElement | null>>({});

  // Sumário acompanha a rolagem: a seção mais alta ainda visível fica marcada.
  useEffect(() => {
    if (slug) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visiveis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visiveis[0]) setAtiva(visiveis[0].target.id);
      },
      { rootMargin: "-10% 0px -70% 0px" },
    );
    for (const el of Object.values(refs.current)) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, [slug]);

  if (slug) return <GuiaPage slug={slug} />;

  const q = termo.trim();
  const { faq, guias } = buscarAjuda(termo);
  // FAQ fora de qualquer seção cai na última, para nada sumir quando entrar pergunta nova.
  const naSecao = new Set(SECOES.flatMap((x) => x.faq));
  const secoes = SECOES.map((sec, i) => ({
    ...sec,
    guias: guias.filter((g) => sec.guias.includes(g.slug)),
    faq: faq.filter((f) => sec.faq.includes(f.id) || (i === SECOES.length - 1 && !naSecao.has(f.id))),
  }));
  const visiveis = secoes.filter((sec) => sec.guias.length + sec.faq.length > 0);
  const resultados = visiveis.reduce((n, sec) => n + sec.guias.length + sec.faq.length, 0);

  const ir = (id: string) => {
    setTermo("");
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Geral"
        title="Ajuda"
        description="Como achar o público, falar com ele e o que fazer quando algo não funciona."
        meta={`atualizado em ${atualizado}`}
      />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--via-text-soft)]" />
        <Input
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
          placeholder="Buscar na ajuda: Apollo, convite, WhatsApp…"
          aria-label="Buscar na ajuda"
          className="h-11 bg-card pl-10"
        />
      </div>

      {!q && (
        <div className="grid gap-2 sm:grid-cols-2">
          {ATALHOS.map((a) => (
            <button
              key={a.alvo}
              type="button"
              onClick={() => ir(a.alvo)}
              className="group flex items-center justify-between gap-3 rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] bg-card px-4 py-3 text-left text-sm text-foreground transition-colors hover:border-[var(--via-navy-20)]"
            >
              {a.q}
              <span className="text-[var(--via-text-soft)] transition-transform group-hover:translate-x-0.5">→</span>
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-8 pt-2 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Sumário" className="hidden lg:block">
          <div className="sticky top-8 space-y-0.5">
            <p className="mb-2 px-3 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">Sumário</p>
            {SECOES.map((sec) => {
              const on = !q && ativa === sec.id;
              const apagada = q && !visiveis.some((v) => v.id === sec.id);
              return (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  onClick={(e) => { e.preventDefault(); ir(sec.id); }}
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-[var(--via-radius-sm)] px-3 py-2 text-sm transition-colors",
                    on ? "bg-[var(--via-navy-04)] font-medium text-foreground" : "text-muted-foreground hover:bg-[var(--via-navy-02)] hover:text-foreground",
                    apagada && "opacity-40",
                  )}
                >
                  <sec.icon className="h-4 w-4 shrink-0" />
                  <span>{sec.titulo}</span>
                </a>
              );
            })}
          </div>
        </nav>

        <div className="min-w-0 space-y-4">
          {q && (
            <p className="text-sm text-muted-foreground">
              {resultados === 0 ? `A ajuda não fala de "${q}". Tente outra palavra, como "chave" ou "WhatsApp".` : `${resultados} ${resultados === 1 ? "resultado" : "resultados"} para "${q}".`}
            </p>
          )}
          {secoes.map((sec) => (
            <section
              key={sec.id}
              id={sec.id}
              ref={(el) => { refs.current[sec.id] = el; }}
              hidden={!visiveis.includes(sec)}
              className="scroll-mt-8 rounded-[var(--via-radius-lg)] border border-[var(--via-border-soft)] bg-card p-6"
            >
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--via-radius-sm)] bg-[var(--via-navy-04)] text-[var(--via-navy)]">
                  <sec.icon className="h-[18px] w-[18px]" />
                </span>
                <h2 className="text-lg font-medium tracking-[-0.015em] text-foreground">{sec.titulo}</h2>
              </div>
              {sec.guias.length > 0 && (
                <ul className="mb-5 grid gap-2 sm:grid-cols-2">
                  {sec.guias.map((g) => (
                    <li key={g.slug}>
                      <Link to={`/ajuda/${g.slug}`} className="row-wash flex h-full items-start gap-3 rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] p-3">
                        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-foreground">{g.titulo}</span>
                          <span className="block text-[13px] text-muted-foreground">{g.passos.length} passos{g.video ? " · com vídeo" : ""}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <div className="space-y-5">
                {sec.faq.map((f) => (
                  <div key={f.id} id={`faq-${f.id}`} className="scroll-mt-8">
                    <h3 className="text-[15px] font-medium text-foreground">{f.pergunta}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{f.resposta}</p>
                    {f.guia && GUIAS.some((g) => g.slug === f.guia) && (
                      <Link to={`/ajuda/${f.guia}`} className="mt-1 inline-block text-sm text-foreground underline underline-offset-4">Ver o guia</Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--via-radius-lg)] border border-[var(--via-border-soft)] bg-card p-6">
            <div>
              <p className="text-base font-medium text-foreground">Não achou o que procurava?</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Refaça a configuração inicial: ela passa por cada chave e cada canal, na ordem.</p>
            </div>
            <Button asChild>
              <Link to="/settings">Abrir Configurações</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
