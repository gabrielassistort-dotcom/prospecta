import { useEffect, useState } from "react";
import { Loader2, PlugZap, Save } from "lucide-react";
import { BrandTile } from "@/components/brand/brand-icon";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SecretKeyField from "@/components/settings/SecretKeyField";
import MetaTemplatesList from "@/components/settings/MetaTemplatesList";
import { useAppSecretStatus, saveAppSecret, removeAppSecret } from "@/hooks/useAppSecrets";

// WhatsApp oficial (Cloud API da Meta): conexão e modelos. IDs em app_settings, token no cofre do servidor,
// teste pela function meta-whatsapp (o resultado fica em app_settings.meta_whatsapp_status). Depois de conectado,
// a lista de modelos aprovados aparece embaixo.
interface MetaStatus {
  ok: boolean;
  message: string;
  display_phone_number?: string | null;
  verified_name?: string | null;
  quality_rating?: string | null;
  tested_at?: string;
}

const QUALITY: Record<string, string> = { GREEN: "alta", YELLOW: "média", RED: "baixa" };
const ID_RE = /^\d{6,25}$/;

export default function MetaWhatsAppCard({ canEdit }: { canEdit: boolean }) {
  const secrets = useAppSecretStatus(canEdit);
  const tokenStatus = secrets.statusOf("meta_access_token");
  const [phoneId, setPhoneId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<MetaStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    supabase.from("app_settings").select("key, value").in("key", ["meta_phone_number_id", "meta_waba_id", "meta_whatsapp_status"]).then(({ data }) => {
      for (const row of data ?? []) {
        if (row.key === "meta_phone_number_id") setPhoneId(row.value ?? "");
        if (row.key === "meta_waba_id") setWabaId(row.value ?? "");
        if (row.key === "meta_whatsapp_status" && row.value) {
          try { setStatus(JSON.parse(row.value)); } catch { /* status antigo ilegível: o próximo teste regrava */ }
        }
      }
    });
  }, []);

  const save = async () => {
    const p = phoneId.trim();
    const w = wabaId.trim();
    if ((p && !ID_RE.test(p)) || (w && !ID_RE.test(w))) {
      toast.error("Phone Number ID e ID da conta (WABA) têm só números.");
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const { error } = await supabase.from("app_settings").upsert(
        [{ key: "meta_phone_number_id", value: p, updated_at: now }, { key: "meta_waba_id", value: w, updated_at: now }],
        { onConflict: "key" },
      );
      if (error) throw new Error(error.message);
      if (token.trim()) {
        await saveAppSecret("meta_access_token", token.trim());
        setToken("");
        await secrets.refresh();
      }
      toast.success("WhatsApp oficial salvo. Clique em Testar para conferir com a Meta.");
    } catch (e) {
      toastErro("salvar o WhatsApp oficial", e);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke("meta-whatsapp", { body: { action: "test" } });
      let result = data as { ok?: boolean; message?: string; status?: MetaStatus } | null;
      if (error) {
        const ctx = (error as { context?: Response }).context;
        result = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
        if (!result?.message) throw new Error(error.message);
      }
      if (result?.status) setStatus(result.status);
      if (result?.ok) toast.success(result.message); else toastErro("testar com a Meta", result?.message, "A Meta não respondeu. Tente de novo em instantes.");
    } catch (e) {
      toastErro("testar com a Meta", e);
    } finally {
      setTesting(false);
    }
  };

  const ready = tokenStatus.configured && ID_RE.test(phoneId.trim()) && ID_RE.test(wabaId.trim());

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2.5"><BrandTile id="meta_official" size={28} /> WhatsApp oficial (Meta)</CardTitle>
        <CardDescription>
          API oficial do WhatsApp: sem risco de banimento por volume, com limite diário que a Meta aumenta conforme a qualidade do número. Primeiro contato só por modelo aprovado pela Meta.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground rounded-xl border border-[var(--via-navy-08)] px-3 py-2">
          Com o número conectado, as campanhas podem enviar por ele: em Nova campanha › Mensagem, escolha "Número oficial (Meta)" e um modelo aprovado. Follow-up, fluxos e abordagem 1 a 1 seguem pela Evolution por enquanto.
        </p>

        {status && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={status.ok ? "pill pill--success" : "pill pill--danger"}>{status.ok ? "conectado" : "falhou"}</span>
            <span className="text-muted-foreground">
              {status.ok
                ? [status.display_phone_number, status.verified_name, status.quality_rating ? `qualidade ${QUALITY[status.quality_rating] ?? status.quality_rating}` : null].filter(Boolean).join(" · ")
                : status.message}
            </span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="meta-phone-id">Phone Number ID</Label>
            <Input id="meta-phone-id" value={phoneId} onChange={(e) => setPhoneId(e.target.value)} placeholder="123456789012345" inputMode="numeric" className="font-mono text-sm" disabled={!canEdit} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meta-waba-id">ID da conta do WhatsApp Business (WABA)</Label>
            <Input id="meta-waba-id" value={wabaId} onChange={(e) => setWabaId(e.target.value)} placeholder="987654321098765" inputMode="numeric" className="font-mono text-sm" disabled={!canEdit} />
          </div>
        </div>
        <SecretKeyField
          id="meta-token"
          label="Token de acesso permanente"
          value={token}
          onChange={setToken}
          status={tokenStatus}
          onRemove={canEdit ? async () => { await removeAppSecret("meta_access_token"); await secrets.refresh(); } : undefined}
          placeholder="EAAG..."
          hint="Token de um usuário do sistema, com as permissões whatsapp_business_management e whatsapp_business_messaging. Fica no cofre do servidor; a tela só mostra os 4 últimos caracteres."
        />
        <Link to="/ajuda/whatsapp-oficial" target="_blank" rel="noopener" className="inline-block text-xs font-medium text-foreground underline-offset-4 hover:underline">
          Como configurar, passo a passo
        </Link>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar
            </Button>
            <Button variant="outline" onClick={test} disabled={testing || !ready} className="gap-2">
              {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Testar
            </Button>
          </div>
        )}
        {status?.ok && <MetaTemplatesList canSync={canEdit} />}
      </CardContent>
    </Card>
  );
}
