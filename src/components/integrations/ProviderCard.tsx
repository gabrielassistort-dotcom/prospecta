import { useState } from "react";
import { CheckCircle2, AlertTriangle, Eye, EyeOff, Loader2, PlugZap, RefreshCw, Trash2, ExternalLink } from "lucide-react";
import { BrandTile } from "@/components/brand/brand-icon";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ProviderConnection, ProviderInfo } from "@/lib/providers";
import type { useProviders } from "@/hooks/useProviders";

interface ProviderCardProps {
  info: ProviderInfo;
  connection?: ProviderConnection;
  providers: ReturnType<typeof useProviders>;
  canEdit: boolean;
}

function StatusBadge({ connection }: { connection?: ProviderConnection }) {
  if (!connection || connection.status === "not_configured") {
    return <span className="pill border-dashed text-muted-foreground">não conectado</span>;
  }
  if (connection.status === "error") {
    return <span className="pill pill--danger"><AlertTriangle className="w-3 h-3" /> erro</span>;
  }
  // Verde só no check de conexão real; desligado recua para a família navy.
  return connection.enabled ? (
    <span className="pill pill--success"><CheckCircle2 className="w-3 h-3" /> conectado</span>
  ) : (
    <span className="pill pill--soft text-muted-foreground"><CheckCircle2 className="w-3 h-3" /> conectado, desligado</span>
  );
}

export default function ProviderCard({ info, connection, providers, canEdit }: ProviderCardProps) {
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [editing, setEditing] = useState(false);
  const connected = connection?.status === "connected" || connection?.status === "error";
  const busy = providers.isRunning && providers.runningVars && "provider" in providers.runningVars && providers.runningVars.provider === info.id;
  const inputId = `key-${info.id}`;

  const save = async () => {
    const key = apiKey.trim();
    if (!key) return;
    const res = await providers.run({ action: "save", provider: info.id, api_key: key });
    if (res.ok) { setApiKey(""); setEditing(false); }
  };

  return (
    // Conectado e ligado: contorno navy 20% (sem sombra). Provedor sempre com o logo oficial (DS Viver de IA).
    <Card className={connection?.enabled && connection.status === "connected" ? "border-[var(--via-navy-20)]" : undefined}>
      <CardContent className="p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
          <BrandTile id={info.id === "google_maps" ? "googlemaps" : info.id} size={40} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-medium text-foreground">{info.name}</h4>
              {info.recommended && <span className="pill pill--solid">recomendado</span>}
              <StatusBadge connection={connection} />
            </div>
            <p className="text-sm text-muted-foreground mt-1">{info.tagline}</p>
          </div>
          </div>
          {connected && canEdit && (
            <Switch
              checked={!!connection?.enabled}
              disabled={!!busy || connection?.status !== "connected"}
              onCheckedChange={(enabled) => providers.run({ action: "toggle", provider: info.id, enabled })}
              aria-label={`Usar ${info.name} nas buscas`}
            />
          )}
        </div>

        <p className="text-xs font-mono tabular-nums text-[var(--via-ink-3)]">{info.pricing}</p>
        {info.caveat && <p className="flex items-start gap-1.5 text-xs text-warning"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{info.caveat}</p>}
        {/* Apollo em plano grátis: a chave vale, mas a busca pela API não. O teste faz a sonda e grava plan_ok. */}
        {connection?.status === "connected" && connection.account_info?.plan_ok === false && (
          <p className="flex items-start gap-1.5 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            Chave válida, mas o seu plano não libera a busca pela API. Use outra fonte ou faça upgrade.
          </p>
        )}

        {connection?.status === "error" && connection.last_error && (
          <p className="text-xs text-destructive">{connection.last_error}</p>
        )}

        {connected && !editing && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs text-[var(--via-ink-3)] font-mono tabular-nums">
              chave ••••{connection?.key_hint || ""}
              {connection?.last_tested_at && ` · testada ${new Date(connection.last_tested_at).toLocaleString("pt-BR")}`}
            </span>
            {canEdit && (
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" className="gap-1 h-8" disabled={!!busy} onClick={() => providers.run({ action: "test", provider: info.id })}>
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Testar
                </Button>
                <Button size="sm" variant="ghost" className="h-8" onClick={() => setEditing(true)}>Trocar chave</Button>
                <Button size="sm" variant="ghost" className="h-8 text-destructive hover:text-destructive" disabled={!!busy}
                  onClick={() => providers.run({ action: "remove", provider: info.id })} aria-label={`Remover ${info.name}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            )}
          </div>
        )}

        {canEdit && (!connected || editing) && (
          <div className="space-y-2">
            <Label htmlFor={inputId} className="text-xs">{info.keyLabel}</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  id={inputId}
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") save(); }}
                  placeholder={info.keyPlaceholder}
                  autoComplete="off"
                  className="pr-9 font-mono text-sm"
                />
                <button type="button" onClick={() => setShowKey(!showKey)} aria-label={showKey ? "Esconder chave" : "Mostrar chave"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {/* Navy só quando há chave para conectar: vazio, o botão recua (uma ação dominante por tela). */}
              <Button onClick={save} disabled={!apiKey.trim() || !!busy} variant={apiKey.trim() ? "default" : "outline"} className="gap-1.5">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Conectar
              </Button>
            </div>
            <div className="flex items-center justify-between">
              <a href={info.keyUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-foreground underline-offset-4 hover:underline inline-flex items-center gap-1">
                Onde pegar a chave <ExternalLink className="w-3 h-3" />
              </a>
              {editing && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setEditing(false); setApiKey(""); }}>Cancelar</Button>}
            </div>
            <p className="text-[11px] text-muted-foreground">A chave é testada e guardada no servidor. Ela não volta para o navegador.</p>
          </div>
        )}

        {!canEdit && !connected && <p className="text-xs text-muted-foreground">Peça a um administrador para conectar.</p>}
      </CardContent>
    </Card>
  );
}
