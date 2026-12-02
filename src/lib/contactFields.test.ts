import { describe, expect, it } from "vitest";
import {
  LEAD_STATUSES, SELECTABLE_LEAD_STATUSES, buildContactsCsv, chunk, contactExtras, costPer, csvCell, csvFileName,
  defaultOwnerFilter, formatHours, formatPct, formatUsd, funnelSourceRows, instagramUrl, isAwaitingReply,
  blocksMassCampaign, normalizePhoneBr, otherCustomFields, parseDecisores, ownerClause, parseDiscoveryContext, parseFunnelStats, parseSourceReports, reportDropped, reportPhone,
  parseSuppressionInput, parseSuppressionList, ratePct, safeUrl, sanitizeSearchTerm, statusLabel, statusPill, sumEnrichResults,
  summarizeContacts, summarizeProviderUsage, type ContactLike,
} from "./contactFields";

const contact = (over: Partial<ContactLike> = {}): ContactLike => ({
  name: "Ana Souza", phone: "+55 11 99999-0000", company: "Acme", city: "São Paulo",
  status: "novo", score: 70, tags: ["vip"], source: "linkedin",
  custom_fields: { email: "ana@acme.com", title: "CEO", linkedin: "https://linkedin.com/in/ana" },
  created_at: "2026-10-20T12:00:00Z", ...over,
});

describe("csvCell", () => {
  it("escapa aspas e mantém telefone com +", () => {
    expect(csvCell('diz "oi"')).toBe('"diz ""oi"""');
    expect(csvCell("+55 11 99999-0000")).toBe('"+55 11 99999-0000"');
  });

  it("neutraliza fórmula de planilha", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("-cmd")).toBe(`"'-cmd"`);
    expect(csvCell(null)).toBe('""');
  });
});

describe("buildContactsCsv", () => {
  it("tira e-mail e cargo de custom_fields e usa o rótulo da fonte", () => {
    const csv = buildContactsCsv([contact()], (s) => s.toUpperCase());
    const [header, row] = csv.split("\n");
    expect(header.startsWith('"nome","telefone","email"')).toBe(true);
    expect(row).toContain('"ana@acme.com"');
    expect(row).toContain('"CEO"');
    expect(row).toContain('"LINKEDIN"');
    expect(row).toContain('"Novo"');
    expect(row).toContain('"2026-10-20"');
  });

  it("aguenta custom_fields vazio ou nulo", () => {
    const csv = buildContactsCsv([contact({ custom_fields: null, tags: null, company: null })]);
    expect(csv.split("\n")).toHaveLength(2);
  });
});

describe("contactExtras e otherCustomFields", () => {
  it("lê linkedin_url antigo e separa os campos que sobram", () => {
    const c = contact({ custom_fields: { linkedin_url: "x", segmento: "varejo", vazio: "", email: "a@b.c" } });
    expect(contactExtras(c).linkedin).toBe("x");
    expect(otherCustomFields(c)).toEqual([["segmento", "varejo"]]);
  });
});

describe("parseSourceReports", () => {
  it("aceita só itens com fonte e normaliza erro vazio", () => {
    expect(parseSourceReports([
      { source: "apollo", found: 3, error: null },
      { source: "pdl_search", found: "0", error: "Chave inválida" },
      { found: 1 },
      { source: "tavily", found: 2, error: "  " },
    ])).toEqual([
      { source: "apollo", found: 3, error: null, excluded: 0, icpRemoved: 0, alreadySeen: 0, phoneLookups: 0, phoneFound: 0, phoneMissing: 0, phoneNote: null, emailNote: null },
      { source: "pdl_search", found: 0, error: "Chave inválida", excluded: 0, icpRemoved: 0, alreadySeen: 0, phoneLookups: 0, phoneFound: 0, phoneMissing: 0, phoneNote: null, emailNote: null },
      { source: "tavily", found: 2, error: null, excluded: 0, icpRemoved: 0, alreadySeen: 0, phoneLookups: 0, phoneFound: 0, phoneMissing: 0, phoneNote: null, emailNote: null },
    ]);
    const [r] = parseSourceReports([{ source: "google_maps", found: 20, error: null, excluded: 1, icp_removed: 5, already_seen: 12 }]);
    expect(reportDropped(r)).toBe("1 excluído (cliente/concorrente) · 5 fora do perfil · 12 já vistos");
    expect(parseSourceReports(null)).toEqual([]);
    expect(parseSourceReports({ a: 1 })).toEqual([]);
  });

  it("mostra o que a cascata de telefone fez e por que não achou", () => {
    const [r] = parseSourceReports([{ source: "crustdata", found: 10, error: null, phone_lookups: 10, phone_found: 0, phone_missing: 10, phone_note: "crustdata: Sem créditos no provedor." }]);
    expect(reportPhone(r)).toBe("Telefone: 0 achados em 10 consultas");
    expect(reportDropped(r)).toBe("10 sem o telefone/e-mail exigido");
    expect(r.phoneNote).toBe("crustdata: Sem créditos no provedor.");
    expect(reportPhone(parseSourceReports([{ source: "x", found: 1, error: null }])[0])).toBe("");
  });
});

