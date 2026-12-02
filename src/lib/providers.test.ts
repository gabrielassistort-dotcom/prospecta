import { describe, expect, it } from "vitest";
import { PROVIDERS, SEARCH_SOURCES, movePriority, phoneWaterfall, sourceLabel, sourcesFor, type ProviderConnection } from "./providers";

const conn = (provider: ProviderConnection["provider"], over: Partial<ProviderConnection> = {}): ProviderConnection => ({
  provider, enabled: true, status: "connected", key_hint: "abcd", account_info: {},
  phone_priority: null, last_tested_at: null, last_error: null, ...over,
});

describe("phoneWaterfall", () => {
  it("ordena por prioridade e ignora quem não acha telefone", () => {
    const list = [conn("pdl", { phone_priority: 3 }), conn("crustdata", { phone_priority: 1 }), conn("lusha", { phone_priority: 2 }), conn("apify")];
    // Apify só descobre; o telefone dele vem da bio, que é sempre o passo 0 grátis.
    expect(phoneWaterfall(list).map((c) => c.provider)).toEqual(["crustdata", "lusha", "pdl"]);
  });

  it("deixa de fora o provedor desligado ou com erro", () => {
    const list = [conn("crustdata", { enabled: false, phone_priority: 1 }), conn("lusha", { status: "error", phone_priority: 2 }), conn("pdl", { phone_priority: 3 })];
    expect(phoneWaterfall(list).map((c) => c.provider)).toEqual(["pdl"]);
  });
});

describe("movePriority", () => {
  it("troca a posição com o vizinho sem mexer no array original", () => {
    const order = ["crustdata", "lusha", "pdl"] as const;
    const next = movePriority([...order], "pdl", -1);
    expect(next).toEqual(["crustdata", "pdl", "lusha"]);
    expect(order).toEqual(["crustdata", "lusha", "pdl"]);
  });

  it("devolve a mesma ordem quando já está na ponta", () => {
    const order = ["crustdata", "pdl"] as ("crustdata" | "pdl")[];
    expect(movePriority(order, "crustdata", -1)).toBe(order);
  });
});

describe("sourceLabel", () => {
  it("Apollo voltou como fonte e a combinação antiga continua legível", () => {
    expect(sourceLabel("apollo")).toBe("Apollo");
    expect(sourceLabel("apollo_firecrawl")).toBe("Apollo + Firecrawl (descontinuado)");
    expect(sourceLabel("facebook_groups")).toBe("Grupos de Facebook");
    expect(sourceLabel("tavily")).toBe("Busca na web (Tavily)");
  });
});

describe("catálogo", () => {
  it("Resend é canal de e-mail e não entra na cascata de telefone", () => {
    expect(PROVIDERS.find((p) => p.id === "resend")?.roles).toEqual(["email"]);
    const list = [conn("resend", { phone_priority: 1 }), conn("apollo", { phone_priority: 2 }), conn("pdl", { phone_priority: 3 })];
    expect(phoneWaterfall(list).map((c) => c.provider)).toEqual(["pdl"]);
  });

  it("toda fonte aponta para um provedor do catálogo ou para o Firecrawl", () => {
    for (const s of SEARCH_SOURCES) {
      expect(s.provider === "firecrawl" || PROVIDERS.some((p) => p.id === s.provider)).toBe(true);
      expect(s.audience.length).toBeGreaterThan(0);
    }
  });

  it("separa as fontes por público", () => {
    const b2c = sourcesFor("b2c").map((s) => s.value);
    const b2b = sourcesFor("b2b").map((s) => s.value);
    expect(b2c).toEqual(expect.arrayContaining(["instagram", "facebook_groups", "twitter", "tiktok", "tavily", "google_maps", "pdl_search", "linkedin"]));
    expect(b2c).not.toContain("apollo");
    expect(b2b).toEqual(expect.arrayContaining(["linkedin", "apollo", "crustdata", "google_maps", "firecrawl", "firecrawl_site"]));
    expect(b2b).not.toContain("tiktok");
  });

  it("fontes de intenção do Instagram são B2C e do Apify", () => {
    for (const v of ["instagram_comments", "instagram_followers"]) {
      const s = SEARCH_SOURCES.find((x) => x.value === v);
      expect(s?.provider).toBe("apify");
      expect(s?.audience).toEqual(["b2c"]);
    }
    expect(sourceLabel("instagram_comments")).toBe("Comentaram no post");
  });

  it("a Vibe Prospecting saiu: não é provedor nem fonte de busca, mas o histórico mantém o nome", () => {
    expect(PROVIDERS.some((p) => (p.id as string) === "vibe")).toBe(false);
    expect(SEARCH_SOURCES.some((s) => s.value === "vibe")).toBe(false);
    expect(sourceLabel("vibe")).toBe("Vibe Prospecting (descontinuada)");
  });
});
