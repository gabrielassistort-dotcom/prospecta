# Implantação

O que configurar depois do remix, além do assistente de configuração inicial.

## Rotinas automáticas

Sete rotinas rodam sozinhas pelo agendador do banco (`pg_cron` + `pg_net`):

| Rotina | Frequência | Para quê |
| --- | --- | --- |
| `check-flow-timeouts` | 1 min | espera dos fluxos e retomada por janela |
| `broadcast-resume` | 1 min | campanha parada por janela ou teto do dia |
| `followup-processor` | 5 min | passos das cadências |
| `followup-enroller` | 15 min | matrícula automática |
| `check-instances-status` | 10 min | número conectado ou caído |
| `reply-alerts` | 5 min | avisa o dono do lead que respondeu e está sem retorno |
| `lead-search-recurring` | 5 min | buscas com "repetir"; lead novo com intenção vira tarefa |

O remix cria o banco sem nenhuma rotina agendada. Elas ligam sozinhas quando o administrador termina o assistente
de configuração inicial. Para conferir ou ligar de novo: **Configurações › Geral › Rotinas automáticas** (só admin).

Se o app avisar que não deu para ligar, rode uma vez no SQL do banco, trocando `<ref>` pelo
`VITE_SUPABASE_PROJECT_ID` do `.env`:

```sql
select public.ensure_cron_secrets('https://<ref>.supabase.co');
-- {"ok": true, "scheduled": ["flow-timeouts", "broadcast-resume", "followup-processor", "followup-enroller",
--  "check-instances-status", "reply-alerts", "lead-search-recurring"]}
```

As duas formas gravam a URL do projeto e uma chave própria do agendador no cofre do banco (só se faltarem) e
agendam as sete; rodar de novo não duplica. As rotinas usam essa chave, e não a service role key, por isso ficam
com `verify_jwt = false` no `supabase/config.toml`: quem confere a chamada é o código da function.

Para ver se estão rodando, confira `cron.job_run_details` e `net._http_response`: o painel mostra "agendado"
mesmo quando o comando falha.

## Webhook da Evolution

A URL registrada na Evolution leva `?token=` (segredo `evolution_webhook_token`, criado sozinho no cofre na
primeira instância), e o `flow-webhook` recusa chamada sem o token. Instância criada antes disso: abra
Instâncias › configurações e salve de novo (o `update-evolution-settings` regrava o webhook com o token).

## Webhook do Resend

Em Resend › Webhooks, aponte para `<URL do projeto>/functions/v1/resend-webhook` com os eventos
`email.delivered`, `email.bounced`, `email.complained` e `email.received`, e grave o segredo de assinatura em
Configurações › Integrações › "Segredo do webhook do Resend", ou pelo SQL
`select set_app_secret('resend_webhook_secret', '<whsec_...>')`.
