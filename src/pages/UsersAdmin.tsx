import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Navigate } from "react-router-dom";
import { Users, Shield, ShieldCheck, ShieldOff, Loader2, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import PageHeader from "@/components/layout/PageHeader";
import InvitesCard from "@/components/settings/InvitesCard";
import { accessChangeBlocked, type AccessLevel } from "@/lib/userAccess";

interface UserWithRole {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
  role: AccessLevel;
}

function useUsersWithRoles() {
  return useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => {
      const { data: profiles, error: pErr } = await supabase
        .from("profiles")
        .select("id, email, full_name, avatar_url, created_at")
        .order("created_at", { ascending: true });

      if (pErr) throw pErr;

      const { data: roles, error: rErr } = await supabase
        .from("user_roles")
        .select("id, user_id, role");

      if (rErr) throw rErr;

      const roleMap = new Map(roles?.map((r) => [r.user_id, r.role as AccessLevel]));

      // Sem linha em user_roles = sem acesso (removido aqui ou convite não aceito).
      return (profiles || []).map((p) => ({ ...p, role: roleMap.get(p.id) ?? "none" }) as UserWithRole);
    },
  });
}

export default function UsersAdmin() {
  const { isAdmin, role, user } = useAuth();
  const queryClient = useQueryClient();
  const { data: users, isLoading } = useUsersWithRoles();
  const [search, setSearch] = useState("");

  const updateRole = useMutation({
    mutationFn: async ({ userId, newRole }: { userId: string; newRole: AccessLevel }) => {
      const blocked = accessChangeBlocked(users ?? [], userId, newRole, user?.id ?? null);
      if (blocked) throw new Error(blocked);
      const current = users?.find((u) => u.id === userId)?.role;
      const { error } =
        newRole === "none"
          ? await supabase.from("user_roles").delete().eq("user_id", userId)
          : current === "none"
            ? await supabase.from("user_roles").insert({ user_id: userId, role: newRole })
            : await supabase.from("user_roles").update({ role: newRole }).eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: (_d, { newRole }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(newRole === "none" ? "Acesso removido. A pessoa não entra mais no app." : "Permissão atualizada");
    },
    onError: (e: Error) => {
      toastErro("atualizar a permissão", e);
    },
  });

  // O papel chega depois da sessão: antes dele, não redireciona (um admin que abria /users direto era
  // mandado ao painel). Sem papel carregado, espera; com papel e sem admin, volta.
  if (role === null) {
    return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!isAdmin) return <Navigate to="/" replace />;

  const filtered = users?.filter((u) => {
    const q = search.toLowerCase();
    return (
      !q ||
      u.email?.toLowerCase().includes(q) ||
      u.full_name?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Administração"
        title="Usuários"
        description="Convide pessoas, mude o nível de acesso ou remova o acesso de quem saiu da equipe."
      />

      <InvitesCard />

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" /> Usuários cadastrados
          </CardTitle>
          <CardDescription><span className="font-mono tabular-nums">{users?.length ?? 0}</span> usuário(s) no sistema</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por nome ou e-mail..."
              aria-label="Buscar por nome ou e-mail..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--via-navy-08)] overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Usuário</TableHead>
                    <TableHead>E-mail</TableHead>
                    <TableHead>Cadastro</TableHead>
                    <TableHead className="w-[160px]">Permissão</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody data-via-mask>
                  {filtered?.map((u) => (
                    <TableRow key={u.id} className="row-wash">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="w-8 h-8">
                            <AvatarFallback className="bg-[var(--via-navy-06)] text-foreground text-[13px] font-medium">
                              {(u.full_name || u.email || "?").slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-sm font-medium text-foreground">
                            {u.full_name || "-"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{u.email}</TableCell>
                      <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                        {u.created_at && !Number.isNaN(Date.parse(u.created_at)) ? format(new Date(u.created_at), "dd/MM/yyyy", { locale: ptBR }) : "-"}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={u.role}
                          onValueChange={(val) =>
                            updateRole.mutate({ userId: u.id, newRole: val as AccessLevel })
                          }
                        >
                          <SelectTrigger className="h-8 text-xs" aria-label={`Permissão de ${u.full_name || u.email}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">
                              <div className="flex items-center gap-1.5">
                                <Shield className="w-3 h-3 text-foreground" /> Admin
                              </div>
                            </SelectItem>
                            <SelectItem value="user">
                              <div className="flex items-center gap-1.5">
                                <Users className="w-3 h-3 text-muted-foreground" /> Usuário
                              </div>
                            </SelectItem>
                            <SelectItem value="none">
                              <div className="flex items-center gap-1.5">
                                <ShieldOff className="w-3 h-3 text-muted-foreground" /> Sem acesso
                              </div>
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  ))}
                  {filtered?.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                        Nenhum usuário encontrado
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
