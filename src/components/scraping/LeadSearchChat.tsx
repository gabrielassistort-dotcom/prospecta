import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
  Send, Bot, User, Loader2, Compass, CheckCircle2, MessageSquareText, ArrowLeft,
  MapPin, Rocket, Stethoscope, Award,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { useLeadSearches } from "@/hooks/useLeadSearches";
import { useContacts } from "@/hooks/useContacts";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { SOURCE_LABELS, SEARCH_SOURCES, isUsable } from "@/lib/providers";
import { PLAYBOOKS, playbookCadence, playbookChatMessage, type Playbook, type SearchConfig as PlaybookSearchConfig } from "@/lib/playbooks";
import { scheduleLabel } from "@/lib/searchSchedule";
import SuggestedCadence from "./SuggestedCadence";
import { chatSearchParams } from "./chatSearch";
import { useProviders } from "@/hooks/useProviders";
import { sessionToken } from "@/lib/sessionToken";

interface Props {
  onBack: () => void;
  /** Texto já escrito na caixa (ex.: a primeira busca sugerida no fim do assistente). */
  initialInput?: string;
}

type Msg = { role: "user" | "assistant"; content: string };

interface SearchConfig {
  name: string;
  source: string;
  target_list_id?: string;
  target_list_name?: string;
  config: AiSearchConfig;
}

// O `config` que a IA devolve na tool call: o formato da busca mais volume e senioridades.
type AiSearchConfig = PlaybookSearchConfig & {
  volume?: { volume_unit?: string; per_page?: number };
  persona?: PlaybookSearchConfig["persona"] & { seniorities?: string[] };
};

const CHAT_URL = `https://${import.meta.env.VITE_SUPABASE_PROJECT_ID}.supabase.co/functions/v1/lead-search-ai-chat`;


// ─── Industry inference for frontend safety net ───
const INDUSTRY_INFER_MAP: Record<string, string[]> = {
  advocacia: ["legal", "law practice", "advocacia", "advogado", "jurídico"],
  advogado: ["legal", "law practice", "advocacia", "advogado", "jurídico"],
  restaurante: ["restaurants", "food & beverages", "restaurante", "gastronomia"],
  hotel: ["hospitality", "hotels", "hotel", "hotelaria"],
  dentista: ["health", "dental", "odontologia", "dentista"],
  clínica: ["hospital & health care", "medical practice", "saúde", "clínica"],
  médico: ["hospital & health care", "medical practice", "saúde", "médico"],
  imobiliária: ["real estate", "imobiliária", "imóveis"],
  contabilidade: ["accounting", "contabilidade", "contador"],
  academia: ["health, wellness and fitness", "academia", "fitness"],
  beleza: ["cosmetics", "beauty", "estética", "salão"],
  pet: ["veterinary", "pet", "veterinária", "petshop"],
  farmácia: ["pharmaceuticals", "farmácia"],
};

function inferIndustriesFromQuery(query: string): string[] {
  if (!query) return [];
  const lower = query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const results: string[] = [];
  for (const [key, industries] of Object.entries(INDUSTRY_INFER_MAP)) {
    const normalizedKey = key.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (lower.includes(normalizedKey)) {
      results.push(...industries);
    }
  }
  return [...new Set(results)];
}

const QUICK_TEMPLATES = [
  {
    label: "Restaurantes em SP",
    icon: MapPin,
    description: "Restaurantes no Google Maps",
    message: "Quero encontrar restaurantes em São Paulo pelo Google Maps, 50 lugares, com telefone. Pode criar.",
  },
  {
    label: "Startups SaaS",
    icon: Rocket,
    description: "CTOs e founders no LinkedIn",
    message: "Buscar CTOs e founders de startups SaaS no Brasil pelo LinkedIn, 50 pessoas.",
  },
  {
    label: "Profissionais de saúde",
    icon: Stethoscope,
    description: "Médicos e dentistas",
    message: "Encontrar dentistas e médicos no Rio de Janeiro. Busca na web, 20 resultados.",
  },
  {
    label: "Beach tennis",
    icon: Award,
    description: "Professores no Instagram",
    message: "Buscar professores de beach tennis em Florianópolis no Instagram pela hashtag beachtennisfloripa, 100 perfis.",
  },
];

