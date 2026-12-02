import { useEffect, useState } from "react";
import { NINA_VISIVEL } from "@/lib/modules";
import { useAlterado } from "@/hooks/useAlterado";
import { Loader2, PlugZap, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import SecretKeyField from "@/components/settings/SecretKeyField";
import { useAppSecretStatus, saveAppSecret, removeAppSecret } from "@/hooks/useAppSecrets";

interface Props {
  canEdit: boolean;
  /** Recurso "Enviar para o Flow CRM" (Configurações › Recursos) ligado: é ele que mostra o botão na lista. */
  moduleOn: boolean;
  /** Liga o recurso quando a conexão fica completa, para o botão aparecer na lista sem outro passo. */
  onEnableModule: () => Promise<void>;
}

// Conexão com o Flow CRM da suíte: URL do webhook-inbound em app_settings, token no cofre do servidor.
// O cartão aparece sempre em Integrações (antes só depois de ligar o recurso, e parecia não existir).
export default function FlowCrmCard({ canEdit, moduleOn, onEnableModule }: Props) {
  const secrets = useAppSecretStatus(canEdit);
  const tokenStatus = secrets.statusOf("flowcrm_token");
  const [url, setUrl] = useState("");
  const [savedUrl, setSavedUrl] = useState("");
  const [token, setToken] = useState("");
  const [onReply, setOnReply] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  // Salvar só habilita quando algo mudou (DS Viver de IA). A referência é o que veio do banco, refeita a cada carga/salvamento.
  const [carga, setCarga] = useState<number | null>(null);
  const alterado = useAlterado({ url, token, onReply }, carga);

  useEffect(() => {
    supabase.from("app_settings").select("key, value").in("key", ["flowcrm_url", "flowcrm_on_reply"]).then(({ data }) => {
      for (const row of data ?? []) {
        if (row.key === "flowcrm_url" && row.value) { setUrl(row.value); setSavedUrl(row.value); }
        if (row.key === "flowcrm_on_reply") setOnReply(row.value === "true");
      }
      setCarga(Date.now());
    });
  }, []);

  const save = async () => {
    const clean = url.trim();
    if (clean && !/^https:\/\/.+\/functions\/v1\/webhook-inbound\/?$/.test(clean)) {
      toast.error("A URL deve terminar em /functions/v1/webhook-inbound.");
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const { error } = await supabase.from("app_settings").upsert(
        [{ key: "flowcrm_url", value: clean, updated_at: now }, { key: "flowcrm_on_reply", value: onReply ? "true" : "false", updated_at: now }],
        { onConflict: "key" },
      );
      if (error) throw new Error(error.message);
      const hadToken = tokenStatus.configured;
      if (token.trim()) {
        await saveAppSecret("flowcrm_token", token.trim());
        setToken("");
        await secrets.refresh();
      }
      setSavedUrl(clean);
      // Conexão completa: liga o recurso, para o botão "Enviar para o Flow CRM" aparecer nas listas.
      const complete = !!clean && (hadToken || !!token.trim());
      if (complete && !moduleOn) {
        await onEnableModule();
        toast.success("Flow CRM salvo. O botão Enviar para o Flow CRM já aparece nas listas.");
      } else {
        toast.success("Flow CRM salvo.");
      }
      setCarga(Date.now());
    } catch (e) {
      toastErro("salvar o Flow CRM", e);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke("deliver-flowcrm", { body: { action: "test" } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      if (!data?.ok) throw new Error(data?.message || "O Flow CRM não respondeu.");
      toast.success(data.message);
    } catch (e) {
      toastErro("testar o Flow CRM", e, "Confira a URL e a chave e teste de novo.");
    } finally {
      setTesting(false);
    }
  };

  const configured = !!savedUrl && tokenStatus.configured;
  const stateLabel = !configured ? "Não configurado" : moduleOn ? "Conectado" : "Conectado, envio desligado";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          <Send className="w-4 h-4" /> <span>Flow CRM</span>
          <span className="pill pill--soft text-muted-foreground font-normal">{stateLabel}</span>
        </CardTitle>
        <CardDescription>
          Os contatos da lista chegam no Flow CRM da suíte com a tag prospecção.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!configured && (
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>No Flow CRM, abra as integrações e copie a URL da função webhook-inbound.</li>
            <li>Copie também o token de entrada, que começa com fcrm_.</li>
            <li>Cole os dois aqui, salve e use Testar. O botão Enviar para o Flow CRM passa a aparecer dentro de cada lista.</li>
          </ol>
        )}
        {configured && !moduleOn && (
          <p className="text-sm text-muted-foreground">
            A conexão está salva, mas o envio está desligado em Configurações › Recursos.
            {canEdit && <Button variant="link" className="h-auto px-1 py-0" onClick={() => void onEnableModule().then(() => toast.success("Envio para o Flow CRM ligado.")).catch((e) => toastErro("ligar o envio", e))}>Ligar agora</Button>}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="flowcrm-url">URL do webhook-inbound</Label>
          <Input id="flowcrm-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://<projeto>.supabase.co/functions/v1/webhook-inbound" className="font-mono text-sm" disabled={!canEdit} />
        </div>
        <SecretKeyField
          id="flowcrm-token"
          label="Token"
          value={token}
          onChange={setToken}
          status={tokenStatus}
          onRemove={canEdit ? async () => { await removeAppSecret("flowcrm_token"); await secrets.refresh(); } : undefined}
          placeholder="fcrm_..."
          hint="Fica no cofre do servidor; a tela só mostra os 4 últimos caracteres."
        />
        <div className="flex items-start gap-3 rounded-xl border border-[var(--via-navy-08)] p-5">
          <Switch id="flowcrm-on-reply" checked={onReply} onCheckedChange={setOnReply} disabled={!canEdit} className="mt-0.5" />
          <div>
            <Label htmlFor="flowcrm-on-reply" className="text-sm font-medium text-foreground">Enviar ao Flow CRM quando o lead responder</Label>
            <p className="text-[13px] text-muted-foreground">
              Na primeira resposta do lead, o contato vai sozinho para o Flow CRM com a tag prospecção, uma vez só.
              {NINA_VISIVEL
                ? "Vale para resposta à Nina, pelo WhatsApp do Prospecta e por e-mail. Quem pede para sair não vai. Nas conversas da Nina, o envio acontece quando ela qualifica o lead, muda a etapa, agenda ou passa para uma pessoa: cadastre na Nina o endereço de aviso que está em Configurações › Nina Zernio."
                : "Vale para resposta pelo WhatsApp do Prospecta e por e-mail. Quem pede para sair não vai."}
            </p>
          </div>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={saving || !alterado} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar
            </Button>
            <Button variant="outline" onClick={test} disabled={testing || !tokenStatus.configured || !url.trim()} className="gap-2">
              {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Testar
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
