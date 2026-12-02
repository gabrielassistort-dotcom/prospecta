import { supabase } from "@/integrations/supabase/client";

// Para as chamadas de streaming (fetch direto na function): manda o token da sessão, não a chave pública.
// As functions conferem quem chama; a chave pública sozinha não passa.
export async function sessionToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
}
