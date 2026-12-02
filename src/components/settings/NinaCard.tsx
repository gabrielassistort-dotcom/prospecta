import { useEffect, useState } from "react";
import { useAlterado } from "@/hooks/useAlterado";
import { Copy, Link2, Loader2, PlugZap, Save } from "lucide-react";
import { BrandIcon } from "@/components/brand/brand-icon";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SecretKeyField from "@/components/settings/SecretKeyField";
import NinaTemplatesPanel from "@/components/settings/NinaTemplatesPanel";
import { useAppSecretStatus, saveAppSecret, removeAppSecret } from "@/hooks/useAppSecrets";

// Conexão com a Nina Zernio (logo oficial da Zernio, do kit de marcas): URL da lead-inbound e texto da origem em app_settings, chave de entrada no cofre.
interface Props {
  canEdit: boolean;
  /** Recurso "Enviar para a Nina" (Configurações › Recursos) ligado: mostra o botão na lista e libera o aquecimento automático. */
  moduleOn: boolean;
  onEnableModule: () => Promise<void>;
  /** No assistente de configuração: só a conexão (URL, chave, origem e teto). Modelos e aviso de resposta ficam em Configurações. */
  compact?: boolean;
}

const DEFAULT_CAP = "50";

export default function NinaCard({ canEdit, moduleOn, onEnableModule, compact = false }: Props) {
  const secrets = useAppSecretStatus(canEdit);
  const tokenStatus = secrets.statusOf("nina_token");
  const [url, setUrl] = useState("");
  const [origin, setOrigin] = useState("");
  const [savedUrl, setSavedUrl] = useState("");
  const [cap, setCap] = useState(DEFAULT_CAP);
  const [replyUrl, setReplyUrl] = useState("");
  const [loadingReplyUrl, setLoadingReplyUrl] = useState(false);

  // O endereço leva um token: só é buscado quando o admin pede, e não fica na tela de quem não pediu.
  const showReplyUrl = async () => {
    setLoadingReplyUrl(true);
    try {
      const { data, error } = await supabase.functions.invoke("deliver-nina", { body: { action: "reply_webhook_url" } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      if (!data?.ok || !data.url) throw new Error(data?.message || "O servidor não devolveu o endereço.");
      setReplyUrl(data.url);
    } catch (e) {
      toastErro("buscar o endereço de aviso", e);
    } finally {
      setLoadingReplyUrl(false);
    }
  };

  const copyReplyUrl = async () => {
    try { await navigator.clipboard.writeText(replyUrl); toast.success("Endereço copiado."); }
    catch { toast.info("Selecione o endereço e copie com Ctrl+C."); }
  };
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [carga, setCarga] = useState<number | null>(null);
  const alterado = useAlterado({ url, origin, token, cap }, carga);

  useEffect(() => {
    supabase.from("app_settings").select("key, value").in("key", ["nina_url", "nina_origin_label", "nina_daily_cap"]).then(({ data }) => {
      for (const row of data ?? []) {
        if (row.key === "nina_url" && row.value) { setUrl(row.value); setSavedUrl(row.value); }
        if (row.key === "nina_daily_cap" && row.value) setCap(row.value);
        if (row.key === "nina_origin_label" && row.value) setOrigin(row.value);
      }
      setCarga(Date.now());
    });
  }, []);

  const save = async () => {
    const clean = url.trim();
    if (clean && !/^https:\/\/.+\/functions\/v1\/lead-inbound\/?$/.test(clean)) {
      toast.error("A URL deve terminar em /functions/v1/lead-inbound.");
      return;
    }
    const capNumber = Math.floor(Number(cap));
    if (!Number.isFinite(capNumber) || capNumber < 1 || capNumber > 1000) {
      toast.error("O teto diário é um número de 1 a 1.000.");
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const { error } = await supabase.from("app_settings").upsert(
        [
          { key: "nina_url", value: clean, updated_at: now },
          { key: "nina_origin_label", value: origin.trim().slice(0, 80), updated_at: now },
          { key: "nina_daily_cap", value: String(capNumber), updated_at: now },
        ],
        { onConflict: "key" },
      );
      if (error) throw new Error(error.message);
      const hadToken = tokenStatus.configured;
      if (token.trim()) {
        await saveAppSecret("nina_token", token.trim());
        setToken("");
        await secrets.refresh();
      }
      setSavedUrl(clean);
      setCap(String(capNumber));
      // Conexão completa: liga o recurso, para o botão e o aquecimento automático funcionarem sem outro passo.
      if (!!clean && (hadToken || !!token.trim()) && !moduleOn) {
        await onEnableModule();
        toast.success("Nina salva. O envio para a Nina já está ligado nas listas.");
      } else {
        toast.success("Nina salva.");
      }
      setCarga(Date.now());
    } catch (e) {
      toastErro("salvar a Nina", e);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke("deliver-nina", { body: { action: "test" } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const parsed = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        throw new Error(parsed?.message || error.message);
      }
      if (!data?.ok) throw new Error(data?.message || "A Nina não respondeu.");
      toast.success(data.message);
    } catch (e) {
      toastErro("testar a Nina", e, "Confira a URL e a chave e teste de novo.");
    } finally {
      setTesting(false);
    }
  };

  const configured = !!savedUrl && tokenStatus.configured;
  const stateLabel = !configured ? "Não configurada" : moduleOn ? "Conectada" : "Conectada, envio desligado";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          <BrandIcon id="zernio" size={20} /> <span>Nina Zernio</span>
          <span className="pill pill--soft text-muted-foreground font-normal">{stateLabel}</span>
        </CardTitle>
        <CardDescription>
          A Nina recebe os contatos da lista e manda o primeiro contato pelo WhatsApp oficial, com o modelo escolhido nela.
          Na Nina, em Configurações › Canais e leads › Entrada de leads, copie o endereço que termina em /functions/v1/lead-inbound, gere a chave que começa com nina_ e escolha o template de primeiro contato.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {configured && !moduleOn && (
          <p className="text-sm text-muted-foreground">
            A conexão está salva, mas o envio está desligado em Configurações › Recursos.
            {canEdit && <Button variant="link" className="h-auto px-1 py-0" onClick={() => void onEnableModule().then(() => toast.success("Envio para a Nina ligado.")).catch((e) => toastErro("ligar o envio", e))}>Ligar agora</Button>}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="nina-url">URL da entrada de leads</Label>
          <Input id="nina-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://<projeto>.supabase.co/functions/v1/lead-inbound" className="font-mono text-sm" disabled={!canEdit} />
        </div>
        <SecretKeyField
          id="nina-token"
          label="Chave de entrada"
          value={token}
          onChange={setToken}
          status={tokenStatus}
          onRemove={canEdit ? async () => { await removeAppSecret("nina_token"); await secrets.refresh(); } : undefined}
          placeholder="nina_..."
          hint="Fica no cofre do servidor; a tela só mostra os 4 últimos caracteres."
        />
        <div className="space-y-2">
          <Label htmlFor="nina-origin">Texto de origem padrão <span className="text-[13px] text-muted-foreground">(opcional)</span></Label>
          <Input id="nina-origin" value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Ex.: seu perfil no Instagram" maxLength={80} disabled={!canEdit} />
          <p className="text-[13px] text-muted-foreground">
            Se o modelo da Nina tiver uma 2ª variável (a origem do lead), é este texto que o lead lê. Em branco, a Nina usa o padrão dela.
            O nome da lista nunca vai para a mensagem. Lista ou pasta com modelo de aquecimento usa o texto do modelo.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="nina-cap">Teto de primeiros contatos em 24 horas</Label>
          <Input id="nina-cap" type="number" min={1} max={1000} inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} className="w-32 tabular-nums" disabled={!canEdit} />
          <p className="text-[13px] text-muted-foreground">
            O aquecimento automático para quando chega neste número e continua no ciclo seguinte. O envio pelo botão da lista também conta.
          </p>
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
        {canEdit && !compact && (
          <div className="space-y-2 border-t border-[var(--via-navy-08)] pt-4">
            <p className="text-sm font-medium text-foreground">Aviso de resposta</p>
            <p className="text-[13px] text-muted-foreground">
              Para o Prospecta saber que o lead respondeu à Nina (marcar como respondeu e enviar ao Flow CRM), cadastre este endereço na Nina,
              em Configurações › Canais e leads › Webhooks de saída, e marque os eventos lead.qualified, deal.stage_changed, appointment.scheduled,
              handoff.requested e opt_out.registered. A Nina não avisa a primeira mensagem do lead: o aviso chega quando ela qualifica o lead,
              muda a etapa, agenda ou passa para uma pessoa. O pedido de saída (opt_out) tira o contato dos envios do Prospecta.
            </p>
            {replyUrl ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input readOnly value={replyUrl} aria-label="Endereço de aviso de resposta" className="min-w-0 flex-1 font-mono text-[13px]" onFocus={(e) => e.currentTarget.select()} />
                <Button variant="outline" size="sm" className="gap-1.5" onClick={copyReplyUrl}><Copy className="h-4 w-4" /> Copiar</Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={showReplyUrl} disabled={loadingReplyUrl}>
                {loadingReplyUrl ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Mostrar o endereço
              </Button>
            )}
            <p className="text-[13px] text-muted-foreground">Trate o endereço como uma senha: quem tem ele consegue marcar leads como respondidos.</p>
          </div>
        )}
        {compact
          ? <p className="text-[13px] text-muted-foreground">Modelos de aquecimento e aviso de resposta ficam em Configurações › Nina Zernio.</p>
          : <NinaTemplatesPanel canEdit={canEdit} />}
      </CardContent>
    </Card>
  );
}
