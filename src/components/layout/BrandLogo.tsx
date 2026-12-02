import { ViaLogo } from "@/components/brand/via-logo";
import { cn } from "@/lib/utils";

type Props = {
  /** Mostra "Prospecta AI" em caps embaixo do logo. */
  withName?: boolean;
  /** Versão clara, para fundo navy. */
  onDark?: boolean;
  /** Só o monograma VIA (sidebar recolhida). */
  mono?: boolean;
  /** Altura do logo em px (24 na sidebar, 18 na barra do celular). */
  height?: number;
  className?: string;
};

// Marca do DS Viver de IA: lockup oficial (monograma VIA + "VIVER DE IA") e o nome do produto embaixo,
// em caps. A marca é a Viver de IA; o app é o produto. No tema escuro o logo vira branco sozinho (variant auto).
export default function BrandLogo({ withName = false, onDark = false, mono = false, height = 24, className }: Props) {
  return (
    <span className={cn("ds-brand inline-flex flex-col items-start gap-1.5", className)}>
      <ViaLogo size={height} monoOnly={mono} variant={onDark ? "white" : "auto"} />
      {withName && (
        <span
          className={cn("text-[11px] font-medium uppercase leading-none", onDark ? "text-white/60" : "text-[var(--via-text-muted)]")}
          style={{ letterSpacing: "var(--via-ls-mark, 0.22em)" }}
        >
          Prospecta AI
        </span>
      )}
    </span>
  );
}