const GUIDED_MESSAGE =
  "Quero configurar no modo guiado. Me faça as perguntas uma a uma para montar minha busca de leads do zero.";

export default function LeadSearchChat({ onBack, initialInput }: Props) {
  const { createSearch } = useLeadSearches();
  const { lists } = useContacts();
  const providers = useProviders();
  const connectedSources = SEARCH_SOURCES
    .filter((src) => isUsable(providers.byId(src.provider)))
    .map((src) => src.value);

  const [messages, setMessages] = useState<Msg[]>([{
    role: "assistant",
    content: "Olá. Vou te ajudar a configurar uma busca de leads.\n\nEscolha um **template pronto**, use o modo **guiado**, ou simplesmente **descreva** o que precisa encontrar.",
  }]);
  const [input, setInput] = useState(initialInput ?? "");
  const [isLoading, setIsLoading] = useState(false);
  const [pendingConfig, setPendingConfig] = useState<SearchConfig | null>(null);
  const [saved, setSaved] = useState(false);
  const [showQuickStart, setShowQuickStart] = useState(true);
  // Playbook escolhido no chat: a busca criada leva a repetição sugerida e a tela oferece a cadência.
  const [playbook, setPlaybook] = useState<Playbook | null>(null);
  const cadence = playbook ? playbookCadence(playbook) : undefined;
  const repeat = scheduleLabel(playbook?.schedule_minutes);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 200); }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const sendWithText = (text: string) => {
    if (isLoading) return;
    setShowQuickStart(false);
    const userMsg: Msg = { role: "user", content: text };
    const all = [...messages, userMsg];
    setMessages(all);
    setInput("");
    processStream(all);
  };

  const sendMessage = () => {
    if (!input.trim() || isLoading) return;
    sendWithText(input.trim());
  };

  const processStream = async (allMessages: Msg[]) => {
    setIsLoading(true);
    let assistantContent = "";
    let toolCallArgs = "";
    let toolCallActive = false;

    try {
      const resp = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${await sessionToken()}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({
          messages: allMessages.map((m) => ({ role: m.role, content: m.content })),
          lists: lists.map((l) => ({ id: l.id, name: l.name })),
          sources: connectedSources,
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `Erro ${resp.status}`);
      }
      if (!resp.body) throw new Error("No response body");

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let idx: number;
        while ((idx = buffer.indexOf("\n")) !== -1) {
          let line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "" || !line.startsWith("data: ")) continue;
          const json = line.slice(6).trim();
          if (json === "[DONE]") break;

          try {
            const delta = JSON.parse(json).choices?.[0]?.delta;
            if (delta?.tool_calls) {
              for (const tc of delta.tool_calls) {
                if (tc.function?.name) toolCallActive = true;
                if (tc.function?.arguments) toolCallArgs += tc.function.arguments;
              }
            }
            if (delta?.content) {
              assistantContent += delta.content;
              setMessages((prev) => {
                const last = prev[prev.length - 1];
                if (last?.role === "assistant" && prev.length > allMessages.length)
                  return prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: assistantContent } : m));
                return [...prev, { role: "assistant", content: assistantContent }];
              });
            }
          } catch {
            buffer = line + "\n" + buffer;
            break;
          }
        }
      }

      if (toolCallActive && toolCallArgs) {
        try {
          const config = JSON.parse(toolCallArgs) as SearchConfig;
          config.config = config.config || {};
          config.config.volume = config.config.volume || {};
          config.config.volume.volume_unit = config.config.volume.volume_unit || "companies";
          config.config.volume.per_page = config.config.volume.per_page || 25;
          
          // Safety net: infer industries from query if missing
          if ((!config.config.company?.industries || config.config.company.industries.length === 0) && config.config.query) {
            const inferred = inferIndustriesFromQuery(config.config.query);
            if (inferred.length > 0) {
              if (!config.config.company) config.config.company = {};
              config.config.company.industries = inferred;
              console.log("[LeadSearchChat] Auto-inferred industries from query:", inferred);
            }
          }
          
          setPendingConfig(config);

          const volumeUnit = config.config.volume.volume_unit === "contacts" ? "contatos" : "empresas";
          const summary = `**Busca configurada.**\n\n**${config.name}**\n- **Fonte:** ${SOURCE_LABELS[config.source] || config.source}${config.config?.persona?.titles?.length ? `\n- **Cargos:** ${config.config.persona.titles.join(", ")}` : ""}${config.config?.persona?.seniorities?.length ? `\n- **Senioridade:** ${config.config.persona.seniorities.join(", ")}` : ""}${config.config?.company?.industries?.length ? `\n- **Setor:** ${config.config.company.industries.slice(0, 3).join(", ")}` : ""}${config.config?.company?.names?.length ? `\n- **Empresas:** ${config.config.company.names.join(", ")}` : ""}${config.config?.location?.person_locations?.length ? `\n- **Localização:** ${config.config.location.person_locations.join(", ")}` : ""}${config.config?.volume?.per_page ? `\n- **Volume:** ${config.config.volume.per_page} ${volumeUnit}` : ""}\n\nClique em **Executar Busca** para iniciar, ou me peça para ajustar algo.`;

          setMessages((prev) => [
            ...prev.filter((m) => !(m.role === "assistant" && prev.indexOf(m) === prev.length - 1 && !m.content)),
            { role: "assistant", content: summary },
          ]);
        } catch (e) {
          console.error("Failed to parse tool call:", e);
        }
      }
    } catch (e: unknown) {
      console.error(e);
      toastErro("processar a mensagem", e);
      setMessages((prev) => [...prev, { role: "assistant", content: "Desculpe, ocorreu um erro. Tente novamente." }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    if (!pendingConfig) return;
    if (!connectedSources.includes(pendingConfig.source)) {
      toast.error(`${SOURCE_LABELS[pendingConfig.source] || pendingConfig.source} não está conectado. Conecte em Configurações › Integrações ou peça outra fonte.`);
      return;
    }
    setIsLoading(true);
    try {
      await createSearch.mutateAsync(chatSearchParams(pendingConfig, playbook));
      setSaved(true);
      setMessages((prev) => [...prev, {
        role: "assistant",
        content: `Busca iniciada.${repeat ? ` Ela vai repetir ${repeat}, trazendo só os novos.` : ""} Acompanhe o progresso na lista de buscas.`,
      }]);
      setPendingConfig(null);
    } catch (e: unknown) {
      toastErro("salvar a busca", e);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-6rem)] animate-fade-in-up">
      {/* Header */}
      <div className="flex items-center gap-3 pb-5 border-b border-[var(--via-navy-06)]">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0" aria-label="Voltar">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-[10px] bg-primary flex items-center justify-center">
            <Compass className="w-4 h-4 text-primary-foreground" strokeWidth={1.75} />
          </div>
          <div>
            <p className="eyebrow">Busca de público</p>
            <h2 className="text-sm font-medium text-foreground leading-tight">Nova busca com IA</h2>
            <p className="text-xs text-muted-foreground">Descreva em linguagem natural ou use um template</p>
          </div>
        </div>
      </div>

      {/* Chat area */}
      <div className="flex-1 overflow-y-auto -mx-1 px-1" ref={scrollRef}>
        <div className="max-w-2xl mx-auto py-6 space-y-5">
          {messages.map((msg, i) => (
            <div key={i} className={`flex gap-3 ${msg.role === "user" ? "flex-row-reverse" : ""}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                msg.role === "assistant" ? "bg-primary text-primary-foreground" : "bg-[var(--via-navy-06)] text-foreground"
              }`}>
                {msg.role === "assistant" ? <Bot className="w-4 h-4" /> : <User className="w-4 h-4" />}
              </div>
              <div className={`max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                msg.role === "user"
                  ? "bg-primary text-primary-foreground rounded-br-md"
                  : "bg-card border border-[var(--via-navy-08)] shadow-card rounded-bl-md"
              }`}>
                {msg.role === "assistant" ? (
                  <div className="prose prose-sm max-w-none text-foreground dark:prose-invert [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                ) : <p>{msg.content}</p>}
              </div>
            </div>
          ))}

          {showQuickStart && !isLoading && (
            <div className="space-y-3 pl-11">
              <div className="grid grid-cols-2 gap-2">
                {QUICK_TEMPLATES.map((t, i) => (
                  <button key={i} onClick={() => sendWithText(t.message)}
                    className="glass-card lift group flex flex-col items-start gap-1.5 p-3.5 text-left text-sm"
                  >
                    <t.icon className="h-4 w-4 text-[var(--via-ink-3)]" strokeWidth={1.75} aria-hidden />
                    <span className="font-medium text-foreground">{t.label}</span>
                    <span className="text-xs text-muted-foreground leading-snug">{t.description}</span>
                  </button>
                ))}
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium lowercase text-[var(--via-ink-3)]">playbooks</p>
                <div className="flex flex-wrap gap-2">
                  {PLAYBOOKS.map((p) => (
                    <button key={p.id} type="button" onClick={() => { setPlaybook(p); sendWithText(playbookChatMessage(p)); }} title={p.summary}
                      className="px-2.5 py-1 rounded-full border border-[var(--via-navy-12)] text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-[var(--via-navy-04)] transition-colors">
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={() => sendWithText(GUIDED_MESSAGE)}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--via-navy-20)] bg-[var(--via-navy-03)] p-3 text-sm font-medium text-foreground hover:bg-[var(--via-navy-06)] active:scale-[0.99] transition-colors"
              >
                <MessageSquareText className="w-4 h-4" />
                Modo guiado: a IA pergunta passo a passo
              </button>
            </div>
          )}

          {cadence && (
            <div className="pl-11">
              <SuggestedCadence cadence={cadence} />
            </div>
          )}

          {isLoading && !messages[messages.length - 1]?.content && (
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center bg-primary text-primary-foreground">
                <Bot className="w-4 h-4" />
              </div>
              <div className="bg-card border border-[var(--via-navy-08)] rounded-2xl rounded-bl-md px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:300ms]" />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Save bar */}
      {pendingConfig && !saved && (
        <div className="border-t border-[var(--via-navy-06)] bg-[var(--via-navy-04)] px-4 py-3">
          <div className="max-w-2xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-success" />
              <span className="text-sm font-medium">Busca pronta</span>
              <span className="pill pill--soft">{SOURCE_LABELS[pendingConfig.source] || pendingConfig.source}</span>
              {repeat && <span className="pill pill--soft">repete {repeat}</span>}
            </div>
            <Button onClick={handleSave} disabled={isLoading} size="sm">
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
              Executar busca
            </Button>
          </div>
        </div>
      )}

      {/* Input bar */}
      <div className="border-t border-[var(--via-navy-06)] pt-4 mt-auto">
        <form onSubmit={(e) => { e.preventDefault(); sendMessage(); }} className="max-w-2xl mx-auto flex gap-2">
          <Input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Descreva os leads que você quer encontrar..."
            aria-label="Descreva os leads que você quer encontrar..."
            disabled={isLoading} className="flex-1 h-11 rounded-xl bg-card" />
          <Button type="submit" size="icon" disabled={!input.trim() || isLoading} className="h-11 w-11 rounded-xl shrink-0">
            <Send className="w-4 h-4" />
          </Button>
        </form>
      </div>
    </div>
  );
}
