import { useEffect, useState } from "react";
import { useAlterado } from "@/hooks/useAlterado";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Clock, Loader2, User, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  BR_TIMEZONES, DEFAULT_PREFS, EVALUATION_MAX_PER_SEARCH, PREF_KEYS, WEEKDAYS, prefValue, sendWindowError, useWorkspacePrefs,
  type Audience, type WorkspacePrefs,
} from "@/hooks/useWorkspacePrefs";
import { MODULES_QUERY_KEY } from "@/hooks/useModules";
import { audienceModules } from "@/lib/modules";
import { SalvarSecao } from "@/components/patterns/Configuracoes";

const HOURS = Array.from({ length: 25 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

export const AUDIENCES: { id: Audience; label: string; desc: string; icon: typeof Building2 }[] = [
  { id: "b2b", label: "Empresas (B2B)", desc: "Decisores por cargo, setor e empresa", icon: Building2 },
  { id: "b2c", label: "Pessoas (B2C)", desc: "Consumidores e profissionais liberais nas redes", icon: User },
  { id: "ambos", label: "Os dois", desc: "Escolho a cada busca", icon: Users },
];

/** Grava "Quem você prospecta" e liga os recursos Empresas e Pessoas que combinam. */
export async function salvarPublico(audience: Audience) {
  const now = new Date().toISOString();
  const { error } = await supabase.from("app_settings").upsert({ key: "default_audience", value: audience, updated_at: now }, { onConflict: "key" });
  if (error) throw error;
  const aud = audienceModules(audience);
  const { error: modErr } = await supabase.from("app_modules").upsert(
    [{ key: "b2b", enabled: aud.b2b, updated_at: now }, { key: "b2c", enabled: aud.b2c, updated_at: now }],
    { onConflict: "key" },
  );
  if (modErr) console.warn("[prefs] app_modules:", modErr.message);
}

interface Props {
  compact?: boolean;
  onSaved?: () => void;
}

export default function WorkspacePreferences({ compact = false, onSaved }: Props) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useWorkspacePrefs();
  const [prefs, setPrefs] = useState<WorkspacePrefs>(DEFAULT_PREFS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setPrefs(data);
  }, [data]);
  // Em Configurações, salvar só habilita com mudança (DS Viver de IA). No assistente (compact) é a ação do passo: salva e avança.
  const alterado = useAlterado(prefs, data);

  const set = <K extends keyof WorkspacePrefs>(key: K, value: WorkspacePrefs[K]) => setPrefs((p) => ({ ...p, [key]: value }));

  const save = async () => {
    const email = prefs.resend_from_email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("O e-mail do remetente parece incompleto.");
      return;
    }
    const windowError = sendWindowError(prefs);
    if (windowError) {
      toast.error(windowError);
      return;
    }
    setSaving(true);
    const clean = {
      ...prefs,
      resend_from_email: email,
      default_volume: prefs.evaluation_mode ? Math.min(EVALUATION_MAX_PER_SEARCH, prefs.default_volume) : prefs.default_volume,
    };
    const rows = PREF_KEYS.map((key) => ({ key, value: prefValue(clean, key), updated_at: new Date().toISOString() }));
    const { error } = await supabase.from("app_settings").upsert(rows, { onConflict: "key" });
    setSaving(false);
    if (error) {
      toast.error("Não deu para salvar as preferências.", { description: "Só administradores mudam. Peça a um deles ou tente de novo." });
      return;
    }
    // "Quem você prospecta" liga os recursos Empresas e Pessoas: a busca só mostra os públicos escolhidos.
    const aud = audienceModules(clean.default_audience);
    const now = new Date().toISOString();
    const { error: modErr } = await supabase.from("app_modules").upsert(
      [{ key: "b2b", enabled: aud.b2b, updated_at: now }, { key: "b2c", enabled: aud.b2c, updated_at: now }],
      { onConflict: "key" },
    );
    if (modErr) console.warn("[prefs] app_modules:", modErr.message);
    toast.success("Preferências salvas.");
    queryClient.invalidateQueries({ queryKey: ["workspace-prefs"] });
    queryClient.invalidateQueries({ queryKey: MODULES_QUERY_KEY });
    onSaved?.();
  };

  if (isLoading) {
    return <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label>Quem você prospecta</Label>
        <div className={cn("grid gap-2", compact ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 md:grid-cols-3")}>
          {AUDIENCES.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => set("default_audience", a.id)}
              aria-pressed={prefs.default_audience === a.id}
              className={cn(
                "lift text-left rounded-xl border p-3",
                prefs.default_audience === a.id
                  ? "border-[var(--via-navy)] bg-card text-foreground shadow-[inset_0_0_0_1px_var(--via-navy)]"
                  : "border-[var(--via-border-soft)] bg-card hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02)]",
              )}
            >
              <a.icon className="w-4 h-4 text-foreground mb-1" strokeWidth={1.75} />
              <p className="text-sm font-medium text-foreground">{a.label}</p>
              <p className="text-xs text-muted-foreground">{a.desc}</p>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Define quais fontes aparecem primeiro na busca. Dá para trocar em cada busca.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="pref-country">País padrão</Label>
          <Input id="pref-country" value={prefs.default_country} onChange={(e) => set("default_country", e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Pessoas por busca: {prefs.default_volume}</Label>
          <Slider min={10} max={500} step={5} value={[prefs.default_volume]} onValueChange={([v]) => set("default_volume", v)} />
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--via-navy-08)] p-3">
        <div>
          <p className="text-sm font-medium text-foreground">Enriquecer automaticamente</p>
          <p className="text-xs text-muted-foreground">Depois de cada busca, procura site, telefone e e-mail de quem veio sem.</p>
        </div>
        <Switch checked={prefs.auto_enrich} onCheckedChange={(v) => set("auto_enrich", v)} aria-label="Enriquecer automaticamente" />
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--via-navy-08)] p-3">
        <div>
          <p className="text-sm font-medium text-foreground">Modo avaliação</p>
          <p className="text-xs text-muted-foreground">
            Cada busca traz no máximo {EVALUATION_MAX_PER_SEARCH} contatos. Para ver uma lista real com as chaves grátis (Tavily, Firecrawl, Apify) antes de pagar uma fonte. Desligue quando for para valer.
          </p>
        </div>
        <Switch checked={prefs.evaluation_mode} onCheckedChange={(v) => set("evaluation_mode", v)} aria-label="Modo avaliação" />
      </div>

      <div className="space-y-2">
        <Label>Remetente dos e-mails (Resend)</Label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input placeholder="Nome (ex.: Ana da Clínica Sorriso)" value={prefs.resend_from_name} onChange={(e) => set("resend_from_name", e.target.value)} />
          <Input type="email" placeholder="contato@seudominio.com.br" value={prefs.resend_from_email} onChange={(e) => set("resend_from_email", e.target.value)} />
        </div>
        <p className="text-xs text-muted-foreground">O domínio precisa estar verificado no Resend. Sem isso o e-mail sai de onboarding@resend.dev, que só entrega para você mesmo.</p>
      </div>

      {!compact && <SendWindowFields prefs={prefs} onChange={set} />}

      <SalvarSecao rotulo="Salvar preferências" alterado={compact || alterado} salvando={saving} onSalvar={save} />
    </div>
  );
}

