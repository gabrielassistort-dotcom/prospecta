import { ArrowDown, ArrowUp, Loader2, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useProviders } from "@/hooks/useProviders";
import { useAuth } from "@/hooks/useAuth";
import { PROVIDERS, phoneWaterfall, movePriority, providerById, type ProviderRole, type ProviderId } from "@/lib/providers";
import ProviderCard from "./ProviderCard";

type Props = {
  role?: ProviderRole;
  /** Várias seções de uma vez (tem precedência sobre `role`). */
  roles?: ProviderRole[];
  /** No assistente de configuração: só as integrações em destaque; as opcionais ficam para Configurações. */
  primaryOnly?: boolean;
  showWaterfall?: boolean;
};

const ROLE_TEXT: Record<ProviderRole, { eyebrow: string; title: string; desc: string }> = {
  discovery: { eyebrow: "Descoberta", title: "Onde encontrar as pessoas", desc: "Fontes que montam a lista. Ligue as que quer ver na tela de busca." },
  company: { eyebrow: "Empresa", title: "Dados da empresa", desc: "No enriquecimento, completa telefone, site e endereço da empresa de cada contato. Opcional." },
  phone: { eyebrow: "Telefone", title: "Quem acha o telefone", desc: "Usados na cascata de enriquecimento, na ordem abaixo. O primeiro que acha o número encerra a busca daquela pessoa." },
  email: { eyebrow: "E-mail", title: "Envio de e-mail", desc: "Canal da abordagem por e-mail (Compor e Fila). O remetente fica em Configurações › Geral." },
};

function Waterfall({ providers }: { providers: ReturnType<typeof useProviders> }) {
  const active = phoneWaterfall(providers.connections);
  const order = active.map((c) => c.provider) as ProviderId[];
  const move = (id: ProviderId, delta: -1 | 1) => {
    const next = movePriority(order, id, delta);
    if (next !== order) providers.run({ action: "priority", order: next });
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><Phone className="w-4 h-4" /> Cascata de telefone</CardTitle>
        <CardDescription>A bio e o link do perfil vêm sempre primeiro, porque não custam nada.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--via-navy-04)] text-sm">
          <span className="w-6 text-center font-mono tabular-nums text-[var(--via-ink-3)]">0</span>
          <span className="flex-1">Bio, página e site da pessoa</span>
          <span className="text-xs font-mono text-[var(--via-ink-3)]">grátis</span>
        </div>
        {active.length === 0 && (
          <p className="text-sm text-muted-foreground p-2">Nenhum provedor de telefone ligado. Conecte um abaixo para enriquecer quem não publicou o número.</p>
        )}
        {active.map((c, i) => (
          <div key={c.provider} className="row-wash flex items-center gap-3 p-2.5 rounded-xl border border-[var(--via-navy-08)] text-sm">
            <span className="w-6 text-center font-mono tabular-nums text-[var(--via-ink-3)]">{i + 1}</span>
            <span className="flex-1 font-medium">{providerById(c.provider)?.name}</span>
            <div className="flex gap-1">
              <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === 0 || providers.isRunning}
                onClick={() => move(c.provider, -1)} aria-label={`Subir ${providerById(c.provider)?.name}`}>
                <ArrowUp className="w-3.5 h-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === active.length - 1 || providers.isRunning}
                onClick={() => move(c.provider, 1)} aria-label={`Descer ${providerById(c.provider)?.name}`}>
                <ArrowDown className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default function IntegrationsPanel({ role, roles: rolesProp, showWaterfall = true, primaryOnly = false }: Props) {
  const providers = useProviders();
  const { isAdmin } = useAuth();
  const roles: ProviderRole[] = rolesProp ?? (role ? [role] : ["discovery", "company", "phone"]);

  if (providers.isLoading) {
    return <div className="flex items-center gap-2 text-sm text-muted-foreground p-4"><Loader2 className="w-4 h-4 animate-spin" /> Carregando integrações…</div>;
  }

  return (
    <div className="space-y-6">
      {roles.map((r) => {
        // Sem filtro de papel, quem faz as duas coisas aparece só em "descoberta".
        const all = PROVIDERS.filter((p) => p.roles.includes(r) && (role || r === "discovery" || !p.roles.includes("discovery")));
        const list = all.filter((p) => !p.secondary);
        // Opcionais (ZeroBounce): recolhidas, fora do assistente. Quem já conectou vê a seção aberta.
        const extras = primaryOnly ? [] : all.filter((p) => p.secondary);
        const extrasOpen = extras.some((p) => !!providers.byId(p.id));
        return (
          <section key={r} className="space-y-3">
            <div>
              <p className="eyebrow mb-1">{ROLE_TEXT[r].eyebrow}</p>
              <h3 className="text-base font-medium tracking-[-0.012em] text-foreground">{ROLE_TEXT[r].title}</h3>
              <p className="text-sm text-muted-foreground">{ROLE_TEXT[r].desc}</p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {list.map((p) => (
                <ProviderCard key={p.id} info={p} connection={providers.byId(p.id)} providers={providers} canEdit={isAdmin} />
              ))}
            </div>
            {extras.length > 0 && (
              <details className="rounded-xl border border-[var(--via-navy-08)] px-4 py-3" open={extrasOpen}>
                <summary className="cursor-pointer text-sm font-medium text-foreground">Opcional: verificação de e-mail</summary>
                <p className="mt-2 text-sm text-muted-foreground">
                  Confere se o endereço existe antes do primeiro e-mail para quem nunca respondeu. Com a exigência de verificação ligada
                  em Configurações › Geral, esse primeiro e-mail só sai para endereço verificado.
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {extras.map((p) => (
                    <ProviderCard key={p.id} info={p} connection={providers.byId(p.id)} providers={providers} canEdit={isAdmin} />
                  ))}
                </div>
              </details>
            )}
          </section>
        );
      })}
      {showWaterfall && roles.includes("phone") && <Waterfall providers={providers} />}
    </div>
  );
}
