import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";

type AppRole = "admin" | "user";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  role: AppRole | null;
  isAdmin: boolean;
  /** Logado, mas sem papel em user_roles. */
  noAccess: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  role: null,
  isAdmin: false,
  noAccess: false,
  loading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [noAccess, setNoAccess] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchRole = async (userId: string) => {
    const { data, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .maybeSingle();
    let found = data?.role as AppRole | undefined;
    // Sem papel: bootstrap_self() refaz o que o trigger de auth.users faria (primeiro acesso vira admin,
    // convite vale, cadastro aberto entra como user). No remix o trigger some e é ela que cria o papel.
    if (!error && !found) {
      const { data: boot } = await supabase.rpc("bootstrap_self");
      const bootRole = (boot as { role?: string } | null)?.role;
      if (bootRole === "admin" || bootRole === "user") found = bootRole;
    }
    // Ainda sem papel = acesso removido em Usuários (ou convite não aceito): o banco e as functions
    // já recusam tudo; a tela só diz por quê. Erro de leitura mantém o comportamento antigo.
    setNoAccess(!error && !found);
    setRole(found ?? "user");
  };

  useEffect(() => {
    // Set up listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, newSession) => {
        setSession(newSession);
        setUser(newSession?.user ?? null);
        if (newSession?.user) {
          // Use setTimeout to avoid Supabase client deadlock
          setTimeout(() => fetchRole(newSession.user.id), 0);
        } else {
          setRole(null);
          setNoAccess(false);
        }
        setLoading(false);
      }
    );

    // Then check existing session
    supabase.auth.getSession().then(({ data: { session: existing } }) => {
      setSession(existing);
      setUser(existing?.user ?? null);
      if (existing?.user) {
        fetchRole(existing.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setRole(null);
    setNoAccess(false);
  };

  return (
    <AuthContext.Provider value={{ user, session, role, isAdmin: role === "admin", noAccess, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