interface SendWindowProps {
  prefs: WorkspacePrefs;
  onChange: <K extends keyof WorkspacePrefs>(key: K, value: WorkspacePrefs[K]) => void;
}

// Horário em que o WhatsApp pode sair (campanha, fluxo frio, follow-up, 1 a 1). Fora dele o envio espera.
function SendWindowFields({ prefs, onChange }: SendWindowProps) {
  const toggleDay = (iso: number) => {
    const has = prefs.send_weekdays.includes(iso);
    onChange("send_weekdays", has ? prefs.send_weekdays.filter((d) => d !== iso) : [...prefs.send_weekdays, iso].sort((a, b) => a - b));
  };
  const error = sendWindowError(prefs);

  return (
    <div className="space-y-3 rounded-xl border border-[var(--via-navy-08)] p-3">
      <div className="flex items-start gap-2">
        <Clock className="w-4 h-4 mt-0.5 text-muted-foreground" strokeWidth={1.75} />
        <div>
          <p className="text-sm font-medium text-foreground">Janela de envio do WhatsApp</p>
          <p className="text-xs text-muted-foreground">
            Fora deste horário nenhuma mensagem fria sai: a campanha espera a próxima abertura. Resposta a quem escreveu nas últimas 24 h pode sair a qualquer hora.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="pref-window-start">Começa às</Label>
          <Select value={String(prefs.send_window_start)} onValueChange={(v) => onChange("send_window_start", Number(v))}>
            <SelectTrigger id="pref-window-start"><SelectValue /></SelectTrigger>
            <SelectContent>{HOURS.slice(0, 24).map((h) => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pref-window-end">Termina às</Label>
          <Select value={String(prefs.send_window_end)} onValueChange={(v) => onChange("send_window_end", Number(v))}>
            <SelectTrigger id="pref-window-end"><SelectValue /></SelectTrigger>
            <SelectContent>{HOURS.slice(1).map((h) => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pref-timezone">Fuso</Label>
          <Select value={prefs.workspace_timezone} onValueChange={(v) => onChange("workspace_timezone", v)}>
            <SelectTrigger id="pref-timezone"><SelectValue /></SelectTrigger>
            <SelectContent>
              {BR_TIMEZONES.map((tz) => <SelectItem key={tz.id} value={tz.id}>{tz.label}</SelectItem>)}
              {!BR_TIMEZONES.some((tz) => tz.id === prefs.workspace_timezone) && (
                <SelectItem value={prefs.workspace_timezone}>{prefs.workspace_timezone}</SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>Dias da semana</Label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana com envio">
          {WEEKDAYS.map((d) => {
            const active = prefs.send_weekdays.includes(d.iso);
            return (
              <button
                key={d.iso}
                type="button"
                onClick={() => toggleDay(d.iso)}
                aria-pressed={active}
                // Dia marcado é seleção, não ação: contorno navy, sem preencher (o navy cheio é só do Salvar).
                className={cn(
                  "pill border transition-colors",
                  active ? "border-[var(--via-navy)] bg-[var(--via-navy-06)] text-foreground" : "pill--soft border-transparent text-muted-foreground",
                )}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