describe("summarizeContacts", () => {
  it("conta semana, dias, fontes, status e percentuais", () => {
    const now = new Date("2026-10-21T15:00:00");
    const rows = [
      { source: "linkedin", status: "novo", score: 80, phone: "+5511999990000", email: "a@b.c", created_at: "2026-10-21T10:00:00" },
      { source: "linkedin", status: "qualificado", score: 40, phone: "", email: null, created_at: "2026-10-20T10:00:00" },
      { source: "instagram", status: "disparado", score: 0, phone: "123", email: "", created_at: "2026-09-01T10:00:00" },
    ];
    const s = summarizeContacts(rows, now);
    expect(s.total).toBe(3);
    expect(s.newThisWeek).toBe(2);
    expect(s.avgScore).toBe(40);
    expect(s.phonePct).toBe(33);
    expect(s.emailPct).toBe(33);
    expect(s.byDay).toHaveLength(14);
    expect(s.byDay[13]).toMatchObject({ day: "2026-10-21", total: 1 });
    expect(s.bySource[0]).toEqual({ source: "linkedin", total: 2 });
    expect(s.byStatus.map((x) => x.status)).toEqual([
      "novo", "contatado", "respondeu", "qualificado", "reuniao", "venda", "perdido", "optout", "disparado",
    ]);
  });

  it("base vazia não divide por zero", () => {
    const s = summarizeContacts([], new Date());
    expect(s.avgScore).toBe(0);
    expect(s.phonePct).toBe(0);
  });
});

describe("utilitários", () => {
  it("chunk divide em lotes de 25", () => {
    const ids = Array.from({ length: 60 }, (_, i) => String(i));
    expect(chunk(ids, 25).map((c) => c.length)).toEqual([25, 25, 10]);
  });

  it("safeUrl recusa javascript: e completa https", () => {
    expect(safeUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeUrl("acme.com.br")).toBe("https://acme.com.br/");
    expect(instagramUrl("@ana")).toBe("https://instagram.com/ana");
  });

  it("sanitizeSearchTerm tira o que quebra o filtro or", () => {
    expect(sanitizeSearchTerm("ana, (souza)*")).toBe("ana souza");
  });

  it("statusLabel cobre os oito e traduz os antigos", () => {
    expect(statusLabel("contatado")).toBe("Contatado");
    expect(statusLabel("reuniao")).toBe("Reunião/visita");
    expect(statusLabel("optout")).toBe("Opt-out");
    expect(statusLabel("descartado")).toBe("Perdido");
    expect(statusLabel("x")).toBe("x");
  });

  it("csvFileName gera nome sem acento", () => {
    expect(csvFileName("Lista São Paulo", new Date("2026-10-21T00:00:00Z"))).toBe("lista-sao-paulo_2026-10-21.csv");
  });

  it("sumEnrichResults soma telefones e e-mails achados", () => {
    expect(sumEnrichResults({ success: true, results: [
      { id: "1", phone_found: true, email_found: false, sources: [] },
      { id: "2", phone_found: false, email_found: true, sources: [] },
    ] })).toEqual({ processed: 2, phones: 1, emails: 1 });
    expect(sumEnrichResults(null)).toEqual({ processed: 0, phones: 0, emails: 0 });
  });
});

describe("status único do lead", () => {
  it("tem os oito do banco, na ordem do funil", () => {
    expect(LEAD_STATUSES.map((s) => s.value)).toEqual([
      "novo", "contatado", "respondeu", "qualificado", "reuniao", "venda", "perdido", "optout",
    ]);
  });

  it("opt-out não é escolhível à mão e é o único em coral", () => {
    expect(SELECTABLE_LEAD_STATUSES.some((s) => s.value === "optout")).toBe(false);
    expect(SELECTABLE_LEAD_STATUSES).toHaveLength(7);
    const coral = LEAD_STATUSES.filter((s) => /danger|destructive|coral/.test(`${s.pill} ${s.dot}`));
    expect(coral.map((s) => s.value)).toEqual(["optout"]);
    expect(statusPill("inexistente")).toContain("pill");
  });
});

