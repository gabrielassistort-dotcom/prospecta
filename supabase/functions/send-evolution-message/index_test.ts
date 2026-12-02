// Roda a function inteira (handle) com banco e usuário simulados: quem não é admin só envia para lead próprio ou
// sem dono, e para o telefone dele. Nada sai pela rede: o fetch da Evolution é trocado por um registro.
import { assertEquals } from "jsr:@std/assert@1";
import { handle } from "./index.ts";
import type { AuthResult } from "../_shared/auth.ts";
import { FakeDb } from "../_shared/testing/fake_supabase.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const BIA = "22222222-2222-4222-8222-222222222222";
const FONE_ANA = "5548999990001", FONE_BIA = "5548999990002", FONE_LIVRE = "5548999990003", FONE_AVULSO = "5548999990009";

type Who = { userId: string; isAdmin: boolean } | null;

async function send(who: Who, body: Record<string, unknown>) {
  const db = new FakeDb({ clock: () => new Date("2026-11-20T15:00:00Z") });
  db.seed("whatsapp_instances", [{ id: "inst", instance_name: "principal", instance_id_external: null, provider_type: "evolution", status: "connected" }]);
  db.seed("whatsapp_instance_secrets", [{ instance_id: "inst", api_url: "https://evolution.invalid", api_key: "k" }]);
  db.seed("contacts", [
    { id: "c-ana", owner_id: ANA, phone: FONE_ANA, status: "novo", is_blacklisted: false, custom_fields: {} },
    { id: "c-bia", owner_id: BIA, phone: FONE_BIA, status: "novo", is_blacklisted: false, custom_fields: {} },
    { id: "c-livre", owner_id: null, phone: "(48) 99999-0003", status: "novo", is_blacklisted: false, custom_fields: {} },
    { id: "c-sem-fone", owner_id: ANA, phone: "", status: "novo", is_blacklisted: false, custom_fields: {} },
  ]);
  const saiu: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    saiu.push(String(JSON.parse(String(init?.body)).number));
    return Promise.resolve(new Response(JSON.stringify({ key: { id: "m1" } }), { status: 200 }));
  }) as typeof fetch;
  try {
    const auth: AuthResult = who ? { ok: true, ...who } : { ok: false, status: 401, message: "Faça login para continuar." };
    const res = await handle(
      new Request("http://local/send-evolution-message", { method: "POST", body: JSON.stringify({ instance_id: "inst", content: "oi", ...body }) }),
      db.client, () => Promise.resolve(auth),
    );
    return { status: res.status, body: await res.json() as Record<string, unknown>, saiu };
  } finally { globalThis.fetch = real; }
}

const ana = { userId: ANA, isAdmin: false };

Deno.test("sem login: 401 e nada sai", async () => {
  const r = await send(null, { phone_number: FONE_ANA, contact_id: "c-ana" });
  assertEquals([r.status, r.saiu], [401, []]);
});

Deno.test("usuário comum, lead próprio e o telefone dele: envia", async () => {
  const r = await send(ana, { phone_number: "48 99999-0001", contact_id: "c-ana" });
  assertEquals([r.status, r.body.success, r.saiu], [200, true, [FONE_ANA]]);
});

Deno.test("usuário comum, lead sem dono e o telefone dele: envia", async () => {
  const r = await send(ana, { phone_number: FONE_LIVRE, contact_id: "c-livre" });
  assertEquals([r.status, r.body.success, r.saiu], [200, true, [FONE_LIVRE]]);
});

Deno.test("usuário comum, lead de outra pessoa: 403 e nada sai", async () => {
  const r = await send(ana, { phone_number: FONE_BIA, contact_id: "c-bia" });
  assertEquals([r.status, r.body.success, r.saiu], [403, false, []]);
});

Deno.test("usuário comum, lead próprio mas telefone de outra pessoa: 403 e nada sai", async () => {
  const r = await send(ana, { phone_number: FONE_BIA, contact_id: "c-ana" });
  assertEquals([r.status, r.saiu], [403, []]);
});

Deno.test("usuário comum, número avulso (sem contato): 403 e nada sai", async () => {
  const r = await send(ana, { phone_number: FONE_AVULSO });
  assertEquals([r.status, r.saiu], [403, []]);
});

Deno.test("usuário comum, lead próprio sem telefone: 403 e nada sai", async () => {
  const r = await send(ana, { phone_number: FONE_AVULSO, contact_id: "c-sem-fone" });
  assertEquals([r.status, r.saiu], [403, []]);
});

Deno.test("usuário comum, contato que não existe: 404 e nada sai", async () => {
  const r = await send(ana, { phone_number: FONE_ANA, contact_id: "c-sumiu" });
  assertEquals([r.status, r.saiu], [404, []]);
});

