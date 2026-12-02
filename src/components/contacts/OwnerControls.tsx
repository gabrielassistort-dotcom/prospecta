import { UserRound } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { OWNER_ALL, OWNER_MINE, OWNER_NONE } from "@/lib/contactFields";
import { useAuth } from "@/hooks/useAuth";
import { useContactOwners } from "@/hooks/useContactOwners";

type FilterProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

/** Filtro "Dono": meus leads, sem dono, todos e, para o admin, cada usuário. */
export function OwnerFilterSelect({ value, onChange, className }: FilterProps) {
  const { user, isAdmin } = useAuth();
  const { data: owners = [] } = useContactOwners();
  const others = owners.filter((o) => o.id !== user?.id);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn("w-[160px] shrink-0", className)} aria-label="Filtrar por dono do lead">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={OWNER_MINE}>Meus leads</SelectItem>
        <SelectItem value={OWNER_NONE}>Sem dono</SelectItem>
        <SelectItem value={OWNER_ALL}>Todos os donos</SelectItem>
        {isAdmin && others.length > 0 && <SelectSeparator />}
        {isAdmin && others.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const UNASSIGN = "__sem_dono__";

type AssignProps = {
  /** Dono atual (uma linha) ou vazio (ação em lote, mostra o placeholder). */
  value?: string | null;
  onAssign: (ownerId: string | null, ownerLabel: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
};

/** "Atribuir a…": lista os usuários de profiles; quem não é admin só se enxerga (RLS de profiles). */
export function AssignOwnerSelect({ value, onAssign, disabled, placeholder = "Atribuir a…", className }: AssignProps) {
  const { user } = useAuth();
  const { data: owners = [], isLoading } = useContactOwners();
  const current = value === undefined ? "" : value ?? UNASSIGN;
  const handle = (next: string) => {
    if (next === UNASSIGN) { onAssign(null, "ninguém"); return; }
    const owner = owners.find((o) => o.id === next);
    onAssign(next, next === user?.id ? "você" : owner?.name ?? "o usuário escolhido");
  };
  return (
    <Select value={current} onValueChange={handle} disabled={disabled || isLoading}>
      <SelectTrigger className={cn("h-8 w-44 text-xs", className)} aria-label="Atribuir dono do lead">
        <span className="flex min-w-0 items-center gap-1.5">
          <UserRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <SelectValue placeholder={placeholder} />
        </span>
      </SelectTrigger>
      <SelectContent>
        {owners.map((o) => (
          <SelectItem key={o.id} value={o.id}>{o.id === user?.id ? `${o.name} (você)` : o.name}</SelectItem>
        ))}
        <SelectSeparator />
        <SelectItem value={UNASSIGN}>Sem dono</SelectItem>
      </SelectContent>
    </Select>
  );
}
