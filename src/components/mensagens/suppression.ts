// Consulta da lista de supressão pela tela (leitura liberada para quem está logado).
import { supabase } from "@/integrations/supabase/client";
import { phoneVariants } from "./sendCompliance";

const CHUNK = 150; // 150 números x 2 variantes ficam abaixo do corte de 1.000 linhas do PostgREST

// Números da lista que estão na supressão (opt-out, bounce, bloqueio), já normalizados.
export async function fetchSuppressedPhones(phones: readonly string[]): Promise<Set<string>> {
  const variants = [...new Set(phones.flatMap((p) => phoneVariants(p)))];
  const found = new Set<string>();
  for (let i = 0; i < variants.length; i += CHUNK * 2) {
    const part = variants.slice(i, i + CHUNK * 2);
    const { data, error } = await supabase.from("suppression_list").select("phone").in("phone", part);
    if (error) throw new Error(`Não consegui conferir a lista de supressão: ${error.message}`);
    for (const row of data ?? []) if (row.phone) found.add(row.phone);
  }
  return found;
}
