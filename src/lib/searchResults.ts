// Seleção e exclusão no resultado de uma busca (itens de lead_searches.result_data).

interface ResultLike { _contact_id?: unknown }

/** Chave estável do item: o contato gravado pela busca; sem ele (busca antiga), a posição no resultado. */
export function resultKey(item: ResultLike, index: number): string {
  return typeof item._contact_id === "string" && item._contact_id ? `c:${item._contact_id}` : `i:${index}`;
}

export function resultKeys(results: readonly ResultLike[]): string[] {
  return results.map(resultKey);
}

/** Separa o que fica no resultado e os contatos (da base) que saem junto com os itens excluídos. */
export function splitResults<T extends ResultLike>(
  results: readonly T[], selected: ReadonlySet<string>,
): { keep: T[]; removed: number; contactIds: string[] } {
  const keep: T[] = [];
  const contactIds = new Set<string>();
  results.forEach((item, index) => {
    if (!selected.has(resultKey(item, index))) { keep.push(item); return; }
    if (typeof item._contact_id === "string" && item._contact_id) contactIds.add(item._contact_id);
  });
  return { keep, removed: results.length - keep.length, contactIds: [...contactIds] };
}
