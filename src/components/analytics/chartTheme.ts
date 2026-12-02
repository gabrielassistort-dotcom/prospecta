import type { CSSProperties } from "react";

// Tema recharts do DS Viver de IA: rampa navy → azul-aço, grade navy-06, eixos mono 10px.

export const CHART_RAMP = [
  "var(--via-chart-1)",
  "var(--via-chart-2)",
  "var(--via-chart-3)",
  "var(--via-chart-4)",
  "var(--via-chart-5)",
] as const;

/** Coral só para falha/erro real. */
export const CHART_DANGER = "var(--via-coral)";

export const CHART_GRID = "var(--via-navy-06)";

export const CHART_AXIS_TICK = {
  fontSize: 10,
  fontFamily: "var(--via-font-mono)",
  fill: "var(--via-ink-3)",
} as const;

export const CHART_TOOLTIP_STYLE: CSSProperties = {
  backgroundColor: "hsl(var(--card))",
  borderRadius: 12,
  border: "0.5px solid var(--via-navy-10)",
  boxShadow: "var(--shadow-elevated)",
  fontSize: 12,
};

export const CHART_CURSOR = { fill: "var(--via-navy-04)" } as const;

export const CHART_LEGEND_STYLE: CSSProperties = { fontSize: 11, color: "var(--via-ink-3)" };
