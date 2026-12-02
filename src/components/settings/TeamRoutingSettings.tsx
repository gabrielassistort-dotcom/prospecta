import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAlterado } from "@/hooks/useAlterado";
import { SalvarSecao } from "@/components/patterns/Configuracoes";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  DEFAULT_TEAM_SETTINGS, REPLY_ALERT_MAX, REPLY_ALERT_MIN, TEAM_SETTING_KEYS, parseTeamSettings, replyAlertError, teamSettingRows,
  type AutoAssign, type TeamSettings,
} from "@/lib/teamSettings";

const KEY = ["team-settings"];

const ASSIGN_OPTIONS: { id: AutoAssign; label: string; desc: string }[] = [
  { id: "off", label: "Desligada", desc: "O lead novo fica sem dono até alguém assumir" },
  { id: "round_robin", label: "Rodízio entre a equipe", desc: "Vai para quem recebeu menos leads nos últimos 7 dias" },
];

/** Configurações › Geral: quem fica com o lead, quando o dono é avisado e a trava de e-mail não verificado. */
export default function TeamRoutingSettings({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<TeamSettings> => {
      const { data, error } = await supabase.from("app_settings").select("key, value").in("key", [...TEAM_SETTING_KEYS]);
      if (error) throw error;
      return parseTeamSettings(data ?? []);
    },
  });
  const [form, setForm] = useState<TeamSettings>(DEFAULT_TEAM_SETTINGS);
  const [minutesText, setMinutesText] = useState(String(DEFAULT_TEAM_SETTINGS.reply_alert_minutes));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setForm(query.data);
    setMinutesText(String(query.data.reply_alert_minutes));
  }, [query.data]);

  // Salvar só habilita com mudança (DS Viver de IA); antes ficava ativo mesmo sem nada mudado.
  const alterado = useAlterado({ form, minutesText }, query.data);
  const minutes = Number(minutesText);
  const minutesError = replyAlertError(minutes);

  const save = async () => {
    if (minutesError) { toast.error(minutesError); return; }
    setSaving(true);
    const { error } = await supabase.from("app_settings").upsert(teamSettingRows({ ...form, reply_alert_minutes: minutes }), { onConflict: "key" });
    setSaving(false);
    if (error) { toast.error("Não deu para salvar as regras da equipe.", { description: "Só administradores mudam. Peça a um deles ou tente de novo." }); return; }
    toast.success("Regras da equipe salvas.");
    queryClient.invalidateQueries({ queryKey: KEY });
  };

  if (query.isLoading) {
    return <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  }
  if (query.error) {
    return <p className="text-sm text-destructive">Não deu para carregar as regras da equipe. Recarregue a página; se continuar, fale com o administrador.</p>;
  }

  return (
    <div className="space-y-5">
      <fieldset className="space-y-2" disabled={!canEdit}>
        <legend className="text-sm font-medium text-foreground mb-2">Distribuição de leads</legend>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2" role="radiogroup" aria-label="Distribuição de leads">
          {ASSIGN_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={form.auto_assign_owner === o.id}
              onClick={() => setForm((f) => ({ ...f, auto_assign_owner: o.id }))}
              className={cn(
                "lift text-left rounded-xl border p-3 disabled:opacity-60",
                form.auto_assign_owner === o.id
                  ? "border-[var(--via-navy)] bg-card text-foreground shadow-[inset_0_0_0_1px_var(--via-navy)]"
                  : "border-[var(--via-border-soft)] bg-card hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02)]",
              )}
            >
              <p className="text-sm font-medium text-foreground">{o.label}</p>
              <p className="text-xs text-muted-foreground">{o.desc}</p>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Quem não é administrador vê só os próprios leads e os sem dono.</p>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--via-navy-08)] p-3">
        <div className="max-w-xl">
          <Label htmlFor="reply-alert-minutes" className="text-sm font-medium text-foreground">
            Avisar o dono quando o lead responder e ficar sem retorno
          </Label>
          <p className="text-xs text-muted-foreground">Se ninguém responder o lead nesse tempo, o dono recebe o aviso para não esfriar a conversa.</p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            id="reply-alert-minutes"
            type="number"
            inputMode="numeric"
            min={REPLY_ALERT_MIN}
            max={REPLY_ALERT_MAX}
            value={minutesText}
            onChange={(e) => setMinutesText(e.target.value)}
            disabled={!canEdit}
            className="w-24 font-mono tabular-nums"
            aria-invalid={!!minutesError}
          />
          <span className="text-sm text-muted-foreground">minutos</span>
        </div>
        {minutesError && <p className="w-full text-xs text-destructive">{minutesError}</p>}
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--via-navy-08)] p-3">
        <div>
          <p className="text-sm font-medium text-foreground">Exigir verificação de e-mail antes de enviar e-mail frio</p>
          <p className="text-xs text-muted-foreground">
            Ligado, e-mail não verificado (ZeroBounce) não recebe campanha nem cadência. Protege a reputação do domínio.
          </p>
        </div>
        <Switch
          checked={form.email_require_verification}
          onCheckedChange={(v) => setForm((f) => ({ ...f, email_require_verification: v }))}
          disabled={!canEdit}
          aria-label="Exigir verificação de e-mail antes de enviar e-mail frio"
        />
      </div>

      {canEdit && (
        <SalvarSecao rotulo="Salvar regras da equipe" alterado={alterado} salvando={saving} bloqueado={!!minutesError} onSalvar={save} />
      )}
    </div>
  );
}
