import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle, ExternalLink, Loader2, PlugZap, Save, ShieldCheck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BrandTile } from "@/components/brand/brand-icon";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SecretKeyField from "@/components/settings/SecretKeyField";
import { useAppSecretStatus } from "@/hooks/useAppSecrets";
import { toastErro } from "@/lib/erros";
import {
  PROFILE_ID_RE, ZERNIO_KEYS_URL, ZERNIO_KEY_RE, ZERNIO_PROFILES_URL, connectRedirectUrl, zernioAction,
  type ZernioAccountView, type ZernioOverview, type ZernioProfileView,
} from "@/lib/zernio";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// WhatsApp oficial pela Zernio, em três passos na mesma tela: (1) a chave da conta Zernio, conferida e guardada no
// cofre do servidor; (2) quando a conta Zernio tem mais de um número de WhatsApp, o Profile ID do perfil que vai
// valer aqui (para não confundir os números); (3) o botão que abre o cadastro incorporado da Meta pela Zernio.
// A volta do cadastro cai em /instances e é tratada pelo WhatsAppInstancesManager (register).
export function ZernioConnectDialog({ open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const secrets = useAppSecretStatus(open);
  const keyStatus = secrets.statusOf("zernio_api_key");

  const [apiKey, setApiKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [overview, setOverview] = useState<ZernioOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [profileInput, setProfileInput] = useState("");
  const [changingProfile, setChangingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [registering, setRegistering] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    const res = await zernioAction<ZernioOverview>("overview");
    if (res.ok === false) { setOverview(null); setOverviewError(res.key_missing ? null : res.message); }
    else { setOverview(res); setProfileInput(res.profile_id ?? ""); }
    setLoadingOverview(false);
  }, []);

  useEffect(() => {
    if (!open) { setApiKey(""); setChangingProfile(false); return; }
    if (keyStatus.configured) void loadOverview();
    else setOverview(null);
  }, [open, keyStatus.configured, loadOverview]);

  const saveKey = async () => {
    const key = apiKey.trim();
    if (!ZERNIO_KEY_RE.test(key)) { toast.error("A chave da Zernio começa com sk_. Copie a chave inteira em Dashboard › API keys."); return; }
    setSavingKey(true);
    try {
      const res = await zernioAction<ZernioOverview>("save_key", { api_key: key });
      if (res.ok === false) { toastErro("reconhecer a chave da Zernio", res.message, res.message); return; }
      setApiKey("");
      setOverview(res);
      setProfileInput(res.profile_id ?? "");
      await secrets.refresh();
      toast.success(res.message ?? "Chave da Zernio reconhecida e salva.");
    } catch (e) {
      toastErro("salvar a chave da Zernio", e);
    } finally {
      setSavingKey(false);
    }
  };

  const removeKey = async () => {
    const res = await zernioAction("remove_key");
    if (res.ok === false) { toastErro("remover a chave da Zernio", res.message, res.message); return; }
    setOverview(null);
    await secrets.refresh();
    toast.success(res.message ?? "Chave da Zernio removida.");
  };

  const saveProfile = async () => {
    const id = profileInput.trim();
    if (!PROFILE_ID_RE.test(id)) { toast.error("O Profile ID tem 24 caracteres (letras a-f e números). Copie em Dashboard › Profiles na Zernio."); return; }
    setSavingProfile(true);
    try {
      const res = await zernioAction("set_profile", { profile_id: id });
      if (res.ok === false) { toastErro("escolher o perfil da Zernio", res.message, res.message); return; }
      toast.success("Perfil da Zernio escolhido.");
      setChangingProfile(false);
      await loadOverview();
    } finally {
      setSavingProfile(false);
    }
  };

  const connect = async () => {
    setConnecting(true);
    try {
      const res = await zernioAction<{ ok: true; auth_url: string; profile_id: string }>("connect_url", { redirect_url: connectRedirectUrl() });
      if (res.ok === false) {
        if (res.needs_profile) { setChangingProfile(true); await loadOverview(); }
        toastErro("abrir o cadastro da Meta", res.message, res.message);
        return;
      }
      // A Zernio abre o cadastro incorporado da Meta e devolve para /instances quando terminar.
      window.location.assign(res.auth_url);
    } finally {
      setConnecting(false);
    }
  };

  const register = async (account: ZernioAccountView) => {
    setRegistering(account.account_id);
    try {
      const res = await zernioAction<{ ok: true; message: string }>("register", { account_id: account.account_id, profile_id: account.profile_id ?? undefined });
      if (res.ok === false) { toastErro("registrar o número", res.message, res.message); return; }
      toast.success(res.message);
      await queryClient.invalidateQueries({ queryKey: ["whatsapp-instances"] });
      await loadOverview();
    } finally {
      setRegistering(null);
    }
  };

  const chosenProfile: ZernioProfileView | undefined = overview?.profiles.find((p) => p.id === overview.profile_id);
  // Com o perfil escolhido, só os números dele; sem escolha (um número ou nenhum na conta), todos.
  const visibleAccounts = (overview?.accounts ?? []).filter((a) => !overview?.profile_id || a.profile_id === overview.profile_id);
  const unregistered = visibleAccounts.filter((a) => !a.instance_id);
  const askProfile = !!overview && (overview.needs_profile || changingProfile);
  const profileHasNumber = !!chosenProfile && chosenProfile.whatsapp_numbers.length > 0;
  const canConnect = !!overview && !askProfile && !loadingOverview;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader className="flex-row items-center gap-3 space-y-0">
          <BrandTile id="zernio" size={40} />
          <div className="space-y-1">
            <DialogTitle>WhatsApp oficial (Zernio)</DialogTitle>
            <DialogDescription>Número oficial da Meta conectado pelo cadastro incorporado, através da Zernio.</DialogDescription>
          </div>
        </DialogHeader>

        <div className="space-y-5 mt-1">
          {/* 1. Chave da Zernio */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full border border-primary text-primary flex items-center justify-center font-mono text-[10px] font-medium">1</span>
              <p className="text-sm font-medium text-foreground">Chave da API da Zernio</p>
            </div>
            <SecretKeyField
              id="zernio-api-key"
              label={<span className="sr-only">Chave da Zernio</span>}
              value={apiKey}
              onChange={setApiKey}
              status={keyStatus}
              onRemove={keyStatus.configured ? removeKey : undefined}
              placeholder="sk_..."
              hint={<>Crie em <a href={ZERNIO_KEYS_URL} target="_blank" rel="noopener" className="underline underline-offset-4 text-foreground">Zernio › Dashboard › API keys</a>. Fica no cofre do servidor; a tela só mostra os 4 últimos caracteres.</>}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={saveKey} disabled={savingKey || !apiKey.trim()} className="gap-2" size="sm">
                {savingKey ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {keyStatus.configured ? "Trocar e reconhecer" : "Salvar e reconhecer"}
              </Button>
              {keyStatus.configured && overview && (
                <span className="pill pill--success"><ShieldCheck className="w-3 h-3" /> conectada · {overview.accounts.length} número{overview.accounts.length === 1 ? "" : "s"} de WhatsApp na conta</span>
              )}
            </div>
          </section>

          {keyStatus.configured && (
            <>
              {loadingOverview && !overview && (
                <div className="flex items-center justify-center p-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
              )}
              {overviewError && (
                <div className="flex items-start gap-2 p-3 rounded-xl border border-destructive/20 bg-destructive/5">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-destructive" />
                  <div className="text-xs text-foreground">
                    <p>{overviewError}</p>
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => void loadOverview()}>Tentar de novo</Button>
                  </div>
                </div>
              )}

              {/* 2. Perfil da Zernio (só quando a conta tem mais de um número, ou para trocar) */}
              {overview && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <span className={`w-5 h-5 rounded-full border flex items-center justify-center font-mono text-[10px] font-medium ${askProfile ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>2</span>
                    <p className="text-sm font-medium text-foreground">Perfil da Zernio</p>
                  </div>
                  {askProfile ? (
                    <div className="space-y-3">
                      {overview.needs_profile && (
                        <div className="flex items-start gap-2 p-3 rounded-xl border border-[var(--via-navy-10)] bg-[var(--via-navy-03)]">
                          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-foreground" />
                          <p className="text-xs text-foreground">
                            A conta Zernio tem <strong>{overview.accounts.length} números de WhatsApp</strong>. Informe o <strong>Profile ID</strong> do perfil que vai valer aqui, para não confundir os números.
                          </p>
                        </div>
                      )}
                      {overview.profiles.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs text-muted-foreground">Perfis da conta (clique para preencher):</p>
                          <div className="flex flex-wrap gap-1.5">
                            {overview.profiles.map((p) => (
                              <button key={p.id} type="button" onClick={() => setProfileInput(p.id)}
                                className={`pill ${profileInput === p.id ? "pill--solid" : "pill--soft"}`} title={p.id}>
                                {p.name}{p.is_default ? " · padrão" : ""}{p.whatsapp_numbers.length ? ` · ${p.whatsapp_numbers.join(", ")}` : " · sem número"}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <Label htmlFor="zernio-profile-id">Profile ID</Label>
                        <div className="flex gap-2">
                          <Input id="zernio-profile-id" value={profileInput} onChange={(e) => setProfileInput(e.target.value)} placeholder="24 caracteres, ex.: 65f1c0a2b3d4e5f60718293a" className="font-mono text-sm" />
                          <Button onClick={saveProfile} disabled={savingProfile || !profileInput.trim()} size="sm" className="shrink-0 gap-2">
                            {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />} Usar este perfil
                          </Button>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Em <a href={ZERNIO_PROFILES_URL} target="_blank" rel="noopener" className="underline underline-offset-4 text-foreground">Zernio › Dashboard › Profiles</a>, abra o perfil e copie o id da URL.
                          {changingProfile && !overview.needs_profile && <> <button type="button" className="underline underline-offset-4" onClick={() => setChangingProfile(false)}>Cancelar</button></>}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--via-navy-08)] bg-[var(--via-navy-03)] text-xs">
                      <div className="text-muted-foreground">
                        {chosenProfile ? (
                          <><span className="font-medium text-foreground">{chosenProfile.name}</span> · <span className="font-mono">{chosenProfile.id}</span>{profileHasNumber && <> · {chosenProfile.whatsapp_numbers.join(", ")}</>}</>
                        ) : overview.profiles.length <= 1 ? (
                          <>Um perfil só na conta: o número entra nele.</>
                        ) : (
                          <>Sem número conectado ainda: o app escolhe um perfil livre (ou cria "Prospecta AI").</>
                        )}
                      </div>
                      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setChangingProfile(true)}>Escolher perfil</Button>
                    </div>
                  )}
                </section>
              )}

              {/* 3. Cadastro incorporado da Meta */}
              {overview && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <span className={`w-5 h-5 rounded-full border flex items-center justify-center font-mono text-[10px] font-medium ${canConnect ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>3</span>
                    <p className="text-sm font-medium text-foreground">Conectar o número</p>
                  </div>

                  {unregistered.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">Já conectado na Zernio, ainda não registrado aqui:</p>
                      {unregistered.map((a) => (
                        <div key={a.account_id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-[var(--via-navy-08)]">
                          <div className="text-xs">
                            <span className="font-mono tabular-nums text-foreground">{a.username ?? a.account_id}</span>
                            {a.display_name && <span className="text-muted-foreground"> · {a.display_name}</span>}
                            {a.profile_name && <span className="text-muted-foreground"> · perfil {a.profile_name}</span>}
                            {a.needs_reconnection && <span className="text-destructive"> · precisa reconectar</span>}
                          </div>
                          <Button variant="outline" size="sm" className="h-7 text-xs shrink-0" onClick={() => register(a)} disabled={registering === a.account_id}>
                            {registering === a.account_id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Registrar aqui"}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-muted-foreground">
                    Abre o cadastro incorporado da Meta (login no Facebook, empresa, número e verificação) numa página da Zernio. Ao terminar, você volta para esta tela e o número aparece na lista. {profileHasNumber && "O perfil escolhido já tem um número: a Zernio aceita um número por perfil, então o cadastro vai reconectar ou recusar um número diferente."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={connect} disabled={!canConnect || connecting} className="gap-2">
                      {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />}
                      Conectar WhatsApp pela Meta
                      <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                    </Button>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>Fechar</Button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
