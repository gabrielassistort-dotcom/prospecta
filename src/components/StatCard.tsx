import { cn } from "@/lib/utils";
import { LucideIcon } from "lucide-react";
import React, { ReactNode } from "react";

interface StatCardProps {
  label?: string;
  title?: string;
  value: string;
  change?: string;
  subtitle?: string;
  changeType?: "up" | "down" | "neutral";
  icon: LucideIcon | ReactNode;
  iconColor?: string;
}

export default function StatCard({ label, title, value, change, subtitle, changeType = "neutral", icon, iconColor }: StatCardProps) {
  const displayLabel = label || title || "";
  const displayChange = change || subtitle;

  const renderIcon = () => {
    if (React.isValidElement(icon)) {
      return icon;
    }
    const Icon = icon as LucideIcon;
    return <Icon className="h-4 w-4 text-foreground" strokeWidth={1.75} />;
  };

  return (
    <div className="ds-metric glass-card p-6 animate-fade-in-up">
      <div className="flex items-start justify-between mb-4">
        {/* Ícone sempre na família navy: a cor do iconColor antigo não entra (paleta restrita). */}
        <div className="ds-metric-ico flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--via-navy-05)]" data-icon-tone={iconColor ? "custom" : "default"}>
          {renderIcon()}
        </div>
        {displayChange && (
          <span className={cn(
            // Variação do KPI: alta navy, queda coral, estável cinza. Texto de 13px, não chip.
            "text-[13px] font-medium tabular-nums",
            changeType === "up" && "text-foreground",
            changeType === "down" && "text-[var(--via-coral-dark)]",
            changeType === "neutral" && "text-muted-foreground"
          )}>
            {displayChange}
          </span>
        )}
      </div>
      <p className="stat-value ds-metric-value">{value}</p>
      <p className="stat-label mt-2">{displayLabel}</p>
    </div>
  );
}
