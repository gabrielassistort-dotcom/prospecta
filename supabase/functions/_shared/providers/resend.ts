// Resend: canal de envio de e-mail. Docs: resend.com/docs/api-reference
// 3.000 e-mails grátis por mês (até 100 por dia no plano free).
import { fetchJson, describeHttpError, type TestResult } from "./core.ts";

const BASE = "https://api.resend.com";

export async function testResend(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("resend", `${BASE}/domains`, { headers: { Authorization: `Bearer ${key}` } });
  // Chave "só envio" é válida, mas não lista domínios.
  if (status === 401 && body?.name === "restricted_api_key") {
    return { ok: true, message: "Conectado com chave só de envio. Domínios não puderam ser listados.", account: { restricted: true } };
  }
  if (status !== 200) return { ok: false, message: describeHttpError("Resend", status, body) };
  const domains: { name?: string; status?: string }[] = Array.isArray(body?.data) ? body.data : [];
  const verified = domains.filter((d) => d.status === "verified").map((d) => d.name);
  return {
    ok: true,
    message: verified.length
      ? `Conectado · domínio verificado: ${verified.slice(0, 3).join(", ")}.`
      : "Conectado, mas nenhum domínio verificado. Verifique um domínio no Resend antes de enviar.",
    account: { domains: domains.map((d) => ({ name: d.name, status: d.status })).slice(0, 10) },
  };
}
