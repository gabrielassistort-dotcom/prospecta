import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Settings, Shield } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useNavGroups } from "@/hooks/useNavGroups";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean | ((o: boolean) => boolean)) => void;
};

// Busca Cmd+K que leva a qualquer módulo. No DS Viver de IA não há barra de topo:
// o atalho vale em qualquer tela e o botão "Buscar" fica no topo da sidebar.
export default function CommandPalette({ open, onOpenChange }: Props) {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const NAV_GROUPS = useNavGroups();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenChange]);

  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Para onde você quer ir?" />
      <CommandList>
        <CommandEmpty>Nenhuma tela com esse nome. Tente “contatos”, “busca” ou “campanhas”.</CommandEmpty>
        {NAV_GROUPS.map((group) => (
          <CommandGroup key={group.label} heading={group.label}>
            {group.items.map((item) => (
              <CommandItem key={item.path} value={`${item.label} ${item.keywords || ""}`} onSelect={() => go(item.path)}>
                <item.icon className="mr-2 h-4 w-4" strokeWidth={1.75} />
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        <CommandGroup heading="Sistema">
          <CommandItem value="Configurações integrações chaves" onSelect={() => go("/settings")}>
            <Settings className="mr-2 h-4 w-4" strokeWidth={1.75} /> Configurações
          </CommandItem>
          {isAdmin && (
            <CommandItem value="Usuários convites papéis" onSelect={() => go("/users")}>
              <Shield className="mr-2 h-4 w-4" strokeWidth={1.75} /> Usuários
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
