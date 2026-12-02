// Firecrawl: busca na web com extração por IA (fonte "firecrawl" e "firecrawl_site" do lead-search-execute).
// O teste da chave lê o saldo de créditos, que não custa nada. Docs: docs.firecrawl.dev/api-reference
import { fetchJson, describeHttpError, type TestResult } from "./core.ts";

const BASE = "https://api.firecrawl.dev/v1";

interface CreditUsage { success?: boolean; data?: { remaining_credits?: unknown; plan_credits?: unknown } }

export async function testFirecrawl(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("firecrawl", `${BASE}/team/credit-usage`, { headers: { Authorization: `Bearer ${key}` } });
  if (status === 401 || status === 403) return { ok: false, message: "Chave recusada pelo Firecrawl. Confira se copiou inteira (começa com fc-)." };
  if (status !== 200) return { ok: false, message: describeHttpError("Firecrawl", status, body) };
  const data = (body as CreditUsage | null)?.data;
  const remaining = Number(data?.remaining_credits);
  const plan = Number(data?.plan_credits);
  const saldo = Number.isFinite(remaining) ? ` · ${remaining.toLocaleString("pt-BR")} créditos restantes${Number.isFinite(plan) && plan > 0 ? ` de ${plan.toLocaleString("pt-BR")}` : ""}` : "";
  return {
    ok: true,
    message: `Conectado${saldo}. Cada resultado da busca na web gasta cerca de 5 créditos.`,
    account: { remaining_credits: Number.isFinite(remaining) ? remaining : null, plan_credits: Number.isFinite(plan) ? plan : null },
  };
}
