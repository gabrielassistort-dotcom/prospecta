import BrandLogo from "@/components/layout/BrandLogo";

// Sem VITE_SUPABASE_URL o cliente do Supabase estoura ao montar e a página fica em branco.
// Esta tela diz o que falta, em vez de deixar o visitante sem nenhum sinal.
export default function BackendMissing() {
  return (
    <main className="mx-auto flex min-h-screen max-w-[640px] flex-col justify-center px-6 py-16">
      <BrandLogo withName />
      <section aria-labelledby="backend-missing-title" className="glass-card mt-10 rounded-[20px] p-8">
        <p className="eyebrow">Configuração</p>
        <h1 id="backend-missing-title" className="mt-3 text-[26px] font-medium tracking-[-0.032em]">
          O banco de dados ainda não foi ligado
        </h1>
        <p className="mt-4 text-[14px] text-muted-foreground">
          O app está publicado, mas o Lovable Cloud deste projeto não está ativo, então não há onde guardar
          contatos, campanhas e mensagens. Assim que o Cloud for ligado, o Lovable grava as chaves do banco no
          projeto e esta tela dá lugar ao login.
        </p>
        <p className="mt-4 font-mono text-[12px] text-[var(--via-ink-3)]">
          Falta: VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY
        </p>
      </section>
    </main>
  );
}
