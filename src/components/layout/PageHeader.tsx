import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  /** Rótulo curto acima do título (até 4 palavras). */
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  /** Linha de meta em mono (data, contagem, status). */
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

// Cabeçalho de página do DS Viver de IA: eyebrow em caps, título 30px/500, descrição de resultado, ações à direita.
export default function PageHeader({ eyebrow, title, description, meta, actions, className }: Props) {
  return (
    <div className={cn("mb-8 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-3xl font-medium leading-[1.1] tracking-[-0.025em] text-[var(--via-text-primary)]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
        {meta && <p className="mt-2 font-mono text-[13px] text-[var(--via-text-soft)]">{meta}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
