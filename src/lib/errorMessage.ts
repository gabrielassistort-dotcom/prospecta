/**
 * Lê a mensagem de um erro capturado em `catch` (tipado como `unknown`).
 * Aceita `Error` e também objetos com `message` (ex.: PostgrestError do Supabase).
 */
export function errorMessage(err: unknown): string | undefined {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    const { message } = err as { message: unknown };
    return typeof message === "string" ? message : undefined;
  }
  return undefined;
}
