import { useAlterado } from "@/hooks/useAlterado";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Settings, Globe, Bell, Shield, Database, Webhook, Plug, Ban, ListX, Loader2, CheckCircle, XCircle, Zap, Blocks, RotateCcw } from "lucide-react";
import ModulesPanel from "@/components/settings/ModulesPanel";
import FlowCrmCard from "@/components/settings/FlowCrmCard";
import NinaCard from "@/components/settings/NinaCard";
import MetaWhatsAppCard from "@/components/settings/MetaWhatsAppCard";
import { NINA_VISIVEL, WHATSAPP_OFICIAL_VISIVEL, needsWhatsApp } from "@/lib/modules";
import { useModules } from "@/hooks/useModules";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/layout/PageHeader";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SalvarSecao, SettingsLayout, type Secao } from "@/components/patterns/Configuracoes";
import { explicarErro, toastErro } from "@/lib/erros";
import { BrandIcon, BrandTile } from "@/components/brand/brand-icon";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import ElevenLabsSettings from "@/components/settings/ElevenLabsSettings";
import IntegrationsPanel from "@/components/integrations/IntegrationsPanel";
import { useAuth } from "@/hooks/useAuth";
import WorkspacePreferences from "@/components/settings/WorkspacePreferences";
import SuppressionPanel from "@/components/settings/SuppressionPanel";
import ExclusionListPanel from "@/components/settings/ExclusionListPanel";
import TeamRoutingSettings from "@/components/settings/TeamRoutingSettings";
import RotinasCard from "@/components/settings/RotinasCard";
import ResendWebhookCard from "@/components/settings/ResendWebhookCard";
import SecretKeyField from "@/components/settings/SecretKeyField";
import { useAppSecretStatus, saveAppSecret, removeAppSecret, type AppSecretKey } from "@/hooks/useAppSecrets";

// Seção que é um provedor leva o logo oficial no menu lateral (DS Viver de IA), no lugar do ícone genérico.
const EvolutionIcon = ({ className }: { className?: string }) => <BrandIcon id="evolution" size={16} className={className} />;
const ZernioIcon = ({ className }: { className?: string }) => <BrandIcon id="zernio" size={16} className={className} />;
const ElevenLabsIcon = ({ className }: { className?: string }) => <BrandIcon id="elevenlabs" size={16} className={className} />;

