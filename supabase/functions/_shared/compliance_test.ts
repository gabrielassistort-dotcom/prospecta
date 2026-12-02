import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BLOCK_LABEL, bulkBlock, campaignLegalBasis, checkRecipient, csvRecipientBlock, detectDataSubjectRequest, detectOptOut, isAmbiguousOptOut, defersToNextDay, isNumberDeferReason, RESERVATION_LABEL } from "./compliance.ts";

Deno.test("detecta pedido de saída em português", () => {
  for (const t of ["SAIR", "pare", "Parar.", "não quero", "Não tenho interesse!", "para de me mandar mensagem",
    "me tira dessa lista", "remova meu número da lista", "quero me descadastrar", "número errado", "vou denunciar isso", "stop",
    "isso é spam"]) {
    assertEquals(detectOptOut(t), true, t);
  }
});

Deno.test("não confunde resposta comum com saída", () => {
  for (const t of ["quero saber mais", "pode mandar o valor", "não sei ainda, me explica", "para quando seria?",
    "não consigo hoje, amanhã sim", "qual o preço?", "Não", "não.", "Para", "chega amanhã", "isso é spam?", "", null]) {
    assertEquals(detectOptOut(t as string), false, String(t));
  }
});

const fakeDb = (suppressed: boolean) => ({
  rpc: async () => ({ data: suppressed, error: null }),
}) as unknown as SupabaseClient;

Deno.test("checkRecipient barra status, blacklist, contato de empresa e supressão", async () => {
  assertEquals((await checkRecipient(fakeDb(false), { status: "optout", phone: "55" }, "whatsapp")).reason, "optout");
  assertEquals((await checkRecipient(fakeDb(false), { status: "perdido", phone: "55" }, "whatsapp")).reason, "perdido");
  assertEquals((await checkRecipient(fakeDb(false), { is_blacklisted: true, phone: "55" }, "whatsapp")).reason, "bloqueado");
  assertEquals((await checkRecipient(fakeDb(false), { phone: "55", custom_fields: { company_contact: true } }, "whatsapp")).reason, "contato_empresa");
  assertEquals((await checkRecipient(fakeDb(false), { phone: "" }, "whatsapp")).reason, "sem_destino");
  assertEquals((await checkRecipient(fakeDb(true), { phone: "5548999990001" }, "whatsapp")).reason, "suprimido");
  assertEquals((await checkRecipient(fakeDb(false), { phone: "", custom_fields: { email: "a@b.com" } }, "email")).ok, true);
});

// Banco falso para o modo em massa: is_suppressed e a contagem de matrículas ativas.
const bulkDb = (opts: { suppressed?: boolean; activeEnrollments?: number } = {}) => {
  const calls: string[] = [];
  const result = { count: opts.activeEnrollments ?? 0, error: null };
  const builder = {
    select: () => ({ eq: (c1: string, v1: string) => ({ eq: (c2: string, v2: string) => { calls.push(`${c1}=${v1}`, `${c2}=${v2}`); return Promise.resolve(result); } }) }),
  };
  return { db: { rpc: async () => ({ data: !!opts.suppressed, error: null }), from: (t: string) => { calls.push(`from:${t}`); return builder; } } as unknown as SupabaseClient, calls };
};

const AGORA = new Date("2026-10-21T15:00:00Z"); // 12h em São Paulo

Deno.test("campanha não atropela negociação: respondeu, qualificado, reunião e venda ficam de fora", async () => {
  for (const status of ["respondeu", "qualificado", "reuniao", "venda"]) {
    assertEquals((await checkRecipient(bulkDb().db, { id: "c1", status, phone: "5511987654321" }, "whatsapp", undefined, { bulk: true, now: AGORA })).reason, "em_negociacao", status);
    // 1 a 1 continua podendo falar com quem está em negociação.
    assertEquals((await checkRecipient(bulkDb().db, { id: "c1", status, phone: "5511987654321" }, "whatsapp")).ok, true, status);
  }
});

Deno.test("campanha barra cadência ativa (followup_enrollments status active)", async () => {
  const { db, calls } = bulkDb({ activeEnrollments: 1 });
  const r = await checkRecipient(db, { id: "c1", status: "contatado", phone: "5511987654321" }, "whatsapp", undefined, { bulk: true, now: AGORA });
  assertEquals(r.reason, "cadencia_ativa");
  assertEquals(calls, ["from:followup_enrollments", "contact_id=c1", "status=active"]);
  assertEquals((await checkRecipient(bulkDb().db, { id: "c1", status: "novo", phone: "5511987654321" }, "whatsapp", undefined, { bulk: true, now: AGORA })).ok, true);
});

