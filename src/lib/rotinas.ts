import { supabase } from "@/integrations/supabase/client";

/**
 * Rotinas automáticas (follow-up, retomada de campanha, alertas de resposta, busca recorrente…).
 * No remix o banco nasce sem nenhuma: o admin liga pelo app (R3). ativar_rotinas grava a URL do projeto e a
 * chave do cron no cofre só se faltarem e agenda as 7; pode rodar de novo sem efeito colateral.
 */
export type RotinasStatus = { disponivel: boolean; agendadas: number; total: number };
export type RotinasResultado = { ok: boolean; reason?: string; scheduled?: string[] };

/**
 * URL do projeto no formato que o banco aceita (https://<ref>.supabase.co). No Lovable Cloud o VITE_SUPABASE_URL
 * dos projetos novos é https://c--<id>-prod.lovable.cloud, que ativar_rotinas recusa; o ref vale nos dois casos.
 */
function urlDoProjeto(): string {
  const ref = import.meta.env.VITE_SUPABASE_PROJECT_ID;
  return ref ? `https://${ref}.supabase.co` : import.meta.env.VITE_SUPABASE_URL;
}

export async function ativarRotinas(): Promise<RotinasResultado> {
  const { data, error } = await supabase.rpc("ativar_rotinas", { p_project_url: urlDoProjeto() });
  if (error) throw error;
  return (data ?? { ok: false }) as RotinasResultado;
}

export async function statusRotinas(): Promise<RotinasStatus> {
  const { data, error } = await supabase.rpc("rotinas_status");
  if (error) throw error;
  return (data ?? { disponivel: false, agendadas: 0, total: 7 }) as RotinasStatus;
}

/** O motivo do banco em português, com o que fazer. */
export function motivoRotinas(r: RotinasResultado): string {
  if (/pg_cron|pg_net/i.test(r.reason ?? "")) return "O agendador do banco não está ligado neste projeto. Peça ao suporte do Lovable Cloud para ativar pg_cron e pg_net.";
  if (/vault/i.test(r.reason ?? "")) return "O cofre do banco não está disponível neste projeto. Fale com o suporte do Lovable Cloud.";
  return "Tente de novo em Configurações › Geral.";
}
