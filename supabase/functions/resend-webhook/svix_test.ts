import { assertEquals } from "jsr:@std/assert@1";
import { svixSign, verifySvix } from "./svix.ts";

// Vetor do exemplo oficial da Svix (segredo de documentação, não é chave real).
const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"; // gitleaks:allow (vetor público da documentação da Svix)
const ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const TS = "1614265330";
const BODY = '{"test": 2432232314}';
const SIG = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";

Deno.test("assinatura bate com o vetor conhecido da Svix", async () => {
  assertEquals(await svixSign(SECRET, ID, TS, BODY), SIG);
});

Deno.test("aceita a assinatura certa mesmo entre outras versões", async () => {
  const r = await verifySvix(SECRET, { id: ID, timestamp: TS, signature: `v0,xxx ${SIG}` }, BODY, Number(TS) + 10);
  assertEquals(r.ok, true);
});

Deno.test("recusa corpo alterado, prazo vencido e cabeçalho faltando", async () => {
  const now = Number(TS) + 10;
  assertEquals(await verifySvix(SECRET, { id: ID, timestamp: TS, signature: SIG }, '{"test": 1}', now), { ok: false, reason: "assinatura_invalida" });
  assertEquals(await verifySvix(SECRET, { id: ID, timestamp: TS, signature: SIG }, BODY, Number(TS) + 3600), { ok: false, reason: "fora_do_prazo" });
  assertEquals(await verifySvix(SECRET, { id: null, timestamp: TS, signature: SIG }, BODY, now), { ok: false, reason: "cabecalho_ausente" });
});
