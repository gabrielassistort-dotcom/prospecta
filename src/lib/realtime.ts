// Nome único para canais realtime. Dois componentes montados ao mesmo tempo com o mesmo hook (ex.: a tela de
// busca e o formulário) assinavam o mesmo canal fixo, e o supabase-js 2.118 recusa um segundo `.on()` num
// canal já assinado ("cannot add postgres_changes callbacks after subscribe()"). O efeito que cria o canal
// também o remove na limpeza, então um nome novo por montagem não vaza assinatura.
let seq = 0;
export const uniqueChannel = (base: string): string => `${base}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