describe("funil por contato", () => {
  const stats = parseFunnelStats({
    totals: { contacts: 10, contacted: "8", replied: 4, meetings: 2, sales: 1, optouts: 1, cost_usd: 3.5 },
    by_source: [
      { source: "apollo", contacts: 6, contacted: 5, replied: 2, meetings: 1, sales: 0, optouts: 0, median_reply_hours: 3.2, cost_usd: 2 },
      { source: "", contacts: 4, contacted: 0, replied: 0, meetings: 0, sales: 0, optouts: 1, median_reply_hours: null, cost_usd: 0 },
    ],
    by_channel: [{ channel: "whatsapp", contacted: 7, replied: 3 }],
    unattributed_cost_usd: "1.25",
  });

  it("lê o jsonb e preenche fonte vazia como manual", () => {
    expect(stats.totals.contacted).toBe(8);
    expect(stats.bySource[1].source).toBe("manual");
    expect(stats.bySource[1].median_reply_hours).toBeNull();
    expect(stats.byChannel[0]).toEqual({ channel: "whatsapp", contacted: 7, replied: 3 });
    expect(parseFunnelStats(null).bySource).toEqual([]);
    expect(stats.unattributedCostUsd).toBe(1.25);
    expect(parseFunnelStats(null).unattributedCostUsd).toBe(0);
  });

  it("by_opener: lê variante/enviadas/responderam e vira [] quando ausente ou malformado", () => {
    expect(stats.byOpener).toEqual([]);
    expect(parseFunnelStats({ by_opener: "x" } as never).byOpener).toEqual([]);
    const withOpener = parseFunnelStats({
      by_opener: [{ variant: "gatilho", sent: "10", replied: 3 }, { variant: "", sent: 4 }, null],
    } as never);
    expect(withOpener.byOpener).toEqual([
      { variant: "gatilho", sent: 10, replied: 3 },
      { variant: "sem variante", sent: 4, replied: 0 },
      { variant: "sem variante", sent: 0, replied: 0 },
    ]);
  });

  it("taxa de resposta é respondeu ÷ abordado, e sem base vira null", () => {
    const [apollo, manual] = funnelSourceRows(stats, { apollo: 4 });
    expect(apollo.replyRate).toBe(40);
    expect(apollo.meetingRate).toBe(20);
    expect(manual.replyRate).toBeNull();
  });

  it("custo por etapa divide o custo da fonte pela etapa", () => {
    const [apollo, manual] = funnelSourceRows(stats, { apollo: 4 });
    expect(apollo.costPerPhone).toBe(0.5);
    expect(apollo.costPerConversation).toBe(1);
    expect(apollo.costPerMeeting).toBe(2);
    expect(manual.costPerPhone).toBeNull();
  });

  it("ratePct e costPer não dividem por zero", () => {
    expect(ratePct(1, 3)).toBe(33.3);
    expect(ratePct(1, 0)).toBeNull();
    expect(costPer(2, 0)).toBeNull();
    expect(costPer(0, 5)).toBeNull();
  });

  it("formata dinheiro, percentual e horas", () => {
    expect(formatUsd(1.234)).toBe("US$ 1,23");
    expect(formatUsd(0.0042)).toBe("US$ 0,0042");
    expect(formatUsd(null)).toBe("-");
    expect(formatPct(33.3)).toBe("33,3%");
    expect(formatPct(null)).toBe("-");
    expect(formatHours(0.25)).toBe("15 min");
    expect(formatHours(3.2)).toBe("3,2 h");
    expect(formatHours(72)).toBe("3 d");
  });
});

describe("summarizeProviderUsage", () => {
  it("soma por provedor e operação, do mais caro para o mais barato", () => {
    const s = summarizeProviderUsage([
      { provider: "apollo", operation: "search", units: 10, hits: 8, est_usd: "0.50" },
      { provider: "apollo", operation: "search", units: 5, hits: 5, est_usd: 0.25 },
      { provider: "apollo", operation: "enrich", units: 1, hits: 1, est_usd: 1 },
      { provider: "tavily", operation: "search", units: 1, hits: 0, est_usd: 0.01 },
    ]);
    expect(s.totalUsd).toBeCloseTo(1.76);
    expect(s.byProvider.map((p) => p.provider)).toEqual(["apollo", "tavily"]);
    expect(s.byProvider[0].operations[0]).toMatchObject({ operation: "enrich", costUsd: 1 });
    expect(s.byProvider[0].operations[1]).toMatchObject({ operation: "search", calls: 2, units: 15, hits: 13, costUsd: 0.75 });
    expect(summarizeProviderUsage([]).totalUsd).toBe(0);
  });
});

