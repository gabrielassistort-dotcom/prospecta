import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, Copy, Trash2, UserPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toastErro } from "@/lib/erros";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";

type AppRole = "admin" | "user";

interface Invite {
  id: string;
  email: string;
  role: AppRole;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  token: string;
}

// Convites pendentes (ainda não aceitos). Só admin lê e grava (RLS).
function usePendingInvites() {
  return useQuery({
    queryKey: ["admin-invites"],
    queryFn: async (): Promise<Invite[]> => {
      const { data, error } = await supabase
        .from("invites")
        .select("id, email, role, created_at, expires_at, accepted_at, token")
        .is("accepted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Invite[];
    },
  });
}

// Link que o convidado abre: o formulário de cadastro aparece e o banco confere o convite pelo e-mail E pelo
// token do link (R9). Sem o token, saber o e-mail convidado não basta para entrar.
const inviteLink = (origin: string, token: string) => `${origin}/auth?convite=${encodeURIComponent(token)}`;

const validDate = (v: string | null | undefined) => !!v && !Number.isNaN(Date.parse(v));
const isExpired = (inv: Invite) => validDate(inv.expires_at) && new Date(inv.expires_at).getTime() < Date.now();

interface Props {
  /** Dentro do assistente: sem o cartão em volta, só o formulário e a lista. */
  compact?: boolean;
}

// Convidar por e-mail com papel. A pessoa abre o link do convite, cria a senha com o mesmo e-mail e entra direto.
export default function InvitesCard({ compact = false }: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: invites, isLoading } = usePendingInvites();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("user");

  const create = useMutation({
    mutationFn: async () => {
      const clean = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error("Digite um e-mail válido.");
      const { error } = await supabase.from("invites").insert({ email: clean, role, created_by: user?.id ?? null });
      if (error) {
        if (/invites_pending_email_uq|duplicate/i.test(error.message)) throw new Error("Já existe um convite pendente para este e-mail.");
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-invites"] });
      setEmail("");
      toast.success("Convite criado. Copie o link e mande para a pessoa.");
    },
    onError: (err: Error) => toastErro("criar o convite", err),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("invites").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-invites"] });
      toast.success("Convite revogado.");
    },
    onError: (err) => toastErro("revogar o convite", err),
  });

  const copyLink = async (inv: Invite) => {
    const link = inviteLink(window.location.origin, inv.token);
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copiado. Mande só para " + inv.email + ".");
    } catch {
      toast.error("Não consegui copiar. O link é " + link);
    }
  };

  const body = (
    <div className="space-y-4">
      <form
        className="grid grid-cols-1 md:grid-cols-[1fr_160px_auto] gap-2 items-end"
        onSubmit={(e) => { e.preventDefault(); create.mutate(); }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="invite-email">E-mail</Label>
          <Input id="invite-email" type="email" placeholder="pessoa@empresa.com.br" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invite-role">Papel</Label>
          <Select value={role} onValueChange={(v) => setRole(v as AppRole)}>
            <SelectTrigger id="invite-role"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="user">Usuário</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={create.isPending} variant={email.trim() ? "default" : "outline"} className="gap-2">
          {create.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
          Convidar
        </Button>
      </form>

      {isLoading ? (
        <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : invites && invites.length > 0 ? (
        <div className="rounded-xl border border-[var(--via-navy-08)] overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>E-mail</TableHead>
                <TableHead className="w-[110px]">Papel</TableHead>
                <TableHead className="w-[140px]">Vence em</TableHead>
                <TableHead className="w-[200px] text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.map((inv) => (
                <TableRow key={inv.id} className="row-wash">
                  <TableCell className="text-sm text-foreground">{inv.email}</TableCell>
                  <TableCell><span className="pill pill--soft text-muted-foreground">{inv.role === "admin" ? "admin" : "usuário"}</span></TableCell>
                  <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                    {isExpired(inv) ? <span className="text-destructive">vencido</span> : validDate(inv.expires_at) ? format(new Date(inv.expires_at), "dd/MM/yyyy", { locale: ptBR }) : "7 dias"}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => copyLink(inv)} aria-label={`Copiar link do convite de ${inv.email}`}>
                        <Copy className="w-3.5 h-3.5" /> Copiar link
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => revoke.mutate(inv.id)} disabled={revoke.isPending} aria-label={`Revogar convite de ${inv.email}`}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum convite pendente.</p>
      )}
    </div>
  );

  if (compact) return body;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <UserPlus className="w-4 h-4" /> Convidar
        </CardTitle>
        <CardDescription>
          Cada convite tem um link próprio. A pessoa abre o link, cria a senha com o mesmo e-mail e entra com o papel escolhido. O convite vale 7 dias.
        </CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
