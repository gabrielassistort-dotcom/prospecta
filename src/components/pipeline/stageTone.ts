// Tons de etapa do pipeline na rampa navy → azul-aço do DS (sempre acompanhados do nome da etapa).
// As etapas guardam a cor como classe `border-*` no banco; as antigas usavam a paleta crua do
// Tailwind, então convertemos pelo nome da cor em vez de renderizar a classe gravada.

export type StageTone = { value: string; label: string; swatch: string; edge: string };

export const STAGE_TONES: readonly StageTone[] = [
  { value: "border-chart-1", label: "Navy", swatch: "bg-chart-1", edge: "border-chart-1" },
  { value: "border-chart-2", label: "Aço escuro", swatch: "bg-chart-2", edge: "border-chart-2" },
  { value: "border-chart-3", label: "Aço médio", swatch: "bg-chart-3", edge: "border-chart-3" },
  { value: "border-chart-4", label: "Azul claro", swatch: "bg-chart-4", edge: "border-chart-4" },
  { value: "border-chart-5", label: "Azul-cinza", swatch: "bg-chart-5", edge: "border-chart-5" },
];

export const DEFAULT_STAGE_TONE = "border-chart-3";

// Nome da cor antiga → posição na rampa.
const LEGACY_TONE_INDEX: Record<string, number> = {
  slate: 2, gray: 2, zinc: 2,
  cyan: 1, blue: 1, sky: 1,
  violet: 0, indigo: 0, purple: 0,
  orange: 3, yellow: 3, amber: 3,
  emerald: 2, green: 2,
  red: 4, pink: 4, rose: 4,
};

export function stageTone(color: string | null | undefined): StageTone {
  const direct = STAGE_TONES.find((t) => t.value === color);
  if (direct) return direct;
  const name = color?.match(/^border-([a-z]+)-\d+$/)?.[1];
  const index = name !== undefined ? LEGACY_TONE_INDEX[name] : undefined;
  return STAGE_TONES[index ?? 2];
}
