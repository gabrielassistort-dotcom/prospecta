// Tom visual por tipo de nó do editor de fluxo. Rampa navy → azul-aço do DS
// (sem arco-íris): o tipo se distingue pela combinação tom + ícone + rótulo.
export type NodeTone = {
  /** Quadrado do ícone dentro do nó. */
  tile: string;
  /** Cor do ícone em menus e barra de ferramentas (sobre fundo claro). */
  icon: string;
};

const SOLID = "text-white";

export const nodeTone: Record<string, NodeTone> = {
  trigger: { tile: `bg-[var(--via-chart-1)] ${SOLID}`, icon: "text-[var(--via-chart-1)]" },
  message: { tile: `bg-[var(--via-chart-2)] ${SOLID}`, icon: "text-[var(--via-chart-2)]" },
  ai: { tile: `bg-[var(--via-chart-3)] ${SOLID}`, icon: "text-[var(--via-chart-3)]" },
  condition: { tile: "bg-[var(--via-navy-08)] text-[var(--via-chart-2)]", icon: "text-[var(--via-chart-2)]" },
  switch: { tile: "bg-[var(--via-navy-08)] text-[var(--via-chart-3)]", icon: "text-[var(--via-chart-3)]" },
  delay: {
    tile: "bg-card border border-[var(--via-navy-14)] text-muted-foreground",
    icon: "text-muted-foreground",
  },
  action: {
    tile: "bg-[var(--via-navy-04)] border border-dashed border-[var(--via-navy-22)] text-foreground",
    icon: "text-foreground",
  },
};

export const getNodeTone = (type: string): NodeTone => nodeTone[type] ?? nodeTone.message;
