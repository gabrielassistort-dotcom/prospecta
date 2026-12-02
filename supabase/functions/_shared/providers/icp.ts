// Porte da empresa (faixa de funcionários) num formato só, o mesmo que a tela usa.
// Cada provedor traduz para o próprio contrato.
// Forma mínima do config que interessa aqui (o resto do config é livre).
interface IcpConfig { company?: { employee_ranges?: unknown[]; industries?: unknown[] }; persona?: { industries?: unknown[] } }

export const EMPLOYEE_RANGES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5001-10000", "10001+"] as const;
export type EmployeeRange = typeof EMPLOYEE_RANGES[number];

// Só faixas conhecidas, sem repetir, na ordem canônica.
export function employeeRanges(config: IcpConfig | null | undefined): EmployeeRange[] {
  const raw: unknown[] = config?.company?.employee_ranges || [];
  const set = new Set(raw.map((r) => String(r).trim()));
  return EMPLOYEE_RANGES.filter((r) => set.has(r));
}

// Apollo: "1,10" … "10001,1000000" (organization_num_employees_ranges[]).
export function apolloEmployeeRange(r: EmployeeRange): string {
  return r.endsWith("+") ? `${r.slice(0, -1)},1000000` : r.replace("-", ",");
}

// Setores da busca (persona.industries e company.industries), sem repetir.
export function industriesOf(config: IcpConfig | null | undefined): string[] {
  const list = [...(config?.persona?.industries || []), ...(config?.company?.industries || [])]
    .map((s: unknown) => String(s).trim()).filter(Boolean);
  return [...new Map(list.map((s) => [s.toLowerCase(), s])).values()];
}
