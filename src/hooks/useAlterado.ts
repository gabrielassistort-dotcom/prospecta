import { useEffect, useRef, useState } from "react";

/**
 * DS Viver de IA · "Salvar só habilita quando algo mudou".
 *
 * Compara o valor atual do formulário com o que veio do servidor. Quando
 * `fonte` (o dado carregado) muda, o efeito do formulário copia o servidor
 * para o estado — a referência é ESSA primeira mudança do formulário. Se o
 * servidor devolve exatamente os valores padrão (nada muda), a referência é
 * tirada depois de 300ms. (Tirar no mesmo commit, ou num setTimeout 0, pegava
 * o valor padrão de antes do banco e o botão nascia habilitado.)
 *
 *   const alterado = useAlterado(form, org);
 *   <Button disabled={!alterado || salvando}>Salvar</Button>
 */
export function useAlterado(valor: unknown, fonte: unknown): boolean {
  const atual = JSON.stringify(valor);
  const atualRef = useRef(atual);
  atualRef.current = atual;
  const base = useRef<string | null>(null);
  const esperando = useRef<string | null>(null); // valor do form quando a fonte chegou
  const [, renderizar] = useState(0);

  useEffect(() => {
    if (fonte == null) return;
    esperando.current = atualRef.current;
    const t = setTimeout(() => {
      if (esperando.current !== null) {
        base.current = atualRef.current;
        esperando.current = null;
        renderizar((n) => n + 1);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [fonte]);

  useEffect(() => {
    if (esperando.current !== null && atual !== esperando.current) {
      base.current = atual;
      esperando.current = null;
      renderizar((n) => n + 1);
    }
  }, [atual]);

  return base.current !== null && esperando.current === null && atual !== base.current;
}
