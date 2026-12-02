import { useState } from "react";
import { Loader2 } from "lucide-react";
import { BrandTile } from "@/components/brand/brand-icon";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import SecretKeyField from "@/components/settings/SecretKeyField";
import { removeAppSecret, saveAppSecret, useAppSecretStatus } from "@/hooks/useAppSecrets";

// Segredo de assinatura do webhook do Resend: sem ele, bounce, reclamação e resposta por e-mail não entram.
export default function ResendWebhookCard() {
  const { statusOf, refresh } = useAppSecretStatus();
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/resend-webhook`;

  const save = async () => {
    if (!value.trim()) return;
    setSaving(true);
    try {
      await saveAppSecret("resend_webhook_secret", value.trim());
      setValue("");
      await refresh();
      toast.success("Segredo do webhook salvo.");
    } catch (e: unknown) {
      toastErro("salvar o segredo", e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5 text-base"><BrandTile id="resend" size={28} /> Webhook do Resend</CardTitle>
        <CardDescription>Recebe bounce, reclamação e respostas por e-mail. Bounce tira só o e-mail; reclamação e "sair" tiram a pessoa de tudo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="eyebrow">URL para colar no Resend › Webhooks</p>
          <code className="block break-all rounded-[10px] border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] px-3 py-2 font-mono text-[12px] text-foreground">{webhookUrl}</code>
          <p className="text-[12px] text-muted-foreground">Eventos: email.delivered, email.bounced, email.complained e email.received.</p>
        </div>
        <SecretKeyField
          id="resend-webhook-secret"
          label="Segredo de assinatura (whsec_...)"
          value={value}
          onChange={setValue}
          status={statusOf("resend_webhook_secret")}
          onRemove={async () => { await removeAppSecret("resend_webhook_secret"); await refresh(); }}
          placeholder="whsec_..."
        />
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving || !value.trim()}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Salvar segredo
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
