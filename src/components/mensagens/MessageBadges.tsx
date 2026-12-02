import { Mail } from "lucide-react";
import { BrandIcon } from "@/components/brand/brand-icon";
import { cn } from "@/lib/utils";
import { STATUS_STYLES } from "./outreach";

export function MessageStatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.pending;
  return <span className={cn("pill", style.className)}>{style.label}</span>;
}

const CHANNELS = {
  // Canal é categoria, não status: rampa navy com rótulo, sem verde. Canal de marca leva o logo oficial (DS Viver de IA);
  // e-mail não é marca e fica com o ícone genérico.
  whatsapp: { label: "WhatsApp", marca: "whatsapp", className: "pill--soft" },
  email: { label: "E-mail", marca: null, className: "" },
  instagram_dm: { label: "Instagram", marca: "instagram", className: "bg-[var(--via-navy-04)] border-[var(--via-navy-08)]" },
} as const;

export function ChannelBadge({ channel }: { channel: string }) {
  const c = CHANNELS[channel as keyof typeof CHANNELS] ?? CHANNELS.whatsapp;
  return (
    <span className={cn("pill", c.className)}>
      <span aria-hidden className="inline-flex">
        {c.marca ? <BrandIcon id={c.marca} size={12} /> : <Mail className="h-3 w-3 text-[var(--via-ink-3)]" />}
      </span>{" "}
      {c.label}
    </span>
  );
}
