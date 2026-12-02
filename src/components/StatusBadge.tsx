import { cn } from "@/lib/utils";

type Status = "active" | "paused" | "completed" | "draft" | "error";

// Pill canônica do DS. Ponto só no status ao vivo real (ativa); coral só no erro.
const statusConfig: Record<Status, { label: string; className: string }> = {
  active: { label: "ativa", className: "bg-[var(--via-navy-08)] text-foreground border border-transparent" },
  paused: { label: "pausada", className: "bg-[var(--via-navy-04)] text-muted-foreground border border-dashed border-[var(--via-navy-14)]" },
  completed: { label: "concluída", className: "bg-[var(--via-gray-100)] text-muted-foreground border border-transparent" },
  draft: { label: "rascunho", className: "bg-[var(--via-navy-04)] text-muted-foreground border border-[var(--via-navy-08)]" },
  error: { label: "erro", className: "bg-[rgba(184,92,92,0.1)] text-[var(--via-coral-dark)] border border-transparent" },
};

interface StatusBadgeProps {
  status: Status;
}

export default function StatusBadge({ status }: StatusBadgeProps) {
  const config = statusConfig[status];
  return (
    <span className={cn("badge-status", config.className)}>
      {status === "active" && <span className="pulse-dot h-1.5 w-1.5" />}
      {config.label}
    </span>
  );
}
