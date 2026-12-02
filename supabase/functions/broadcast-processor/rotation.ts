// Números da campanha (instance_id + rotation_strategy/instance_ids). Funções puras, testadas em rotation_test.ts.
// O envio sai pela instância principal, como sempre. Se ela for barrada (teto do dia ou pausada por pedidos de
// saída), a campanha passa para o próximo número da rotação; sem rotação ou com todos barrados, a campanha espera.
export interface RotationCampaign {
  instance_id?: string | null;
  instance_ids?: string[] | null;
  rotation_strategy?: string | null;
}

// A instância principal primeiro, depois as da rotação (quando a campanha tem rotação), sem repetir.
export function instancePool(c: RotationCampaign): string[] {
  const rotation = (c.rotation_strategy || "single") !== "single" ? (c.instance_ids || []) : [];
  return [...new Set([c.instance_id, ...rotation].filter((v): v is string => typeof v === "string" && !!v))];
}

// Primeiro número não barrado. null: todos barrados (a campanha espera).
export function pickInstance(pool: string[], blocked: ReadonlySet<string>): string | null {
  return pool.find((id) => !blocked.has(id)) ?? null;
}
