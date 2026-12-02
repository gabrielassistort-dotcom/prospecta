// Acesso na tela Usuários: "none" = sem linha em user_roles (a RLS e as functions recusam tudo).
export type AccessLevel = "admin" | "user" | "none";

export interface AccessRow { id: string; role: AccessLevel }

// Por que a troca não pode ser feita, ou null quando pode. O app nunca fica sem admin, e ninguém
// remove o próprio acesso (o próprio admin rebaixado perderia a tela em que desfaz o erro).
export function accessChangeBlocked(rows: readonly AccessRow[], userId: string, next: AccessLevel, selfId: string | null): string | null {
  const current = rows.find((r) => r.id === userId)?.role;
  if (!current || current === next) return null;
  if (userId === selfId && next !== "admin") return "Você não pode tirar o seu próprio acesso de administrador.";
  const admins = rows.filter((r) => r.role === "admin").length;
  if (current === "admin" && admins <= 1) return "O app precisa de pelo menos um administrador.";
  return null;
}
