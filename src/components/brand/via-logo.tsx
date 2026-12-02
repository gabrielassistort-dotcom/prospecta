import type { CSSProperties } from "react";
import { LOGO_H, LOGO_W, MONO_D, MONO_W, WORD_D } from "./via-logo-paths";

type Variant = "black" | "white" | "auto";
type Size = "sm" | "md" | "lg";

export interface ViaLogoProps {
  /** Cor: `black` é a tinta oficial do logo (fundo claro), `white` para fundo navy, `auto` troca com o tema. */
  variant?: Variant;
  /** Altura: sm/md/lg (lockup 28/36/48px · monograma 20/28/40px) ou px. */
  size?: Size | number;
  /** Só o monograma VIA (sidebar recolhida, favicon). Nunca o wordmark sozinho. */
  monoOnly?: boolean;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

const LOCKUP_H: Record<Size, number> = { sm: 28, md: 36, lg: 48 };
const MONO_H: Record<Size, number> = { sm: 20, md: 28, lg: 40 };

/**
 * Logo oficial da Viver de IA em vetor, o mesmo que a library do design system entrega
 * (`@viverdeia/design-system` › BrandLogo): monograma VIA + wordmark "VIVER DE IA" nas
 * proporções do livro de marca. Não redesenhar nem recolorir por CSS fora das variantes.
 */
export function ViaLogo({ variant = "auto", size = "md", monoOnly = false, className = "", style, title = "Viver de IA" }: ViaLogoProps) {
  const height = typeof size === "number" ? size : monoOnly ? MONO_H[size] : LOCKUP_H[size];
  const w = monoOnly ? MONO_W : LOGO_W;
  return (
    <svg
      className={`via-brand-logo via-brand-logo--${variant} ${className}`.trim()}
      viewBox={`0 0 ${w} ${LOGO_H}`}
      width={Math.round((height * w) / LOGO_H)}
      height={height}
      fill="currentColor"
      role="img"
      aria-label={title}
      style={style}
    >
      <path d={MONO_D} />
      {!monoOnly && <path d={WORD_D} />}
    </svg>
  );
}