Deno.test("1 toque por dia no fuso de São Paulo", () => {
  assertEquals(bulkBlock({ status: "contatado", last_outbound_at: "2026-10-21T03:30:00Z" }, AGORA), "tocado_hoje"); // 00h30 de hoje em SP
  assertEquals(bulkBlock({ status: "contatado", last_outbound_at: "2026-10-21T02:30:00Z" }, AGORA), null); // 23h30 de ontem em SP
  assertEquals(bulkBlock({ status: "novo", last_outbound_at: null }, AGORA), null);
});

Deno.test("B2C em massa só com consentimento; B2B e público desconhecido seguem", () => {
  assertEquals(bulkBlock({ status: "novo", audience: "b2c", legal_basis: "legitimo_interesse" }, AGORA), "b2c_sem_consentimento");
  assertEquals(bulkBlock({ status: "novo", audience: "b2c", legal_basis: "cliente" }, AGORA), "b2c_sem_consentimento");
  assertEquals(bulkBlock({ status: "novo", audience: "b2c", legal_basis: "consentimento" }, AGORA), null);
  assertEquals(bulkBlock({ status: "novo", audience: "b2b", legal_basis: "legitimo_interesse" }, AGORA), null);
  assertEquals(bulkBlock({ status: "novo", audience: null }, AGORA), null);
});

Deno.test("todo motivo novo tem rótulo em português", () => {
  for (const r of ["em_negociacao", "cadencia_ativa", "tocado_hoje", "b2c_sem_consentimento"] as const) {
    assertEquals(typeof BLOCK_LABEL[r] === "string" && BLOCK_LABEL[r].length > 10, true, r);
  }
});

Deno.test("detecta pedido do titular sobre a origem do contato", () => {
  for (const t of ["Como conseguiu meu número?", "como vocês conseguiram meu contato", "De onde vocês tiraram meu número?",
    "Quem te passou meu contato?", "quem passou meu telefone pra vocês", "Onde vc pegou meu whats?", "como voce conseguiu o meu numero"]) {
    assertEquals(detectDataSubjectRequest(t), true, t);
  }
});

Deno.test("não confunde conversa comum com pedido do titular", () => {
  for (const t of ["como funciona o serviço?", "conseguiu ver meu e-mail de ontem?", "quem é você?", "me passa o seu número",
    "onde fica a loja?", "pode me ligar nesse número", "", null]) {
    assertEquals(detectDataSubjectRequest(t as string), false, String(t));
  }
});

