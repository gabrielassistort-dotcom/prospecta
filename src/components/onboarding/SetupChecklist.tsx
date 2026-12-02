import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandIcon } from "@/components/brand/brand-icon";
import { supabase } from "@/integrations/supabase/client";
import { useModules } from "@/hooks/useModules";
import { useProviders } from "@/hooks/useProviders";
import { useAppSecretStatus } from "@/hooks/useAppSecrets";
import { isUsable, providerById, type ProviderConnection, type ProviderRole } from "@/lib/providers";
import { needsWhatsApp } from "@/lib/modules";

// marca: o item é uma conexão de ferramenta e leva o logo oficial (DS Viver de IA).
interface Item { id: string; label: string; done: boolean; optional?: boolean; to: string; marca?: string }

const anyUsable = (connections: ProviderConnection[], role: ProviderRole) =>
  connections.some((c) => isUsable(c) && providerById(c.provider)?.roles.includes(role));

// Cartão "Configuração X de Y" no painel: aparece enquanto o assistente não foi concluído, para quem
// saiu no meio. Cada item leva para onde se resolve.
export default function SetupChecklist({ onOpenWizard }: { onOpenWizard: () => void }) {
  const { state } = useModules();
  const providers = useProviders();
  const secrets = useAppSecretStatus(true);
  const { data: settings } = useQuery({
    queryKey: ["setup-checklist-settings"],
    queryFn: async () => {
      const [{ data: rows }, { count }] = await Promise.all([
        supabase.from("app_settings").select("key, value").in("key", ["default_audience", "evolution_api_url", "resend_from_email"]),
        supabase.from("whatsapp_instances").select("id", { count: "exact", head: true }).eq("status", "connected"),
      ]);
      const map = new Map((rows ?? []).map((r) => [r.key, r.value]));
      return { audience: !!map.get("default_audience"), evoUrl: !!map.get("evolution_api_url"), sender: !!map.get("resend_from_email"), instances: count ?? 0 };
    },
  });

  if (!settings || providers.isLoading) return null;

  const items: Item[] = [
    { id: "audience", label: "Público definido", done: settings.audience, to: "/settings" },
    { id: "source", label: "Uma fonte de prospecção conectada", done: anyUsable(providers.connections, "discovery"), to: "/settings" },
  ];
  if (state.enriquecimento) items.push({ id: "phone", label: "Provedor de telefone (cascata)", done: anyUsable(providers.connections, "phone"), optional: true, to: "/settings" });
  if (needsWhatsApp(state)) {
    items.push({ id: "evolution", marca: "evolution", label: "Evolution API (URL e chave)", done: settings.evoUrl && secrets.statusOf("evolution_api_key").configured, to: "/settings" });
    items.push({ id: "instance", marca: "whatsapp", label: "Número de WhatsApp conectado", done: settings.instances > 0, to: "/instances" });
  }
  if (state.email) items.push({ id: "email", marca: "resend", label: "Resend e remetente do e-mail", done: anyUsable(providers.connections, "email") && settings.sender, to: "/settings" });

  const required = items.filter((i) => !i.optional);
  const done = required.filter((i) => i.done).length;
  if (done === required.length) return null;

  return (
    <section className="glass-card p-5" aria-label="Configuração pendente">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow mb-1">Configuração</p>
          <h3 className="text-[16px] font-medium tracking-[-0.012em] text-foreground">
            <span className="font-mono tabular-nums">{done} de {required.length}</span> passos concluídos
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">Termine quando quiser. A busca já funciona com uma fonte conectada.</p>
        </div>
        <Button onClick={onOpenWizard} className="gap-2"><Settings2 className="h-4 w-4" /> Continuar configuração</Button>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.id}>
            <Link to={i.to} className="row-wash flex items-center gap-2 rounded-xl px-3 py-2 text-sm">
              {i.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> : <Circle className="h-4 w-4 shrink-0 text-[var(--via-navy-25)]" />}
              {i.marca && <span aria-hidden className="inline-flex shrink-0"><BrandIcon id={i.marca} size={16} /></span>}
              <span className={i.done ? "text-muted-foreground" : "text-foreground"}>{i.label}</span>
              {i.optional && <span className="ml-auto font-mono text-[10px] text-[var(--via-ink-3)]">opcional</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
