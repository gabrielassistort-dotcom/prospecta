import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Props = {
  label: string;
  value: ReactNode;
  /** Linha de apoio: base de cálculo, link. */
  hint?: ReactNode;
  /** Comparação com o período anterior nomeado (todo KPI com dado compara). */
  comparacao?: { atual: number; anterior: number; periodo: string };
  isLoading?: boolean;
  className?: string;
};

/** Variação entre dois períodos, em texto: "↑ 25%", "↓ 10%", "→ igual" ou "↑ de 0". */
export function variacaoTexto(atual: number, anterior: number): { texto: string; sentido: "alta" | "queda" | "igual" } {
  if (atual === anterior) return { texto: "→ igual", sentido: "igual" };
  if (anterior === 0) return { texto: "↑ antes 0", sentido: "alta" };
  const pct = ((atual - anterior) / anterior) * 100;
  return { texto: `${pct > 0 ? "↑" : "↓"} ${Math.abs(pct).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`, sentido: pct > 0 ? "alta" : "queda" };
}

// KPI do DS Viver de IA: card de vidro (material regular com atmosfera), rótulo 13px, número em Geist e uma linha de contexto. Sem ícone.
// O primeiro da fileira é o North Star (borda e número em destaque, pelo CSS do ds-metric).
// Variação: alta navy, queda coral, igual cinza. Nunca verde/vermelho.
export default function MetricCard({ label, value, hint, comparacao, isLoading, className }: Props) {
  const v = comparacao && variacaoTexto(comparacao.atual, comparacao.anterior);
  return (
    <div className={cn("ds-metric ds-glass p-6", className)}>
      <p className="mb-3 text-[13px] font-medium text-muted-foreground">{label}</p>
      {isLoading ? (
        <Skeleton className="h-8 w-24 rounded-lg" />
      ) : (
        <p className="ds-metric-value text-[32px] font-medium leading-none tracking-[-0.035em] text-foreground tabular-nums">{value}</p>
      )}
      {v && !isLoading && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={cn(
              "badge-status font-mono tabular-nums",
              // text-primary e não navy: no escuro o fundo vira branco translúcido e o navy some.
              v.sentido === "alta" && "bg-[var(--via-navy-06)] text-[var(--via-text-primary)]",
              v.sentido === "queda" && "bg-[var(--via-coral)]/10 text-[var(--via-coral-dark)]",
              v.sentido === "igual" && "bg-[var(--via-gray-100)] text-[var(--via-text-muted)]",
            )}
          >
            {v.texto}
          </span>
          <span className="text-[13px] text-[var(--via-text-soft)]">{comparacao.periodo}</span>
        </p>
      )}
      {hint && <p className="mt-2 text-[13px] text-[var(--via-text-soft)]">{hint}</p>}
    </div>
  );
}
