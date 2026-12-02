import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { X, ArrowLeft, ChevronRight, Loader2, SkipForward, Target, Blocks, Server, Smartphone, Search, Phone, Mail, Users, Rocket, type LucideIcon } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";
import { Button } from "@/components/ui/button";
import { ViaLogo } from "@/components/brand/via-logo";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { ativarRotinas, motivoRotinas } from "@/lib/rotinas";
import { useAuth } from "@/hooks/useAuth";
import { BrandIcon } from "@/components/brand/brand-icon";
import StepEvolution from "./StepEvolution";
import StepAgent from "./StepAgent";
import NinaCard from "@/components/settings/NinaCard";
import StepProviders from "./StepProviders";
import StepInstance from "./StepInstance";
import StepModules from "./StepModules";
import StepTeam from "./StepTeam";
import StepFinish from "./StepFinish";
import StepAudience from "./StepAudience";
import StepSender from "./StepSender";
import { salvarPublico } from "@/components/settings/WorkspacePreferences";
import { useWorkspacePrefs } from "@/hooks/useWorkspacePrefs";
import { useAppSecretStatus, saveAppSecret, removeAppSecret } from "@/hooks/useAppSecrets";
import { useModules } from "@/hooks/useModules";
import { NINA_VISIVEL, needsWhatsApp, type ModuleState } from "@/lib/modules";

interface SetupWizardProps {
  isOpen: boolean;
  onClose: () => void;
}

type StepId = "workspace" | "recursos" | "evolution" | "instance" | "sources" | "phone" | "email" | "equipe" | "finish";
interface Step { id: StepId; title: string; optional?: boolean }

// As etapas seguem os recursos ligados em "O que você quer usar": sem WhatsApp, nada de Evolution;
// sem e-mail, nada de Resend. Buscar, organizar e exportar são o núcleo e sempre aparecem.
// Ordem = caminho até o primeiro momento de valor (DS Viver de IA · 04-telas §2): a primeira lista de leads
// (fontes e telefone) vem antes do canal de envio (Evolution, número, e-mail).
export function buildSteps(modules: ModuleState): Step[] {
  const steps: Step[] = [
    { id: "workspace", title: "Seu público" },
    { id: "recursos", title: "O que você quer usar" },
  ];
  steps.push({ id: "sources", title: "Fontes de prospecção", optional: true });
  if (modules.enriquecimento) steps.push({ id: "phone", title: "Telefone", optional: true });
  // Configuração do agente: Evolution API (WhatsApp do Prospecta) e Nina Zernio (WhatsApp oficial) na mesma etapa.
  // O número por QR code só existe para a Evolution.
  if (needsWhatsApp(modules) || modules.entrega_nina) steps.push({ id: "evolution", title: "Configuração do agente", optional: true });
  if (needsWhatsApp(modules)) steps.push({ id: "instance", title: "Número de WhatsApp", optional: true });
  if (modules.email) steps.push({ id: "email", title: "E-mail", optional: true });
  steps.push({ id: "equipe", title: "Equipe", optional: true });
  steps.push({ id: "finish", title: "Concluído" });
  return steps;
}

const stepVariants = {
  enter: (d: number) => ({ x: d > 0 ? 80 : -80, opacity: 0, scale: 0.95, filter: "blur(8px)" }),
  center: { x: 0, opacity: 1, scale: 1, filter: "blur(0px)" },
  exit: (d: number) => ({ x: d < 0 ? 80 : -80, opacity: 0, scale: 0.95, filter: "blur(8px)" }),
};

const AnimatedCheckmark = () => (
  <motion.svg viewBox="0 0 24 24" className="w-4 h-4" initial="hidden" animate="visible">
    <motion.path
      d="M5 13l4 4L19 7"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      variants={{
        hidden: { pathLength: 0, opacity: 0 },
        visible: { pathLength: 1, opacity: 1, transition: { pathLength: { duration: 0.4 }, opacity: { duration: 0.1 } } },
      }}
    />
  </motion.svg>
);

// Trilho navy (DS Viver de IA · onboarding): ícone e linha de apoio de cada etapa.
// Etapa que é um provedor leva o logo oficial (brand), não o ícone genérico.
const STEP_META: Record<StepId, { icon: LucideIcon; brand?: string; subtitle: string }> = {
  workspace: { icon: Target, subtitle: "Empresas, pessoas ou os dois" },
  recursos: { icon: Blocks, subtitle: "Ligue só o que vai usar" },
  evolution: { icon: Server, brand: "evolution", subtitle: "O servidor do WhatsApp" },
  instance: { icon: Smartphone, brand: "whatsapp", subtitle: "Leia o QR Code" },
  sources: { icon: Search, subtitle: "Onde achar as pessoas" },
  phone: { icon: Phone, subtitle: "Celular de quem veio sem" },
  email: { icon: Mail, brand: "resend", subtitle: "Conta e remetente" },
  equipe: { icon: Users, subtitle: "Quem vai vender" },
  finish: { icon: Rocket, subtitle: "Sua primeira lista" },
};

