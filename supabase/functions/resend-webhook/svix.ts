// Assinatura dos webhooks do Resend (padrão Svix): HMAC-SHA256 de "<svix-id>.<svix-timestamp>.<corpo>"
// com o segredo "whsec_<base64>", em base64, no cabeçalho svix-signature ("v1,<assinatura> v1,<outra>").
// Docs: docs.svix.com/receiving/verifying-payloads/how-manual

export const TOLERANCE_SECONDS = 5 * 60;

function b64decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function svixSign(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    b64decode(secret.replace(/^whsec_/, "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return `v1,${b64encode(new Uint8Array(sig))}`;
}

export type SvixFailure = "cabecalho_ausente" | "fora_do_prazo" | "assinatura_invalida" | "segredo_invalido";

export async function verifySvix(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ ok: true } | { ok: false; reason: SvixFailure }> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return { ok: false, reason: "cabecalho_ausente" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > TOLERANCE_SECONDS) return { ok: false, reason: "fora_do_prazo" };
  let expected: string;
  try {
    expected = (await svixSign(secret, id, timestamp, body)).slice(3);
  } catch {
    return { ok: false, reason: "segredo_invalido" };
  }
  const candidates = signature.split(" ").map((p) => p.trim()).filter((p) => p.startsWith("v1,")).map((p) => p.slice(3));
  return candidates.some((c) => timingSafeEqual(c, expected)) ? { ok: true } : { ok: false, reason: "assinatura_invalida" };
}
