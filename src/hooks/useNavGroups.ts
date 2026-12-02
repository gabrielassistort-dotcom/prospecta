import { useMemo } from "react";
import { NAV_GROUPS, filterNavGroups } from "@/lib/navigation";
import { useModules } from "@/hooks/useModules";

// Menu lateral e Cmd+K só mostram o que está ligado em Configurações › Recursos.
export function useNavGroups() {
  const { state } = useModules();
  return useMemo(() => filterNavGroups(NAV_GROUPS, state), [state]);
}