Deno.test("admin: envia para número avulso e para lead de qualquer pessoa", async () => {
  const adm = { userId: BIA, isAdmin: true };
  assertEquals((await send(adm, { phone_number: FONE_AVULSO })).saiu, [FONE_AVULSO]);
  assertEquals((await send(adm, { phone_number: FONE_ANA, contact_id: "c-ana" })).saiu, [FONE_ANA]);
});

Deno.test("plataforma (disparo, fluxo, follow-up): segue enviando, com ou sem contato", async () => {
  const svc = { userId: "service", isAdmin: true };
  assertEquals((await send(svc, { phone_number: FONE_BIA, contact_id: "c-bia" })).saiu, [FONE_BIA]);
  assertEquals((await send(svc, { phone_number: FONE_AVULSO })).saiu, [FONE_AVULSO]);
});

// Envio pela plataforma com o número no estado dado; devolve a resposta e o que foi pedido à Evolution.
type Evolution = "fora" | { status: number; body: unknown };
async function sendAs(status: string, body: Record<string, unknown>, evolution: Evolution = { status: 200, body: { key: { id: "m1" } } }) {
  const db = new FakeDb({ clock: () => new Date("2026-11-20T15:00:00Z") });
  db.seed("whatsapp_instances", [{ id: "inst", instance_name: "principal", instance_id_external: null, provider_type: "evolution_self_hosted", status }]);
  db.seed("whatsapp_instance_secrets", [{ instance_id: "inst", api_url: "https://evolution.invalid/", api_key: "k" }]);
  const pedidos: Array<{ url: string; body: Record<string, unknown> }> = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((url: unknown, init?: RequestInit) => {
    pedidos.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    if (evolution === "fora") return Promise.reject(new TypeError("error sending request for url (https://evolution.invalid/x)"));
    return Promise.resolve(new Response(JSON.stringify(evolution.body), { status: evolution.status }));
  }) as typeof fetch;
  try {
    const res = await handle(
      new Request("http://local/send-evolution-message", { method: "POST", body: JSON.stringify({ instance_id: "inst", phone_number: FONE_AVULSO, ...body }) }),
      db.client, () => Promise.resolve({ ok: true, userId: "service", isAdmin: true }),
    );
    return { status: res.status, body: await res.json() as Record<string, unknown>, pedidos };
  } finally { globalThis.fetch = real; }
}

Deno.test("vídeo sai pela rota de mídia da Evolution, com mediatype video", async () => {
  const r = await sendAs("connected", { message_type: "video", media_url: "https://cdn.invalid/v.mp4", content: "veja" });
  assertEquals([r.status, r.body.success, r.pedidos.length], [200, true, 1]);
  assertEquals(r.pedidos[0].url, "https://evolution.invalid/message/sendMedia/principal");
  assertEquals(r.pedidos[0].body, { number: FONE_AVULSO, mediatype: "video", media: "https://cdn.invalid/v.mp4", caption: "veja" });
});

Deno.test("número desconectado: responde 200 com o motivo legível e nada sai", async () => {
  const r = await sendAs("disconnected", { message_type: "text", content: "oi" });
  assertEquals([r.status, r.body.success, r.pedidos.length], [200, false, 0]);
  assertEquals(/desconectado/.test(String(r.body.error)), true);
});

Deno.test("tipo de mensagem desconhecido: 200 com o motivo, nada sai", async () => {
  const r = await sendAs("connected", { message_type: "figurinha", content: "oi" });
  assertEquals([r.status, r.body.success, r.pedidos.length], [200, false, 0]);
  assertEquals(String(r.body.error), "Tipo de mensagem não suportado: figurinha");
});

Deno.test("falha que vale tentar de novo: número desconectado, Evolution 502/503/504 e Evolution fora do ar", async () => {
  assertEquals((await sendAs("disconnected", { content: "oi" })).body.retryable, true);
  for (const s of [502, 503, 504]) {
    assertEquals((await sendAs("connected", { content: "oi" }, { status: s, body: "bad gateway" })).body.retryable, true);
  }
  const fora = await sendAs("connected", { content: "oi" }, "fora");
  assertEquals([fora.status, fora.body.success, fora.body.retryable], [200, false, true]);
  // O endereço do servidor não vaza no motivo.
  assertEquals(String(fora.body.error).includes("evolution.invalid"), false);
});

Deno.test("recusa definitiva não é 'tentar de novo', mesmo com 502 nos dígitos do telefone devolvido", async () => {
  const corpo = { status: 400, response: { message: [{ jid: "5511950234567@s.whatsapp.net", exists: false }] } };
  const r = await sendAs("connected", { content: "oi" }, { status: 400, body: corpo });
  assertEquals([r.status, r.body.success, r.body.retryable], [200, false, false]);
  assertEquals(String(r.body.error).includes("5511950234567"), true);
});