export default function SetupWizard({ isOpen, onClose }: SetupWizardProps) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const modules = useModules();
  const steps = useMemo(() => buildSteps(modules.state), [modules.state]);
  const [activeStep, setActiveStep] = useState(0);
  const [direction, setDirection] = useState(0);
  const [isSaving, setIsSaving] = useState(false);

  // Evolution: a URL fica em app_settings; a chave vai para o cofre do servidor (app_secrets)
  // e nunca volta para a tela. evoKey é só o que o admin digitou agora.
  const [evoUrl, setEvoUrl] = useState("");
  const [evoKey, setEvoKey] = useState("");
  const secrets = useAppSecretStatus(isOpen);
  const evoKeyStatus = secrets.statusOf("evolution_api_key");

  // Público (passo 1) e remetente (passo E-mail) vêm das preferências do workspace.
  const prefs = useWorkspacePrefs();
  const [remetenteNome, setRemetenteNome] = useState("");
  const [remetenteEmail, setRemetenteEmail] = useState("");
  useEffect(() => {
    if (!isOpen || !prefs.data) return;
    setRemetenteNome(prefs.data.resend_from_name);
    setRemetenteEmail(prefs.data.resend_from_email);
  }, [isOpen, prefs.data]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveStep(0);
    setEvoKey("");
    (async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("key, value")
        .eq("key", "evolution_api_url")
        .maybeSingle();
      if (data) setEvoUrl(data.value);
    })();
  }, [isOpen]);

  // Desligar um recurso no meio do caminho encurta a lista: o índice não pode passar do fim.
  const stepIndex = Math.min(activeStep, steps.length - 1);
  const currentStep = steps[stepIndex];

  const { refresh: refreshSecrets } = secrets;
  // Salva o que o passo atual pediu. Devolve false quando algo impede de avançar (e já avisou o porquê).
  const saveSettings = useCallback(async (): Promise<boolean> => {
    const passo = currentStep?.id;
    const email = remetenteEmail.trim();
    if (passo === "email" && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("O e-mail do remetente parece incompleto.", { description: "Confira o endereço ou deixe em branco para preencher depois." });
      return false;
    }
    setIsSaving(true);
    try {
      // Sem clique no passo 1, vale o público já marcado (o padrão é Empresas).
      if (passo === "workspace") await salvarPublico(prefs.data?.default_audience ?? "b2b");
      if (passo === "email" && prefs.data && (remetenteNome.trim() !== prefs.data.resend_from_name || email !== prefs.data.resend_from_email)) {
        const now = new Date().toISOString();
        const { error } = await supabase.from("app_settings").upsert(
          [{ key: "resend_from_name", value: remetenteNome.trim(), updated_at: now }, { key: "resend_from_email", value: email, updated_at: now }],
          { onConflict: "key" },
        );
        if (error) throw error;
        prefs.refetch();
      }
      if (evoUrl.trim()) {
        const now = new Date().toISOString();
        const { error } = await supabase
          .from("app_settings")
          .upsert({ key: "evolution_api_url", value: evoUrl.trim(), updated_at: now }, { onConflict: "key" });
        if (error) throw error;
      }
      // Campo vazio mantém a chave salva; só grava quando o admin digitou uma nova.
      if (evoKey.trim()) {
        await saveAppSecret("evolution_api_key", evoKey.trim());
        setEvoKey("");
        await refreshSecrets();
      }
      return true;
    } catch (err) {
      toastErro("salvar este passo", err);
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [currentStep?.id, remetenteNome, remetenteEmail, prefs, evoUrl, evoKey, refreshSecrets]);

  const handleRemoveEvoKey = useCallback(async () => {
    try {
      await removeAppSecret("evolution_api_key");
      await refreshSecrets();
      toast.success("Chave removida.");
    } catch (err: unknown) {
      toastErro("remover a chave", err);
    }
  }, [refreshSecrets]);

  // StepInstance só confere se há chave; vale a digitada ou a já salva no cofre.
  // Quem cria a instância é o create-evolution-instance, que lê a chave do cofre.
  const evoKeyForInstance = evoKey.trim() || (evoKeyStatus.configured ? "cofre" : "");

  const goTo = (index: number) => {
    setDirection(index > stepIndex ? 1 : -1);
    setActiveStep(Math.max(0, Math.min(index, steps.length - 1)));
  };

  const handleNext = async () => {
    if (!(await saveSettings())) return;
    if (stepIndex < steps.length - 1) goTo(stepIndex + 1);
  };

  const handlePrev = () => {
    if (stepIndex > 0) goTo(stepIndex - 1);
  };

  const handleSkip = async () => {
    if (!(await saveSettings())) return;
    if (stepIndex < steps.length - 1) goTo(stepIndex + 1);
  };

  const markCompleted = async () => {
    const { error } = await supabase
      .from("app_settings")
      .upsert({ key: "setup_wizard_completed", value: "true", updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw error;
  };

  // "Gerar minha primeira lista": conclui e abre a busca com IA já com um exemplo escrito.
  const handleComplete = async () => {
    if (!(await saveSettings())) return;
    try {
      await markCompleted();
    } catch (err) {
      toastErro("concluir a configuração", err);
      return;
    }
    // Remix nasce sem rotinas agendadas: o admin liga aqui, no fim (R3). Se não der, avisa e segue.
    if (isAdmin) {
      try {
        const r = await ativarRotinas();
        if (!r.ok) toast.warning("As rotinas automáticas não ligaram.", { description: motivoRotinas(r) });
      } catch (err) {
        toastErro("ligar as rotinas automáticas", err, "Tente de novo em Configurações › Geral.");
      }
    }
    confetti({ particleCount: 200, spread: 100, origin: { y: 0.7 }, zIndex: 9999 });
    toast.success("Configuração concluída. Gere sua primeira lista.");
    onClose();
    navigate("/scraping?exemplo=1");
  };

  // Progresso dotado (Revenue-Centric): a conta criada já vale 20%, e os passos completam o resto até 100%.
  const pct = Math.round(20 + (80 * stepIndex) / Math.max(steps.length - 1, 1));
  const showSkip = currentStep?.optional;

  const renderStep = () => {
    switch (currentStep?.id) {
      case "workspace":
        return <StepAudience />;
      case "recursos":
        return <StepModules />;
      case "evolution":
        return (
          <StepAgent
            initial={modules.state.entrega_nina && !needsWhatsApp(modules.state) ? "nina" : "evolution"}
            evolution={needsWhatsApp(modules.state)
              ? <StepEvolution apiUrl={evoUrl} apiKey={evoKey} keyStatus={evoKeyStatus} onApiUrlChange={setEvoUrl} onApiKeyChange={setEvoKey} onRemoveKey={handleRemoveEvoKey} />
              : null}
            nina={NINA_VISIVEL ? <NinaCard compact canEdit={isAdmin} moduleOn={modules.state.entrega_nina} onEnableModule={() => modules.set({ entrega_nina: true })} /> : null}
          />
        );
      case "instance":
        return <StepInstance evoUrl={evoUrl} evoKey={evoKeyForInstance} />;
      case "sources":
        return <StepProviders role="discovery" />;
      case "phone":
        return <StepProviders role="phone" />;
      case "email":
        return (
          <div className="space-y-6">
            <StepProviders role="email" />
            <StepSender nome={remetenteNome} email={remetenteEmail} onNome={setRemetenteNome} onEmail={setRemetenteEmail} />
          </div>
        );
      case "equipe":
        return <StepTeam />;
      case "finish":
        return <StepFinish steps={steps} onComplete={handleComplete} />;
      default:
        return null;
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-[rgba(2,22,42,0.6)]"
          onClick={onClose}
        />

        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-wizard-title"
          initial={{ opacity: 0, scale: 0.96, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 20 }}
          transition={{ type: "spring", stiffness: 260, damping: 25 }}
          className="relative mx-2 grid h-[min(780px,calc(100dvh-1rem))] w-[calc(100%-1rem)] max-w-[1080px] grid-rows-[auto_1fr] overflow-hidden rounded-[var(--via-radius-xl)] bg-card shadow-elevated md:grid-cols-[272px_1fr] md:grid-rows-1"
        >
          {/* Painel narrativo navy: promessa, etapas e progresso */}
          <aside
            className="relative flex min-h-0 flex-col gap-4 overflow-hidden p-4 text-white md:gap-5 md:p-6"
            style={{ background: "linear-gradient(165deg, var(--via-navy-deep) 0%, var(--via-navy) 55%, var(--via-blue) 130%)" }}
          >
            <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-white/5 blur-2xl" />
            <div className="relative">
              <span className="ds-brand inline-flex">
                <ViaLogo variant="white" size={24} />
              </span>
              <h2 id="setup-wizard-title" className="mt-4 text-lg font-medium tracking-[-0.01em] text-white">Configuração inicial</h2>
              <p className="mt-1 hidden text-sm text-white/70 md:block">
                Em poucos minutos você gera sua primeira lista de leads. Dá para sair e voltar quando quiser.
              </p>
            </div>

            {/* Celular: as etapas viram uma linha de traços */}
            <ol className="relative flex gap-1.5 md:hidden">
              {steps.map((step, index) => (
                <li key={step.id} className="flex-1">
                  <button
                    type="button"
                    onClick={() => goTo(index)}
                    aria-label={`Passo ${index + 1}: ${step.title}`}
                    aria-current={index === stepIndex ? "step" : undefined}
                    className={cn(
                      "h-1.5 w-full rounded-full transition-colors duration-300",
                      index < stepIndex ? "bg-white/75" : index === stepIndex ? "bg-white" : "bg-white/25",
                    )}
                  />
                </li>
              ))}
            </ol>

            <ol className="relative -mx-1 hidden min-h-0 flex-1 flex-col overflow-y-auto px-1 md:flex">
              {steps.map((step, index) => {
                const done = index < stepIndex;
                const current = index === stepIndex;
                const { icon: Icon, brand } = STEP_META[step.id];
                return (
                  <li key={step.id} className="relative pb-2 last:pb-0">
                    {index < steps.length - 1 && (
                      <span className="absolute left-[22px] top-[42px] h-[calc(100%-34px)] w-0.5 overflow-hidden rounded-full bg-white/15">
                        <span className="block w-full bg-white/75 transition-[height] duration-700 ease-out" style={{ height: done ? "100%" : "0%" }} />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => goTo(index)}
                      aria-current={current ? "step" : undefined}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-[var(--via-radius-md)] p-1 text-left transition-colors",
                        current ? "bg-white/10" : "hover:bg-white/5",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-300",
                          done
                            ? "bg-white/75 text-white"
                            : current
                              ? "ob-ring bg-white text-[var(--via-navy)]"
                              : "bg-white/10 text-white/70 ring-1 ring-white/20",
                        )}
                      >
                        {done ? <AnimatedCheckmark /> : brand ? (
                          // Logo sobre fundo branco: no trilho navy a marca escura (Resend) sumiria.
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white"><BrandIcon id={brand} size={16} /></span>
                        ) : <Icon className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-white/50">
                          Passo {index + 1}
                          {step.optional && " · opcional"}
                        </span>
                        <span className={cn("block truncate text-sm font-medium", current ? "text-white" : "text-white/80")}>{step.title}</span>
                        {current && <span className="block truncate text-xs text-white/55">{STEP_META[step.id].subtitle}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="relative hidden space-y-3 md:block">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs text-white/70">
                  <span>Sua conta</span>
                  <span className="font-medium text-white">{pct}% pronta</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/15">
                  <div className="ob-shine h-full rounded-full bg-white/75 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-xs text-white/60 underline-offset-2 transition-colors hover:text-white hover:underline"
              >
                Sair e terminar depois
              </button>
            </div>
          </aside>

          <section className="relative flex min-h-0 flex-col bg-card">
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="absolute right-4 top-4 z-10 rounded-full p-2 text-muted-foreground transition-colors hover:bg-[var(--via-navy-04)] hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>

            <p className="px-5 pt-6 pr-14 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-[var(--via-navy)] md:px-8 md:pt-8">
              Passo {stepIndex + 1} de {steps.length}
              {showSkip && " · opcional"}
            </p>

            {/* Conteúdo da etapa */}
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-6 pt-3 md:px-8">
              <AnimatePresence mode="wait" custom={direction}>
                <motion.div
                  key={currentStep?.id}
                  custom={direction}
                  variants={stepVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ x: { type: "spring", stiffness: 200, damping: 25 }, opacity: { duration: 0.3 }, scale: { duration: 0.3 }, filter: { duration: 0.3 } }}
                >
                  {renderStep()}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Rodapé: voltar em texto à esquerda, uma ação navy à direita */}
            {stepIndex < steps.length - 1 && (
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--via-border-soft)] bg-card px-5 py-4 md:px-8">
                <Button variant="ghost" onClick={handlePrev} disabled={stepIndex === 0} className="gap-2">
                  <ArrowLeft className="h-4 w-4" /> Voltar
                </Button>

                <div className="flex items-center gap-2">
                  <AnimatePresence>
                    {isSaving && (
                      <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2 text-[13px] text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Salvando...
                      </motion.span>
                    )}
                  </AnimatePresence>
                  {showSkip && (
                    <Button variant="ghost" onClick={handleSkip} disabled={isSaving} className="gap-2 text-muted-foreground">
                      Pular <SkipForward className="h-4 w-4" />
                    </Button>
                  )}
                  {/* Uma ação navy por passo: o Próximo salva o que foi escolhido e avança. No passo do número
                      a ação é "Criar e conectar", e o Próximo recua. */}
                  <Button variant={currentStep?.id === "instance" ? "outline" : "default"} onClick={handleNext} disabled={isSaving} className="gap-2">
                    Próximo <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </footer>
            )}
          </section>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
