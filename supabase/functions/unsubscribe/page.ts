// Página de descadastro no DS claro da Viver de IA (branco, navy #0A1F3B, Geist). Sem script.
import { escapeHtml } from "../_shared/email.ts";

export type UnsubscribeState = "confirm" | "done" | "invalid" | "error";

const COPY: Record<UnsubscribeState, { title: string; body: string }> = {
  confirm: { title: "Sair da lista", body: "Confirme e você não recebe mais nossos e-mails nem mensagens." },
  done: { title: "Pronto, você saiu da lista", body: "Você não vai mais receber nossos e-mails nem mensagens. Pode fechar esta página." },
  invalid: { title: "Link inválido", body: "Este link de descadastro não é válido. Responda o e-mail com a palavra SAIR e tiramos você da lista." },
  error: { title: "Não deu certo agora", body: "Tente de novo em alguns minutos ou responda o e-mail com a palavra SAIR." },
};

export function unsubscribePage(state: UnsubscribeState, token = ""): string {
  const c = COPY[state];
  const form = state === "confirm"
    ? `<form method="post" action="?t=${encodeURIComponent(token)}"><input type="hidden" name="t" value="${escapeHtml(token)}"><button type="submit">Confirmar saída</button></form>`
    : "";
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(c.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--navy:#0A1F3B;--ink-2:#4A5568;--line:rgba(10,31,59,.10);--bg:#F7F8FA}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);font-family:Geist,system-ui,sans-serif;color:var(--navy)}
main{width:100%;max-width:440px;background:#fff;border:1px solid var(--line);border-radius:20px;padding:32px;box-shadow:0 12px 32px -16px rgba(10,31,59,.18)}
h1{font-size:22px;font-weight:500;letter-spacing:-.02em;margin:0 0 10px}p{font-size:14px;line-height:1.55;color:var(--ink-2);margin:0}
form{margin-top:24px}button{font:inherit;font-size:14px;font-weight:500;color:#fff;background:var(--navy);border:0;border-radius:999px;padding:10px 20px;cursor:pointer;transition:transform .18s}
button:active{transform:scale(.98)}button:focus-visible{outline:2px solid var(--navy);outline-offset:3px}
</style></head><body><main><h1>${escapeHtml(c.title)}</h1><p>${escapeHtml(c.body)}</p>${form}</main></body></html>`;
}
