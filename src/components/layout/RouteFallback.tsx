import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Props = {
  /** Tela inteira (fora do layout, ex.: /auth) ou só a área de conteúdo. */
  fullScreen?: boolean;
};

// Esqueleto discreto enquanto o chunk da página chega: eyebrow, título e dois blocos, sem spinner.
export default function RouteFallback({ fullScreen = false }: Props) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Carregando página"
      className={cn("space-y-6", fullScreen && "mx-auto max-w-6xl px-10 pt-16")}
    >
      <div className="space-y-3">
        <Skeleton className="h-3 w-24 bg-[var(--via-navy-06)]" />
        <Skeleton className="h-8 w-72 max-w-full bg-[var(--via-navy-06)]" />
        <Skeleton className="h-4 w-96 max-w-full bg-[var(--via-navy-04)]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-[14px] bg-[var(--via-navy-04)]" />
        <Skeleton className="h-24 rounded-[14px] bg-[var(--via-navy-04)]" />
        <Skeleton className="h-24 rounded-[14px] bg-[var(--via-navy-04)]" />
      </div>
      <Skeleton className="h-64 rounded-[14px] bg-[var(--via-navy-03)]" />
      <span className="sr-only">Carregando…</span>
    </div>
  );
}