describe("aguardando resposta", () => {
  it("só quando a última entrada é depois da última saída", () => {
    expect(isAwaitingReply({ last_inbound_at: "2026-10-21T10:00:00Z", last_outbound_at: null })).toBe(true);
    expect(isAwaitingReply({ last_inbound_at: "2026-10-21T10:00:00Z", last_outbound_at: "2026-10-21T09:00:00Z" })).toBe(true);
    expect(isAwaitingReply({ last_inbound_at: "2026-10-21T10:00:00Z", last_outbound_at: "2026-10-21T11:00:00Z" })).toBe(false);
    expect(isAwaitingReply({ last_inbound_at: null, last_outbound_at: "2026-10-21T11:00:00Z" })).toBe(false);
  });
});

describe("dono do lead", () => {
  it("traduz o filtro para a cláusula do banco", () => {
    expect(ownerClause("all", "u1")).toBeNull();
    expect(ownerClause("none", "u1")).toEqual({ kind: "null" });
    expect(ownerClause("mine", "u1")).toEqual({ kind: "eq", id: "u1" });
    expect(ownerClause("abc", "u1")).toEqual({ kind: "eq", id: "abc" });
    // sem usuário, "meus leads" não pode virar "todos"
    expect(ownerClause("mine", null)).toMatchObject({ kind: "eq" });
  });

  it("não admin começa em meus leads", () => {
    expect(defaultOwnerFilter("user")).toBe("mine");
    expect(defaultOwnerFilter("admin")).toBe("all");
    expect(defaultOwnerFilter(null)).toBe("all");
  });
});

describe("LGPD", () => {
  it("normaliza telefone como o banco e valida e-mail", () => {
    expect(normalizePhoneBr("(11) 99999-0000")).toBe("5511999990000");
    expect(normalizePhoneBr("+55 11 99999-0000")).toBe("5511999990000");
    expect(normalizePhoneBr("0055 11 3333-4444")).toBe("551133334444");
    expect(parseSuppressionInput(" Ana@Acme.COM ")).toEqual({ ok: true, kind: "email", email: "ana@acme.com" });
    expect(parseSuppressionInput("ana@acme")).toMatchObject({ ok: false });
    expect(parseSuppressionInput("123")).toMatchObject({ ok: false });
    expect(parseSuppressionInput("")).toMatchObject({ ok: false });
    expect(parseSuppressionInput("11 99999-0000")).toEqual({ ok: true, kind: "phone", phone: "5511999990000" });
  });

  it("lê a lista de supressão de um CSV com cabeçalho, nome e data", () => {
    const csv = 'nome;telefone;email;data\n"Ana";(11) 99999-0000;Ana@Acme.com;21/10/2026\nBeto,+55 11 99999-0000,beto@acme\n9999-0000\tcarla@beta.io';
    expect(parseSuppressionList(csv)).toEqual({
      phones: ["5511999990000"],
      emails: ["ana@acme.com", "carla@beta.io"],
      invalid: ["beto@acme", "9999-0000"],
    });
  });

  it("lê o contexto da descoberta e recusa link perigoso", () => {
    const ctx = parseDiscoveryContext({ discovery_context: { source: "facebook_group", excerpt: "procuro clínica", url: "javascript:alert(1)", group: "Moradores" } });
    expect(ctx).toMatchObject({ source: "facebook_group", excerpt: "procuro clínica", where: "Moradores" });
    expect(ctx?.url).toBeUndefined();
    expect(parseDiscoveryContext({ discovery_context: "post sobre X" })?.excerpt).toBe("post sobre X");
    expect(parseDiscoveryContext({})).toBeNull();
    expect(otherCustomFields(contact({ custom_fields: { discovery_context: { a: 1 } } }))).toEqual([]);
  });
});

describe("público e decisores", () => {
  it("B2C sem consentimento não entra em campanha em massa", () => {
    expect(blocksMassCampaign("b2c", "legitimo_interesse")).toBe(true);
    expect(blocksMassCampaign("b2c", "consentimento")).toBe(false);
    expect(blocksMassCampaign("b2b", null)).toBe(false);
    expect(blocksMassCampaign(null, null)).toBe(false);
  });

  it("lê os sócios da Receita e ignora lixo", () => {
    expect(parseDecisores({ decisores: [{ nome: " Ana Lima ", qualificacao: "Sócia-Administradora" }, { nome: "" }, "x", { qualificacao: 1 }] }))
      .toEqual([{ nome: "Ana Lima", qualificacao: "Sócia-Administradora" }]);
    expect(parseDecisores({ decisores: "Ana" })).toEqual([]);
    expect(parseDecisores(null)).toEqual([]);
  });
});