// Banco falso da empresa: is_suppressed, is_excluded_company e companies.receita, contando as chamadas.
const companyDb = (opts: { suppressed?: boolean; excluded?: boolean; situacao?: string } = {}) => {
  const calls: string[] = [];
  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push(`rpc:${name}:${JSON.stringify(args)}`);
      if (name === "is_suppressed") return { data: !!opts.suppressed, error: null };
      if (name === "is_excluded_company") return { data: !!opts.excluded, error: null };
      return { data: null, error: { message: `rpc inesperada ${name}` } };
    },
    from: (t: string) => ({
      select: (cols: string) => ({
        eq: (c: string, v: string) => ({
          maybeSingle: async () => {
            calls.push(`from:${t}:${cols}:${c}=${v}`);
            return { data: opts.situacao === undefined ? null : { receita: { situacao: opts.situacao } }, error: null };
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { db, calls };
};

Deno.test("empresa na lista de exclusão barra todo envio (1 a 1 e e-mail), pelo site, CNPJ e nome", async () => {
  const contact = { id: "c1", status: "novo", phone: "5511987654321", company: "Concorrente SA",
    custom_fields: { website: "https://www.concorrente.com.br/contato", cnpj: "11.222.333/0001-81", email: "a@concorrente.com.br" } };
  const { db, calls } = companyDb({ excluded: true });
  assertEquals((await checkRecipient(db, contact, "whatsapp")).reason, "excluido");
  assertEquals(calls.includes(`rpc:is_excluded_company:${JSON.stringify({ p_domain: "https://www.concorrente.com.br/contato", p_cnpj: "11.222.333/0001-81", p_name: "Concorrente SA" })}`), true);
  assertEquals((await checkRecipient(companyDb({ excluded: true }).db, contact, "email")).reason, "excluido");
  assertEquals(BLOCK_LABEL.excluido, "Cliente, parceiro ou concorrente na lista de exclusão.");
});

Deno.test("empresa BAIXADA, INAPTA, SUSPENSA ou NULA na Receita barra o envio; ATIVA passa", async () => {
  for (const situacao of ["BAIXADA", "Inapta", "SUSPENSA", "NULA"]) {
    const { db, calls } = companyDb({ situacao });
    const r = await checkRecipient(db, { id: "c1", status: "novo", phone: "5511987654321", company_id: "co1" }, "whatsapp");
    assertEquals(r.reason, "empresa_inativa", situacao);
    assertEquals(calls.includes("from:companies:receita:id=co1"), true);
  }
  assertEquals((await checkRecipient(companyDb({ situacao: "ATIVA" }).db, { status: "novo", phone: "55119", company_id: "co1" }, "whatsapp")).ok, true);
  assertEquals(BLOCK_LABEL.empresa_inativa, "Empresa baixada ou inapta na Receita.");
});

Deno.test("situação gravada no contato já barra sem consultar companies", async () => {
  const { db, calls } = companyDb({ situacao: "ATIVA" });
  const r = await checkRecipient(db, { status: "novo", phone: "55119", company_id: "co1", custom_fields: { receita: { situacao: "BAIXADA" } } }, "whatsapp");
  assertEquals(r.reason, "empresa_inativa");
  assertEquals(calls.some((c) => c.startsWith("from:companies")), false);
});

Deno.test("empresa e supressão vão numa rodada só; sem empresa, nem consulta exclusão nem companies", async () => {
  const { db, calls } = companyDb();
  assertEquals((await checkRecipient(db, { status: "novo", phone: "5511987654321" }, "whatsapp")).ok, true);
  assertEquals(calls, [`rpc:is_suppressed:${JSON.stringify({ p_phone: "5511987654321", p_email: null })}`]);
});

Deno.test("sem destino no canal ainda barra empresa excluída (tarefa de cadência não nasce)", async () => {
  const { db, calls } = companyDb({ excluded: true });
  assertEquals((await checkRecipient(db, { status: "novo", phone: "", company: "Cliente X" }, "whatsapp")).reason, "excluido");
  assertEquals(calls.some((c) => c.startsWith("rpc:is_suppressed")), false);
  assertEquals((await checkRecipient(companyDb().db, { status: "novo", phone: "", company: "Cliente X" }, "whatsapp")).reason, "sem_destino");
});

Deno.test("supressão tem precedência sobre exclusão e Receita", async () => {
  const { db } = companyDb({ suppressed: true, excluded: true, situacao: "BAIXADA" });
  assertEquals((await checkRecipient(db, { status: "novo", phone: "55119", company: "X", company_id: "co1" }, "whatsapp")).reason, "suprimido");
});

Deno.test("falha ao conferir a exclusão não libera o envio", async () => {
  const db = { rpc: async (name: string) => name === "is_excluded_company" ? { data: null, error: { message: "rede" } } : { data: false, error: null } } as unknown as SupabaseClient;
  let msg = "";
  try { await checkRecipient(db, { status: "novo", phone: "55119", company: "X" }, "whatsapp"); } catch (e) { msg = (e as Error).message; }
  assertEquals(msg.includes("lista de exclusão"), true);
});

Deno.test("destinatário de CSV sem contato só com base legal consentimento ou cliente na campanha", () => {
  assertEquals(csvRecipientBlock({}), "csv_sem_base_legal");
  assertEquals(csvRecipientBlock({ settings: { legal_basis: "legitimo_interesse" } }), "csv_sem_base_legal");
  assertEquals(csvRecipientBlock({ settings: { legal_basis: "consentimento" } }), null);
  assertEquals(csvRecipientBlock({ legal_basis: "Cliente" }), null);
  assertEquals(csvRecipientBlock({ column_mapping: { _legal_basis: "consentimento" } }), null);
  assertEquals(campaignLegalBasis(null), "");
  assertEquals(BLOCK_LABEL.csv_sem_base_legal.includes("base legal"), true);
});

Deno.test("isAmbiguousOptOut: respostas curtas que a regra não suprime", () => {
  for (const t of ["não", "Nao", "não.", "para", "Chega!", "não obrigado", "Não, obrigada", "agora não", "nao agora", "não precisa", "dispenso", "não, tudo bem"]) {
    assertEquals(isAmbiguousOptOut(t), true, t);
    assertEquals(detectOptOut(t), false, t);
  }
});

Deno.test("isAmbiguousOptOut: frase explícita, pergunta e conversa comum não são ambíguas", () => {
  for (const t of ["pare", "sair", "não quero", "para de me mandar", "não tenho interesse"]) assertEquals(isAmbiguousOptOut(t), false, t);
  for (const t of ["não?", "para quando?", "", "   ", "Não sei se entendi, pode me explicar melhor o preço?", "Bom dia, tudo bem"]) {
    assertEquals(isAmbiguousOptOut(t), false, t);
  }
});

Deno.test("numero_pausado é barreira do número: espera até amanhã e tem rótulo", () => {
  assertEquals(isNumberDeferReason("numero_pausado"), true);
  assertEquals(isNumberDeferReason("teto_diario"), true);
  assertEquals(isNumberDeferReason("fora_da_janela"), true);
  assertEquals(isNumberDeferReason("optout"), false);
  assertEquals(defersToNextDay("numero_pausado"), true);
  assertEquals(defersToNextDay("fora_da_janela"), false);
  assertEquals(RESERVATION_LABEL.numero_pausado.includes("despause em Instâncias"), true);
});
