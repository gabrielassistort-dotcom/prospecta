// Pastas de listas: agrupam as listas levantadas por segmento (Hotéis, Pousadas, Construtoras...).
// Uma lista fica em no máximo uma pasta; sem pasta, aparece no grupo "Sem pasta".

export interface FolderLike { id: string; name: string }
export interface ListInFolder { id: string; name: string; folder_id?: string | null; contact_count?: number }

export interface FolderGroup<L extends ListInFolder> {
  /** null = listas sem pasta. */
  folder: FolderLike | null;
  lists: L[];
  contactCount: number;
}

export const NO_FOLDER_LABEL = "Sem pasta";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });

/** Pastas em ordem alfabética, cada uma com suas listas; "Sem pasta" por último. Pasta vazia também aparece. */
export function groupListsByFolder<L extends ListInFolder>(lists: readonly L[], folders: readonly FolderLike[]): FolderGroup<L>[] {
  const known = new Set(folders.map((f) => f.id));
  const total = (ls: L[]) => ls.reduce((n, l) => n + (l.contact_count || 0), 0);
  const groups: FolderGroup<L>[] = [...folders].sort(byName).map((folder) => {
    const own = lists.filter((l) => l.folder_id === folder.id);
    return { folder, lists: own, contactCount: total(own) };
  });
  // Lista apontando para pasta que não veio (apagada agora há pouco) conta como sem pasta.
  const loose = lists.filter((l) => !l.folder_id || !known.has(l.folder_id));
  if (loose.length || !groups.length) groups.push({ folder: null, lists: loose, contactCount: total(loose) });
  return groups;
}

/** Ids das listas de uma pasta, para filtrar contatos e exportação. */
export function listIdsOfFolder(lists: readonly ListInFolder[], folderId: string): string[] {
  return lists.filter((l) => l.folder_id === folderId).map((l) => l.id);
}

/** Nome de pasta pronto para gravar: sem espaço sobrando; vazio ou repetido (sem diferenciar caixa) é recusado. */
export function folderNameError(name: string, folders: readonly FolderLike[], ignoreId?: string): string | null {
  const clean = name.trim();
  if (!clean) return "Dê um nome para a pasta.";
  if (clean.length > 60) return "Use até 60 caracteres no nome da pasta.";
  const taken = folders.some((f) => f.id !== ignoreId && f.name.trim().toLowerCase() === clean.toLowerCase());
  return taken ? "Já existe uma pasta com esse nome." : null;
}

/* ── Pastas por setor ────────────────────────────────────────── */

// Pontos de partida para quem ainda não buscou nada. São só atalhos: o nome da pasta é livre.
// Empresas (B2B): o decisor é procurado dentro de um setor.
export const SECTOR_EXAMPLES_B2B: readonly string[] = [
  "Hotelaria", "Pousadas e resorts", "Construtoras", "Incorporadoras", "Arquitetura e interiores", "Imobiliárias",
  "Clínicas e consultórios", "Hospitais e laboratórios", "Restaurantes e bares", "Academias", "Salões e estética",
  "Escolas e cursos", "Indústrias", "Varejo e lojas", "E-commerce", "Tecnologia e software", "Agências de marketing",
  "Contabilidade", "Advocacia", "Logística e transporte", "Agronegócio", "Condomínios e administradoras",
  "Eventos e buffets", "Concessionárias e oficinas", "Pet shops e veterinárias", "Energia solar",
];

// Pessoas (B2C): o público é a própria pessoa, por profissão, momento de vida ou interesse.
export const SECTOR_EXAMPLES_B2C: readonly string[] = [
  "Dentistas", "Médicos", "Nutricionistas", "Psicólogos", "Fisioterapeutas", "Personal trainers", "Advogados autônomos",
  "Corretores de imóveis", "Arquitetos autônomos", "Engenheiros", "Professores", "Fotógrafos", "Influenciadores e criadores",
  "Noivas e noivos", "Gestantes e mães", "Donos de pets", "Quem está construindo ou reformando", "Quem procura imóvel",
  "Praticantes de esporte", "Estudantes e concurseiros", "Empreendedores iniciantes", "Moradores do bairro",
];

/** Todos os exemplos juntos (B2B e depois B2C). */
export const SECTOR_EXAMPLES: readonly string[] = [...SECTOR_EXAMPLES_B2B, ...SECTOR_EXAMPLES_B2C];

export type SuggestionGroup = "b2b" | "b2c";
export interface SectorSuggestion { name: string; group: SuggestionGroup }

/**
 * Sugestões de pasta: exemplos de Empresas (B2B) e de Pessoas (B2C), conforme o público ligado no workspace.
 * Sai o que já é pasta (sem diferenciar caixa).
 */
export function sectorSuggestions(
  folderNames: readonly string[], audiences: { b2b?: boolean; b2c?: boolean } = { b2b: true, b2c: true },
): SectorSuggestion[] {
  const taken = new Set(folderNames.map((n) => n.trim().toLocaleLowerCase("pt-BR")));
  const out: SectorSuggestion[] = [];
  const add = (name: string, group: SuggestionGroup) => {
    const key = name.toLocaleLowerCase("pt-BR");
    if (taken.has(key)) return;
    taken.add(key);
    out.push({ name, group });
  };
  if (audiences.b2b !== false) for (const s of SECTOR_EXAMPLES_B2B) add(s, "b2b");
  if (audiences.b2c !== false) for (const s of SECTOR_EXAMPLES_B2C) add(s, "b2c");
  return out;
}
