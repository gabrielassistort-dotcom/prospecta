import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";

/**
 * Erro na tela = o que aconteceu + o que fazer (DS Viver de IA · 06-copy). A mensagem crua da API
 * (inglês, código do Postgres, "non-2xx") nunca vai para a pessoa: vira um próximo passo.
 *
 *   toastErro("salvar o contato", err)
 *   → "Não deu para salvar o contato." · "Confira a internet e tente de novo."
 */

const PADRAO = "Tente de novo. Se continuar, fale com o administrador do workspace.";

// Da mais específica para a mais genérica: a primeira que casar dá o próximo passo.
const REGRAS: Array<[RegExp, string]> = [
  [/failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|offline/i,
    "Sem conexão com o servidor. Confira a internet e tente de novo."],
  [/jwt|token (has )?expired|not authenticated|invalid claim|refresh token|sessão expirou|\b401\b/i,
    "Sua sessão expirou. Saia e entre de novo."],
  [/row-level security|permission denied|not allowed|forbidden|apenas administradores|só administradores|\b403\b/i,
    "Você não tem permissão para isso. Peça a um administrador do workspace."],
  [/duplicate key|already exists|23505|unique constraint/i,
    "Isso já existe. Confira se não está repetido."],
  [/foreign key|violates .* constraint|23503/i,
    "Isso está ligado a outro registro. Desfaça o vínculo antes e tente de novo."],
  [/rate limit|too many requests|\b429\b/i,
    "Muitas tentativas seguidas. Espere um minuto e tente de novo."],
  [/timeout|timed out|deadline|demorou/i,
    "O servidor demorou para responder. Tente de novo em instantes."],
  [/invalid login credentials/i,
    "E-mail ou senha não conferem. Confira e tente de novo, ou use \"Esqueci minha senha\"."],
  [/email not confirmed/i,
    "Seu e-mail ainda não foi confirmado. Abra o link que mandamos e tente de novo."],
  // Só o recado em inglês do provedor. "chave" em português vem das nossas functions ("Falta a chave da Apollo…")
  // e já diz o que fazer; casar aqui trocava "falta" por "não foi aceita" (R14).
  [/api key|apikey|unauthorized|invalid key/i,
    "A chave do provedor não foi aceita. Confira em Configurações › Integrações."],
  [/edge function|non-2xx|functionshttperror|internal server error|\b5\d\d\b/i,
    "O servidor não concluiu agora. Tente de novo em instantes."],
];

// Mensagem que as nossas próprias functions e o banco já escrevem para a pessoa (português,
// com o que fazer) passa como está. Inglês ou código técnico nunca passa.
const PARECE_PT = /[ãõçáéíóúâêô]|\b(não|conecte|configure|confira|peça|falta|abra|tente)\b/i;
const PARECE_TECNICO = /\b(the|is|of|for|with|null|undefined|column|relation|function|error|failed|invalid|status code)\b|[{}[\]]|\bPGRST|\b\d{5}\b/i;

/** O que a pessoa pode fazer agora, em português, a partir de um erro qualquer. */
export function explicarErro(err: unknown, padrao = PADRAO): string {
  const msg = (errorMessage(err) ?? (typeof err === "string" ? err : "")).trim();
  if (!msg) return padrao;
  for (const [re, texto] of REGRAS) if (re.test(msg)) return texto;
  if (msg.length <= 180 && PARECE_PT.test(msg) && !PARECE_TECNICO.test(msg)) return msg;
  return padrao;
}

/** Título e descrição de um erro: "Não deu para <ação>." + o que fazer. */
export function mensagemErro(acao: string, err?: unknown, padrao?: string) {
  return { title: `Não deu para ${acao}.`, description: explicarErro(err, padrao) };
}

/** Toast de erro no padrão do DS: o que aconteceu + o que fazer. */
export function toastErro(acao: string, err?: unknown, padrao?: string) {
  const { title, description } = mensagemErro(acao, err, padrao);
  toast.error(title, { description });
}
