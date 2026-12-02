// Enviados hoje e teto efetivo (com aquecimento) de cada número. O teto vem do banco (instance_effective_cap).
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspacePrefs } from "@/hooks/useWorkspacePrefs";
import { todayIn, type InstanceSendStatus } from "./sendStatus";

export function useInstanceSendStatus(instanceIds: readonly string[]) {
  const { data: prefs } = useWorkspacePrefs();
  const timeZone = prefs?.workspace_timezone || "America/Sao_Paulo";
  const ids = [...new Set(instanceIds.filter(Boolean))].sort();

  return useQuery({
    queryKey: ["instance-send-status", ids, timeZone],
    enabled: ids.length > 0,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Map<string, InstanceSendStatus>> => {
      const day = todayIn(timeZone);
      const [usage, caps] = await Promise.all([
        supabase.from("instance_daily_usage").select("instance_id, sent").eq("day", day).in("instance_id", ids),
        Promise.all(ids.map((id) => supabase.rpc("instance_effective_cap", { p_instance_id: id }))),
      ]);
      if (usage.error) throw usage.error;
      const sentBy = new Map((usage.data ?? []).map((u) => [u.instance_id, u.sent]));
      return new Map(ids.map((id, i) => {
        const cap = caps[i].error ? null : (caps[i].data ?? null);
        return [id, { instanceId: id, sentToday: sentBy.get(id) ?? 0, cap }];
      }));
    },
  });
}
