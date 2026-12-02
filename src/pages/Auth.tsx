import { useState, useEffect } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Loader2, Lock, Mail, User } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginStage } from "@/components/auth/LoginStage";
import { useToast } from "@/hooks/use-toast";
import { mensagemErro } from "@/lib/erros";
import { linkDeAcesso } from "@/lib/linkDeAcesso";
import { PROVIDERS, SEARCH_SOURCES } from "@/lib/providers";

// Números do palco tirados das listas, para não ficarem velhos quando entra uma fonte nova.
const FONTES = SEARCH_SOURCES.length;
const PROVEDORES_TELEFONE = PROVIDERS.filter((p) => p.roles.includes("phone")).length;
const SENHA_MIN = 8;

// O que o servidor permite: banco vazio (primeiro vira admin), cadastro aberto pelo admin, ou só convite.
type SignupMode = "bootstrap" | "open" | "invite";
// Esqueci minha senha: pedir o link e, voltando pelo link, escolher a senha nova.
type Recuperacao = null | "pedir" | "enviado" | "nova";

export default function Auth() {
  const { user, loading: authLoading } = useAuth();
  const [params] = useSearchParams();
  // Link do convite: /auth?convite=<token>. O formulário de cadastro aparece e o banco confere o convite pelo
  // e-mail e pelo token, que vai junto no cadastro (user_metadata.invite_token).
  const invited = params.has("convite");
  const inviteToken = params.get("convite") ?? "";
  const [isLogin, setIsLogin] = useState(!invited);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<SignupMode>("invite");
  const [recuperacao, setRecuperacao] = useState<Recuperacao>(linkDeAcesso.recuperacao ? "nova" : null);
  const [confirmacao, setConfirmacao] = useState("");
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    supabase.rpc("signup_mode").then(({ data, error }) => {
      setMode(!error && (data === "bootstrap" || data === "open") ? data : "invite");
    });
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }
  // Quem volta pelo link de redefinir já chega logado: fica aqui até escolher a senha nova.
  if (user && recuperacao !== "nova") {
    return <Navigate to="/" replace />;
  }

  const registrationEnabled = mode !== "invite";
  const canSignUp = registrationEnabled || invited;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    if (!isLogin && !canSignUp) {
      toast({ title: "Cadastro fechado", description: "Peça um convite ao administrador.", variant: "destructive" });
      setLoading(false);
      return;
    }

    if (isLogin) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        toast({ ...mensagemErro("entrar", error), variant: "destructive" });
      }
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, ...(invited && { invite_token: inviteToken }) },
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) {
        const closed = /convite|Cadastro fechado/i.test(error.message);
        toast({
          ...mensagemErro("criar a conta", error),
          ...(closed && {
            description: invited
              ? "Este link não vale para este e-mail. Use o mesmo e-mail do convite ou peça um link novo ao administrador."
              : "O cadastro está fechado. Peça um convite ao administrador.",
          }),
          variant: "destructive",
        });
      } else if (data.user) {
        // Perfil e papel nascem no trigger handle_new_user: o primeiro usuário vira admin; convidado recebe o papel do convite.
        if (data.session) {
          toast({ title: "Conta criada", description: "Cadastro concluído. Você já está logado." });
        } else {
          toast({ title: "Conta criada", description: "Verifique seu e-mail para confirmar o cadastro." });
        }
      }
    }

    setLoading(false);
  };

  const pedirLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth?redefinir=1`,
    });
    setLoading(false);
    // Mesmo sem conta com esse e-mail a tela segue igual: não contamos quem tem cadastro.
    if (error && !/not found|user/i.test(error.message)) {
      toast({ ...mensagemErro("enviar o link", error), variant: "destructive" });
      return;
    }
    setRecuperacao("enviado");
  };

  const salvarSenhaNova = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmacao) {
      toast({ title: "As senhas não são iguais.", description: "Digite a mesma senha nos dois campos.", variant: "destructive" });
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      toast({ ...mensagemErro("trocar a senha", error), variant: "destructive" });
      return;
    }
    toast({ title: "Senha nova salva.", description: "Você já está dentro." });
    setRecuperacao(null);
    navigate("/", { replace: true });
  };

  const voltarAoLogin = () => {
    setRecuperacao(null);
    setIsLogin(true);
    setPassword("");
    setConfirmacao("");
    if (linkDeAcesso.recuperacao) navigate("/auth", { replace: true });
  };

  const eyebrow = isLogin ? "Acesso" : invited ? "Convite" : mode === "bootstrap" ? "Primeiro acesso" : "Cadastro";
  const title = isLogin ? "Entrar no Prospecta AI" : invited ? "Criar sua senha" : mode === "bootstrap" ? "Criar o primeiro acesso" : "Criar sua conta";
  const subtitle = isLogin
    ? "Use o e-mail cadastrado pela sua equipe."
    : invited
    ? "Seu administrador convidou você. Use o mesmo e-mail do convite."
    : mode === "bootstrap"
    ? "O primeiro cadastro do projeto vira administrador."
    : "O cadastro está aberto. Você entra como usuário.";

  const field = (id: string, label: string, Icon: typeof Mail, input: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className="lsf-field">
      <div className="lsf-label"><label htmlFor={id}>{label}</label></div>
      <div className="lsf-control">
        <Icon className="lsf-icon h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
        <input id={id} {...input} />
      </div>
    </div>
  );

  const palco = (
    <LoginStage
      titulo="Ache quem compra. Fale primeiro."
      lead={`${FONTES} fontes de público, cascata de telefone e abordagem por WhatsApp e e-mail num lugar só.`}
      cards={[
        { rotulo: "Fontes de público", valor: FONTES, formato: "inteiro", sub: "B2B e B2C" },
        { rotulo: "Provedores de telefone", valor: PROVEDORES_TELEFONE, formato: "inteiro", sub: "em cascata" },
        { rotulo: "Canais de abordagem", valor: 2, formato: "inteiro" },
      ]}
    />
  );

  if (recuperacao === "pedir" || recuperacao === "enviado") {
    const enviado = recuperacao === "enviado";
    return (
      <AuthShell
        produto="Prospecta AI"
        eyebrow="Redefinir senha"
        title={enviado ? "Confira seu e-mail." : "Esqueceu a senha?"}
        lead={enviado
          ? `Se ${email.trim() || "o e-mail"} tiver conta, o link para criar uma senha nova chega em alguns minutos. Olhe também o spam.`
          : "Digite o e-mail da sua conta. Mandamos um link para você criar uma senha nova."}
        trocaKey={recuperacao}
        palco={palco}
      >
        {!enviado && (
          <form onSubmit={pedirLink}>
            {field("email", "E-mail", Mail, {
              type: "email", value: email, onChange: (e) => setEmail(e.target.value), placeholder: "seu@email.com", required: true, autoFocus: true,
            })}
            <button type="submit" className="lsf-btn" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Enviar link
            </button>
          </form>
        )}
        {enviado && (
          <button type="button" onClick={() => setRecuperacao("pedir")} className="lsf-link mr-6">
            Não chegou? Enviar de novo
          </button>
        )}
        <button type="button" onClick={voltarAoLogin} className="lsf-link">
          Voltar para o login
        </button>
      </AuthShell>
    );
  }

  if (recuperacao === "nova") {
    // Link vencido, já usado ou aberto em outro navegador: não há sessão para trocar a senha.
    const vencido = linkDeAcesso.vencido || !user;
    return (
      <AuthShell
        produto="Prospecta AI"
        eyebrow="Redefinir senha"
        title={vencido ? "Este link expirou." : "Crie uma senha nova."}
        lead={vencido
          ? "O link vale por pouco tempo e só uma vez. Peça outro e use o mais recente."
          : `Use pelo menos ${SENHA_MIN} caracteres. Depois você já entra no app.`}
        trocaKey={vencido ? "vencido" : "nova"}
        palco={palco}
      >
        {vencido ? (
          <>
            <button type="button" className="lsf-btn" onClick={() => setRecuperacao("pedir")}>
              Pedir outro link
            </button>
            <button type="button" onClick={voltarAoLogin} className="lsf-link">
              Voltar para o login
            </button>
          </>
        ) : (
          <form onSubmit={salvarSenhaNova}>
            {field("password", `Senha nova (mínimo ${SENHA_MIN} caracteres)`, Lock, {
              type: "password", value: password, onChange: (e) => setPassword(e.target.value), placeholder: "••••••••", required: true, minLength: SENHA_MIN, autoFocus: true, autoComplete: "new-password",
            })}
            {field("confirmacao", "Repita a senha nova", Lock, {
              type: "password", value: confirmacao, onChange: (e) => setConfirmacao(e.target.value), placeholder: "••••••••", required: true, minLength: SENHA_MIN, autoComplete: "new-password",
            })}
            <button type="submit" className="lsf-btn" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar senha e entrar
            </button>
          </form>
        )}
      </AuthShell>
    );
  }

  // Moldura de acesso do DS Viver de IA: marca + eyebrow + título + lead à esquerda, palco navy do produto à direita.
  return (
    <AuthShell
      produto="Prospecta AI"
      eyebrow={eyebrow}
      title={title}
      lead={subtitle}
      trocaKey={isLogin ? "login" : "cadastro"}
      palco={palco}
    >
      <form onSubmit={handleSubmit}>
        {!isLogin &&
          field("fullName", "Nome completo", User, {
            type: "text", value: fullName, onChange: (e) => setFullName(e.target.value), placeholder: "Seu nome", required: !isLogin,
          })}
        {field("email", "E-mail", Mail, {
          type: "email", value: email, onChange: (e) => setEmail(e.target.value), placeholder: "seu@email.com", required: true,
        })}
        {field("password", "Senha", Lock, {
          type: "password", value: password, onChange: (e) => setPassword(e.target.value), placeholder: "••••••••", required: true, minLength: 6,
        })}
        <button type="submit" className="lsf-btn" disabled={loading}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {isLogin ? "Entrar" : invited ? "Criar senha e entrar" : "Cadastrar"}
        </button>
      </form>
      {isLogin && (
        <button type="button" onClick={() => setRecuperacao("pedir")} className="lsf-link mr-6">
          Esqueci minha senha
        </button>
      )}
      {canSignUp && (
        <button type="button" onClick={() => setIsLogin(!isLogin)} className="lsf-link">
          {isLogin ? (invited ? "Veio pelo convite? Criar senha" : "Não tem conta? Criar conta") : "Já tem conta? Entrar"}
        </button>
      )}
      {!canSignUp && !isLogin && (
        <div>
          <p className="lsf-error mt-4">O cadastro está fechado. Peça um convite ao administrador.</p>
          <button type="button" onClick={() => setIsLogin(true)} className="lsf-link">
            Voltar para login
          </button>
        </div>
      )}
    </AuthShell>
  );
}
