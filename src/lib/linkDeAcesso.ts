// O link de redefinir senha chega com o resultado no endereço (#type=recovery ou #error_code=otp_expired).
// O cliente do Supabase limpa o endereço ao ler a sessão, então guardamos como ele chegou antes do App carregar.
const bruto = typeof window === "undefined" ? "" : `${window.location.search}&${window.location.hash.replace(/^#/, "")}`;
const params = new URLSearchParams(bruto.replace(/^\?/, ""));

export const linkDeAcesso = {
  /** Veio de um link de redefinir senha. */
  recuperacao: params.get("type") === "recovery" || params.has("redefinir"),
  /** O link venceu, já foi usado ou foi recusado. */
  vencido: params.has("error_code") || params.get("error") === "access_denied",
};
