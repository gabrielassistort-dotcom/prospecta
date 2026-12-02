// Quem é "número oficial" (API oficial do WhatsApp, Cloud API da Meta): o número ligado direto na Meta
// (provider_type 'official') e o número ligado pela Zernio (provider_type 'zernio'). Os dois seguem as regras da
// Meta: fora da janela de 24 h depois da última mensagem da pessoa, só modelo aprovado. Por isso a abordagem 1 a 1,
// o fluxo e o follow-up (texto livre no primeiro contato) escolhem só número da Evolution.
export const OFFICIAL_PROVIDERS = ["official", "zernio"] as const;
export type OfficialProvider = (typeof OFFICIAL_PROVIDERS)[number];

export const isOfficialProvider = (providerType: unknown): providerType is OfficialProvider =>
  (OFFICIAL_PROVIDERS as readonly string[]).includes(String(providerType));

// Nas consultas, o filtro "só Evolution" é .neq("provider_type", "official").neq("provider_type", "zernio").
