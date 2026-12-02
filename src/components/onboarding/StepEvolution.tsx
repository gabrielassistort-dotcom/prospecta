import { useState } from "react";
import { Key, Globe, CheckCircle, Loader2, AlertTriangle, Wifi } from "lucide-react";
import { BrandTile } from "@/components/brand/brand-icon";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { explicarErro } from "@/lib/erros";
import SecretKeyField from "@/components/settings/SecretKeyField";
import type { AppSecretStatus } from "@/hooks/useAppSecrets";
import { supabase } from "@/integrations/supabase/client";

interface StepEvolutionProps {
  apiUrl: string;
  /** Chave digitada agora (vazia = mantém a salva no cofre do servidor). */
  apiKey: string;
  keyStatus: AppSecretStatus;
  onApiUrlChange: (value: string) => void;
  onApiKeyChange: (value: string) => void;
  onRemoveKey?: () => Promise<void> | void;
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 24 } },
};

export default function StepEvolution({ apiUrl, apiKey, keyStatus, onApiUrlChange, onApiKeyChange, onRemoveKey }: StepEvolutionProps) {
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleTestConnection = async () => {
    if (!apiUrl?.trim() || (!apiKey?.trim() && !keyStatus.configured)) {
      toast.error("Preencha o endereço do servidor e a chave de acesso antes de testar");
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    try {
      // Teste pelo servidor: chave digitada ou, vazia, a salva no cofre.
      const { data, error } = await supabase.functions.invoke("evolution-test", {
        body: { api_url: apiUrl.trim(), api_key: apiKey?.trim() || undefined },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.message || "Falha na conexão");
      setTestResult({ ok: true, message: data.message });
      toast.success("Evolution API conectada.");
    } catch (err: unknown) {
      setTestResult({ ok: false, message: explicarErro(err, "Confira o endereço e a chave e teste de novo.") });
      toast.error("Não deu para conectar com a Evolution API.", { description: "Confira o endereço e a chave e teste de novo." });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <motion.div className="space-y-8" variants={containerVariants} initial="hidden" animate="visible">
      <motion.div variants={itemVariants} className="text-center mb-8">
        <motion.div
          className="w-16 h-16 mx-auto mb-4 flex items-center justify-center"
          whileHover={{ scale: 1.03 }}
          transition={{ type: "spring", stiffness: 400 }}
        >
          <BrandTile id="evolution" size={64} />
        </motion.div>
        <h3 className="text-xl font-medium tracking-[-0.022em] text-foreground mb-2">Evolution API</h3>
        <p className="text-muted-foreground text-sm max-w-md mx-auto">
          Servidor que conecta um número de WhatsApp ao app. Só precisa dele para validar números, abordar 1 a 1 ou disparar campanhas.
        </p>
        <Link to="/ajuda/whatsapp" target="_blank" rel="noopener" className="mt-2 inline-block text-xs font-medium text-foreground underline-offset-4 hover:underline">
          Como configurar, passo a passo
        </Link>
      </motion.div>

      <div className="space-y-6 max-w-md mx-auto">
        <motion.div variants={itemVariants} className="space-y-2">
          <Label htmlFor="evoUrl" className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-muted-foreground" />
            URL da Evolution API
          </Label>
          <Input
            id="evoUrl"
            value={apiUrl}
            onChange={(e) => { onApiUrlChange(e.target.value); setTestResult(null); }}
            placeholder="https://sua-evolution-api.com"
            className="font-mono text-sm"
          />
        </motion.div>

        <motion.div variants={itemVariants}>
          <SecretKeyField
            id="evoKey"
            label={<><Key className="w-4 h-4 text-muted-foreground" /> Chave de acesso (API key)</>}
            value={apiKey}
            onChange={(v) => { onApiKeyChange(v); setTestResult(null); }}
            status={keyStatus}
            onRemove={onRemoveKey}
            placeholder="Sua chave de API"
          />
        </motion.div>

        {testResult && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex items-center gap-2 p-3 rounded-xl border text-sm ${
              testResult.ok
                ? "bg-[var(--via-navy-04)] border-[var(--via-navy-08)] text-foreground"
                : "bg-destructive/[0.06] border-destructive/20 text-destructive"
            }`}
          >
            {testResult.ok ? <CheckCircle className="w-4 h-4 shrink-0 text-success" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            {testResult.message}
          </motion.div>
        )}

        <motion.div variants={itemVariants}>
          <Button
            variant="outline"
            onClick={handleTestConnection}
            disabled={isTesting || !apiUrl?.trim() || !apiKey?.trim()}
            className="w-full gap-2"
          >
            {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4" />}
            {isTesting ? "Testando..." : "Testar conexão"}
          </Button>
        </motion.div>
      </div>
    </motion.div>
  );
}
