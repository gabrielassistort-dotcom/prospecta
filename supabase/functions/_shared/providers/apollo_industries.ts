// Ids de setor do Apollo (organization_industry_tag_ids), lidos da própria API em 21/10/2026
// (organizations/enrich em empresas brasileiras de cada setor). Setor que não está aqui segue por palavra-chave.
export const APOLLO_INDUSTRY_TAGS: Record<string, string> = {
  "law practice": "5567ce1f7369644d391c0000",
  "restaurants": "5567e0e0736964198de70700",
  "hospitality": "5567ce9d7369643bc19c0000",
  "hospital & health care": "5567cdde73696439812c0000",
  "medical practice": "5567d0467369645dbc200000",
  "health, wellness & fitness": "5567cddb7369644d250c0000",
  "real estate": "5567cd477369645401010000",
  "cosmetics": "5567e1ae73696423dc040000",
  "pharmaceuticals": "5567e0eb73696410e4bd1200",
  "retail": "5567ced173696450cb580000",
  "information technology & services": "5567cd4773696439b10b0000",
  "marketing & advertising": "5567cd467369644d39040000",
  "financial services": "5567cdd67369643e64020000",
  "education management": "5567ce9e736964540d540000",
  "civil engineering": "5567e13a73696418756e0200",
  "management consulting": "5567cdd47369643dbf260000",
  "insurance": "5567cdd973696453d93f0000",
  "package/freight delivery": "5567e8bb7369641a658f0000",
};

// Como o setor costuma chegar (português ou inglês) → nome do setor no Apollo.
const ALIASES: Array<[RegExp, string]> = [
  [/\b(legal|law|advoca|advogad|juridic)/, "law practice"],
  [/\b(restaurant|gastronom|food)/, "restaurants"],
  [/\b(hotel|hospitality|pousada|resort|hostel|hospedagem|turism)/, "hospitality"],
  [/\b(hospital|clinic|clinica|saude|health care)/, "hospital & health care"],
  [/\b(medical practice|medic|consultorio)/, "medical practice"],
  [/\b(fitness|academia|wellness|bem-estar|bem estar)/, "health, wellness & fitness"],
  [/\b(real estate|imobil|imove)/, "real estate"],
  [/\b(cosmetic|beauty|beleza|estetica|salao)/, "cosmetics"],
  [/\b(pharma|farmac|farmaceut)/, "pharmaceuticals"],
  [/\b(retail|varejo|loja|e-?commerce)/, "retail"],
  [/\b(software|saas|tecnologia|technology|\bti\b|informatica)/, "information technology & services"],
  [/\b(marketing|advertising|publicidade|agencia)/, "marketing & advertising"],
  [/\b(financ|banco|fintech|credito)/, "financial services"],
  [/\b(educa|ensino|escola|faculdade|curso)/, "education management"],
  [/\b(construc|construtora|engenharia civil|civil engineering|obra)/, "civil engineering"],
  [/\b(consult)/, "management consulting"],
  [/\b(insurance|seguro|seguradora)/, "insurance"],
  [/\b(logistic|frete|freight|transportadora|entrega)/, "package/freight delivery"],
];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/** Setores digitados → ids do Apollo (sem repetir). O que não casar fica só na palavra-chave. */
export function apolloIndustryIds(industries: readonly unknown[] | null | undefined): string[] {
  const ids = new Set<string>();
  for (const raw of industries || []) {
    const s = norm(String(raw ?? ""));
    if (!s) continue;
    const direct = APOLLO_INDUSTRY_TAGS[s];
    if (direct) { ids.add(direct); continue; }
    for (const [re, name] of ALIASES) if (re.test(s)) { ids.add(APOLLO_INDUSTRY_TAGS[name]); break; }
  }
  return [...ids];
}