export default function SettingsPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const modules = useModules();
  const [apiUrl, setApiUrl] = useState("");
  // Chave digitada agora. A salva mora no cofre (app_secrets) e nunca volta para a tela.
  const [apiKey, setApiKey] = useState("");
  const secrets = useAppSecretStatus(isAdmin);
  const evoKeyStatus = secrets.statusOf("evolution_api_key");
  const elKeyStatus = secrets.statusOf("elevenlabs_api_key");
  const [testStatus, setTestStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [testMessage, setTestMessage] = useState("");
  const [saving, setSaving] = useState(false);

  // Registration lock
  const [registrationEnabled, setRegistrationEnabled] = useState<boolean>(true);
  const [registrationSettingsId, setRegistrationSettingsId] = useState<string | null>(null);

  // ElevenLabs state
  const [elApiKey, setElApiKey] = useState("");
  const [elVoiceId, setElVoiceId] = useState("33B4UnXyTNbgLmdEDh5P");
  const [elModel, setElModel] = useState("eleven_turbo_v2_5");
  const [elStability, setElStability] = useState(0.75);
  const [elSimilarityBoost, setElSimilarityBoost] = useState(0.8);
  const [elSpeed, setElSpeed] = useState(1.0);

  // Um jeito só de salvar (DS Viver de IA): cada seção salva o que é dela, e o botão só habilita quando algo mudou.
  // Referência = o que veio do banco, refeita a cada carga/salvamento.
  const [carga, setCarga] = useState<number | null>(null);
  const evoAlterado = useAlterado({ apiUrl, apiKey }, carga);
  const elAlterado = useAlterado({ elApiKey, elVoiceId, elModel, elStability, elSimilarityBoost, elSpeed }, carga);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("key, value")
        .in("key", [
          "evolution_api_url",
          "elevenlabs_voice_id",
          "elevenlabs_model",
          "elevenlabs_stability",
          "elevenlabs_similarity_boost",
          "elevenlabs_speed",
        ]);
      if (data) {
        for (const row of data) {
          if (row.key === "evolution_api_url" && row.value) setApiUrl(row.value);
          if (row.key === "elevenlabs_voice_id" && row.value) setElVoiceId(row.value);
          if (row.key === "elevenlabs_model" && row.value) setElModel(row.value);
          if (row.key === "elevenlabs_stability" && row.value) setElStability(parseFloat(row.value));
          if (row.key === "elevenlabs_similarity_boost" && row.value) setElSimilarityBoost(parseFloat(row.value));
          if (row.key === "elevenlabs_speed" && row.value) setElSpeed(parseFloat(row.value));
        }
      }

      const { data: settingsData } = await supabase
        .from("system_settings")
        .select("id, registration_enabled")
        .limit(1)
        .single();
      if (settingsData) {
        setRegistrationSettingsId(settingsData.id);
        setRegistrationEnabled(settingsData.registration_enabled);
      }
      setCarga(Date.now());
    })();
  }, []);

  const handleSave = async (secao: "api" | "elevenlabs") => {
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const updates = secao === "api"
        ? [{ key: "evolution_api_url", value: apiUrl }]
        : [
          { key: "elevenlabs_voice_id", value: elVoiceId },
          { key: "elevenlabs_model", value: elModel },
          { key: "elevenlabs_stability", value: String(elStability) },
          { key: "elevenlabs_similarity_boost", value: String(elSimilarityBoost) },
          { key: "elevenlabs_speed", value: String(elSpeed) },
        ];
      const results = await Promise.all(
        updates.map((u) => supabase.from("app_settings").upsert({ key: u.key, value: u.value, updated_at: now }, { onConflict: "key" }))
      );
      const falhou = results.find((r) => r.error);
      if (falhou?.error) throw falhou.error;
      // Chaves vão para o cofre só quando o admin digitou uma nova; campo vazio mantém a atual.
      const typedSecrets: Array<[AppSecretKey, string]> = secao === "api"
        ? [["evolution_api_key", apiKey.trim()]]
        : [["elevenlabs_api_key", elApiKey.trim()]];
      const toSave = typedSecrets.filter(([, value]) => value);
      await Promise.all(toSave.map(([key, value]) => saveAppSecret(key, value)));
      if (toSave.length) {
        if (secao === "api") setApiKey(""); else setElApiKey("");
        await secrets.refresh();
      }
      toast.success(secao === "api" ? "Evolution API salva." : "ElevenLabs salvo.");
      setCarga(Date.now());
    } catch (err: unknown) {
      toastErro("salvar as configurações", err);
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSecret = async (key: AppSecretKey) => {
    try {
      await removeAppSecret(key);
      await secrets.refresh();
      toast.success("Chave removida.");
    } catch (err: unknown) {
      toastErro("remover a chave", err);
    }
  };

  const handleTestConnection = async () => {
    if (!apiUrl) {
      toast.error("Preencha a URL antes de testar");
      return;
    }
    setTestStatus("loading");
    setTestMessage("");
    try {
      // O teste roda no servidor: usa a chave digitada ou, vazia, a salva no cofre (que não vem ao navegador).
      const { data, error } = await supabase.functions.invoke("evolution-test", {
        body: { api_url: apiUrl.trim(), api_key: apiKey.trim() || undefined },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.message || "Falha na conexão");
      setTestStatus("success");
      setTestMessage(data.message);
      toast.success("Conexão com a Evolution API funcionando.");
    } catch (err: unknown) {
      setTestStatus("error");
      setTestMessage(explicarErro(err, "Confira a URL e a chave e teste de novo."));
      toast.error("Não deu para conectar com a Evolution API.", { description: "Confira a URL e a chave e teste de novo." });
    }
  };

  // Configurações em menu lateral (DS Viver de IA: mais de 5 seções); a linha de apoio vira o que falta, em navy.
  type SecaoId = "integrations" | "api" | "nina" | "elevenlabs" | "general" | "modules" | "suppression" | "exclusion";
  const [aba, setAba] = useState<SecaoId>("integrations");
  const secoes: Secao<SecaoId>[] = [
    { id: "integrations", label: "Integrações", hint: "Fontes de público, telefone e e-mail.", icon: Plug },
    ...(isAdmin ? ([
      {
        id: "api", label: "Evolution API", hint: "O servidor que liga o WhatsApp ao app.", icon: EvolutionIcon,
        pendencia: secrets.isSuccess && (!apiUrl.trim() || !evoKeyStatus.configured) ? "Falta a URL ou a chave" : undefined,
      },
      // Nina Zernio fora da tela (NINA_VISIVEL): a seção some do menu das Configurações.
      ...(NINA_VISIVEL ? ([{
        id: "nina", label: "Nina Zernio", hint: "Primeiro contato e conversa pelo WhatsApp oficial.", icon: ZernioIcon,
        pendencia: modules.state.entrega_nina && secrets.isSuccess && !secrets.statusOf("nina_token").configured ? "Falta a URL ou a chave" : undefined,
      }] satisfies Secao<SecaoId>[]) : []),
      { id: "elevenlabs", label: "ElevenLabs", hint: "Voz para mensagens de áudio. Opcional.", icon: ElevenLabsIcon },
    ] satisfies Secao<SecaoId>[]) : []),
    { id: "general", label: "Geral", hint: "Preferências, equipe e acesso.", icon: Settings },
    { id: "modules", label: "Recursos", hint: "O que aparece no menu e no assistente.", icon: Blocks },
    { id: "suppression", label: "Supressão", hint: "Quem nunca recebe mensagem.", icon: Ban },
    { id: "exclusion", label: "Exclusão", hint: "Empresas que as buscas não trazem.", icon: ListX },
  ];
  const secaoAtiva: SecaoId = secoes.some((x) => x.id === aba) ? aba : "integrations";

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        className="mb-0"
        eyebrow="Workspace"
        title="Configurações"
        description={NINA_VISIVEL ? "Fontes de prospecção, telefone, agente de WhatsApp (Evolution API e Nina Zernio) e preferências." : "Fontes de prospecção, telefone, WhatsApp (Evolution API) e preferências."}
      />

      <SettingsLayout<SecaoId> secoes={secoes} ativa={secaoAtiva} onTrocar={setAba}>

        {secaoAtiva === "modules" && (<>
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Blocks className="w-4 h-4" /> Recursos do app</CardTitle>
              <CardDescription>Ligue só o que vai usar. Desligado some do menu e do assistente; nada é apagado. Só administradores mudam.</CardDescription>
            </CardHeader>
            <CardContent>
              <ModulesPanel canEdit={isAdmin} />
            </CardContent>
          </Card>
        </>)}

        {secaoAtiva === "integrations" && (<>
          <IntegrationsPanel roles={modules.state.enriquecimento ? ["discovery", "company", "phone"] : ["discovery"]} />
          {modules.state.email && <IntegrationsPanel role="email" showWaterfall={false} />}
          {isAdmin && modules.state.email && <ResendWebhookCard />}
          {WHATSAPP_OFICIAL_VISIVEL && isAdmin && needsWhatsApp(modules.state) && <MetaWhatsAppCard canEdit={isAdmin} />}
          {isAdmin && <FlowCrmCard canEdit={isAdmin} moduleOn={modules.state.entrega_flowcrm} onEnableModule={() => modules.set({ entrega_flowcrm: true })} />}
        </>)}

        {NINA_VISIVEL && isAdmin && secaoAtiva === "nina" && (
          <NinaCard canEdit={isAdmin} moduleOn={modules.state.entrega_nina} onEnableModule={() => modules.set({ entrega_nina: true })} />
        )}

        {isAdmin && (
          <>

            {secaoAtiva === "api" && (<>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2.5"><BrandTile id="evolution" size={28} /> Evolution API</CardTitle>
                  <CardDescription>Configure a conexão com a Evolution API para envio de mensagens</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground">URL da API</label>
                    <Input placeholder="https://api.evolution.com.br" aria-label="https://api.evolution.com.br" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
                  </div>
                  <SecretKeyField
                    id="evolution-api-key"
                    label="API Key"
                    value={apiKey}
                    onChange={setApiKey}
                    status={evoKeyStatus}
                    onRemove={() => handleRemoveSecret("evolution_api_key")}
                    placeholder="Sua API Key"
                    hint="Fica no cofre do servidor; a tela só mostra os 4 últimos caracteres."
                  />

                  {testStatus !== "idle" && (
                    <div className={`flex items-center gap-2 p-3 rounded-xl border ${
                      testStatus === "loading" ? "bg-[var(--via-navy-03)] border-[var(--via-navy-06)]" :
                      testStatus === "success" ? "bg-[var(--via-navy-04)] border-[var(--via-navy-08)]" :
                      "bg-destructive/[0.06] border-destructive/20"
                    }`}>
                      {testStatus === "loading" && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
                      {testStatus === "success" && <CheckCircle className="w-4 h-4 text-success" />}
                      {testStatus === "error" && <XCircle className="w-4 h-4 text-destructive" />}
                      <span className={`text-sm ${
                        testStatus === "success" ? "text-foreground" : testStatus === "error" ? "text-destructive" : "text-muted-foreground"
                      }`}>{testStatus === "loading" ? "Testando conexão..." : testMessage}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Button variant="outline" className="gap-2" onClick={handleTestConnection} disabled={testStatus === "loading"}>
                      {testStatus === "loading" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                      Testar conexão
                    </Button>
                    <SalvarSecao alterado={evoAlterado} salvando={saving} onSalvar={() => handleSave("api")} />
                  </div>
                </CardContent>
              </Card>
            </>)}

            {secaoAtiva === "elevenlabs" && (<>
              <ElevenLabsSettings
                apiKey={elApiKey}
                keyStatus={elKeyStatus}
                onRemoveKey={() => handleRemoveSecret("elevenlabs_api_key")}
                voiceId={elVoiceId}
                model={elModel}
                stability={elStability}
                similarityBoost={elSimilarityBoost}
                speed={elSpeed}
                onApiKeyChange={setElApiKey}
                onVoiceIdChange={setElVoiceId}
                onModelChange={setElModel}
                onStabilityChange={setElStability}
                onSimilarityBoostChange={setElSimilarityBoost}
                onSpeedChange={setElSpeed}
              />
              <SalvarSecao alterado={elAlterado} salvando={saving} onSalvar={() => handleSave("elevenlabs")} />
            </>)}
          </>
        )}

        {secaoAtiva === "suppression" && (<>
          <SuppressionPanel />
        </>)}

        {secaoAtiva === "exclusion" && (<>
          <ExclusionListPanel />
        </>)}

        {secaoAtiva === "general" && (<>
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Globe className="w-4 h-4" /> Preferências do workspace</CardTitle>
              <CardDescription>Valem para toda busca nova. Só administradores mudam.</CardDescription>
            </CardHeader>
            <CardContent>
              <WorkspacePreferences />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Bell className="w-4 h-4" /> Equipe e envio</CardTitle>
              <CardDescription>Quem fica com o lead novo, quando o dono é avisado e a trava do e-mail frio. Só administradores mudam.</CardDescription>
            </CardHeader>
            <CardContent>
              <TeamRoutingSettings canEdit={isAdmin} />
            </CardContent>
          </Card>
          {isAdmin && <RotinasCard />}
          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2"><RotateCcw className="w-4 h-4" /> Configuração inicial</CardTitle>
                <CardDescription>Reabre o assistente com o que já está salvo: público, recursos, Evolution, fontes, telefone e e-mail.</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  className="gap-2"
                  onClick={async () => {
                    const { error } = await supabase
                      .from("app_settings")
                      .upsert({ key: "setup_wizard_completed", value: "false", updated_at: new Date().toISOString() }, { onConflict: "key" });
                    if (error) { toastErro("reabrir o assistente", error); return; }
                    try { sessionStorage.removeItem("prospecta-wizard-seen"); } catch { /* sem storage */ }
                    navigate("/");
                  }}
                >
                  <RotateCcw className="w-4 h-4" /> Refazer configuração inicial
                </Button>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Shield className="w-4 h-4" /> Acesso</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isAdmin && (
                <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[var(--via-navy-04)]">
                  <div>
                    <p className="text-sm font-medium text-foreground">Permitir novos registros</p>
                    <p className="text-xs text-muted-foreground">Desligado, só entra quem você convidar em Usuários › Convidar. O primeiro cadastro do projeto sempre vira administrador.</p>
                  </div>
                  <Switch
                    aria-label="Permitir novos registros"
                    checked={registrationEnabled}
                    onCheckedChange={async (checked) => {
                      try {
                        let error;
                        if (registrationSettingsId) {
                          const result = await supabase
                            .from("system_settings")
                            .update({ registration_enabled: checked, updated_at: new Date().toISOString() })
                            .eq("id", registrationSettingsId);
                          error = result.error;
                        } else {
                          const result = await supabase
                            .from("system_settings")
                            .insert({ registration_enabled: checked })
                            .select("id")
                            .single();
                          error = result.error;
                          if (!error && result.data) {
                            setRegistrationSettingsId(result.data.id);
                          }
                        }
                        if (error) throw error;
                        setRegistrationEnabled(checked);
                        toast.success(checked ? "Registros habilitados" : "Registros desabilitados");
                      } catch (err) {
                        toastErro("mudar os registros", err);
                      }
                    }}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </>)}
      </SettingsLayout>
    </div>
  );
}