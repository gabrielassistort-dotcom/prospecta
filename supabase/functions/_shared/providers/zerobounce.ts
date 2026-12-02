// ZeroBounce: verificação de e-mail antes do envio frio. Docs: zerobounce.net/docs/email-validation-api-quickstart
// 100 verificações grátis por mês; depois ~US$ 0,008 por e-mail (estimativa de tabela pública).
import { fetchJson, describeHttpError, ProviderError, type TestResult } from "./core.ts";

const BASE = "https://api.zerobounce.net/v2";

export async function testZerobounce(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("zerobounce", `${BASE}/getcredits?api_key=${encodeURIComponent(key)}`);
  if (status !== 200) return { ok: false, message: describeHttpError("ZeroBounce", status, body) };
  const credits = Number(body?.Credits ?? -1);
  if (credits < 0) return { ok: false, message: "Chave recusada pela ZeroBounce. Confira se copiou inteira." };
  return { ok: true, message: `Conectado · ${credits} verificações disponíveis.`, account: { credits } };
}

export type EmailVerdict = "valid" | "invalid" | "catch-all" | "unknown" | "spamtrap" | "abuse" | "do_not_mail";

export interface EmailCheck {
  verdict: EmailVerdict;
  /** Só "valid" vai para envio frio; catch-all e unknown ficam a critério do operador (padrão: não envia). */
  sendable: boolean;
  sub_status?: string;
}

// Classifica 1 e-mail. "valid" é o único seguro para e-mail frio (bounce derruba o domínio).
export async function verifyEmail(key: string, email: string): Promise<EmailCheck> {
  const qs = new URLSearchParams({ api_key: key, email, ip_address: "" });
  const { status, body } = await fetchJson("zerobounce", `${BASE}/validate?${qs}`);
  if (status !== 200) throw new ProviderError("zerobounce", status, describeHttpError("ZeroBounce", status, body));
  const verdict = String(body?.status || "unknown").toLowerCase() as EmailVerdict;
  return { verdict, sendable: verdict === "valid", sub_status: body?.sub_status || undefined };
}
