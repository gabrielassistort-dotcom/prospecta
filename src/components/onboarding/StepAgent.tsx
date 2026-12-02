import { useState, type ReactNode } from "react";
import { BrandTile } from "@/components/brand/brand-icon";
import { cn } from "@/lib/utils";

export type AgentChoice = "evolution" | "nina";

interface Props {
  /** Qual opção abre selecionada. */
  initial: AgentChoice;
  /** Formulário da Evolution API (só existe quando algum recurso de WhatsApp do Prospecta está ligado). */
  evolution: ReactNode | null;
  /** Cartão da Nina Zernio (null quando a Nina está fora da tela). */
  nina: ReactNode | null;
}

const OPTIONS: Array<{ id: AgentChoice; title: string; desc: string }> = [
  { id: "evolution", title: "Evolution API", desc: "O Prospecta envia pelo seu número, por QR code. Conexão não oficial." },
  { id: "nina", title: "Nina Zernio", desc: "A Nina faz o primeiro contato e conversa pelo WhatsApp oficial (Zernio)." },
];

// Etapa "Configuração do agente": por onde o lead recebe o primeiro contato no WhatsApp.
// Dá para configurar as duas opções; cada uma salva no seu lugar (Evolution no Próximo, Nina no Salvar do cartão).
export default function StepAgent({ initial, evolution, nina }: Props) {
  const [choice, setChoice] = useState<AgentChoice>(!nina ? "evolution" : evolution ? initial : "nina");
  const options = OPTIONS.filter((o) => (o.id === "nina" ? nina : evolution));

  return (
    <div className="space-y-6">
      <div className="text-center">
        <h3 className="mb-2 text-xl font-medium tracking-[-0.022em] text-foreground">Configuração do agente</h3>
        <p className="mx-auto max-w-md text-sm text-muted-foreground">
          {options.length > 1
            ? "Escolha quem fala com o lead no WhatsApp. Você pode configurar as duas opções e usar cada uma onde fizer sentido."
            : "Conecte o servidor que liga o WhatsApp ao app."}
        </p>
      </div>

      <div role="radiogroup" aria-label="Agente de WhatsApp" className={cn("mx-auto grid max-w-2xl gap-3", options.length > 1 && "sm:grid-cols-2")}>
        {options.map((o) => (
          <button
            key={o.id} type="button" role="radio" aria-checked={choice === o.id} onClick={() => setChoice(o.id)}
            className={cn(
              "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              choice === o.id ? "border-foreground bg-[var(--via-navy-04)]" : "border-[var(--via-navy-08)] hover:bg-[var(--via-navy-04)]",
            )}
          >
            {o.id === "evolution"
              ? <BrandTile id="evolution" size={32} />
              : <BrandTile id="zernio" size={32} />}
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">{o.title}</span>
              <span className="block text-[13px] text-muted-foreground">{o.desc}</span>
            </span>
          </button>
        ))}
      </div>

      {choice === "evolution" && evolution}
      {choice === "nina" && nina && <div className="mx-auto max-w-2xl">{nina}</div>}
    </div>
  );
}
