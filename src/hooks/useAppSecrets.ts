import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

// Chaves que moram no cofre do servidor (app_secrets). A tela nunca recebe o valor:
// só sabe se está configurada e os 4 últimos caracteres, via app_secret_status().
export type AppSecretKey = "evolution_api_key" | "elevenlabs_api_key" | "resend_webhook_secret" | "flowcrm_token" | "meta_access_token" | "nina_token" | "zernio_api_key";

export type AppSecretStatusRow = Database["public"]["Functions"]["app_secret_status"]["Returns"][number];

export interface AppSecretStatus {
  configured: boolean;
  hint: string | null;
  updatedAt: string | null;
}

const NOT_CONFIGURED: AppSecretStatus = { configured: false, hint: null, updatedAt: null };

export const APP_SECRET_STATUS_KEY = ["app-secret-status"] as const;

/** "configurada · ••••1234" ou "não configurada". */
export function describeSecret(status: AppSecretStatus): string {
  if (!status.configured) return "não configurada";
  return status.hint ? `configurada · ••••${status.hint}` : "configurada";
}

export function useAppSecretStatus(enabled = true) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: APP_SECRET_STATUS_KEY,
    enabled,
    queryFn: async (): Promise<AppSecretStatusRow[]> => {
      const { data, error } = await supabase.rpc("app_secret_status");
      if (error) throw error;
      return data ?? [];
    },
  });

  const statusOf = useCallback(
    (key: AppSecretKey): AppSecretStatus => {
      const row = query.data?.find((r) => r.key === key);
      return row ? { configured: row.configured, hint: row.hint, updatedAt: row.updated_at } : NOT_CONFIGURED;
    },
    [query.data],
  );

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: APP_SECRET_STATUS_KEY }), [queryClient]);

  return { ...query, statusOf, refresh };
}

/** Grava a chave no cofre. Valor vazio apaga — por isso só chame com valor quando o usuário digitou algo. */
export async function saveAppSecret(key: AppSecretKey, value: string): Promise<void> {
  const { error } = await supabase.rpc("set_app_secret", { p_key: key, p_value: value });
  if (error) throw new Error(error.message || "Erro ao salvar a chave");
}

export async function removeAppSecret(key: AppSecretKey): Promise<void> {
  await saveAppSecret(key, "");
}
