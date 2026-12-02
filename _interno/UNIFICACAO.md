# Unificação B2B + B2C (21/10/2026)

| | Receptor | Doador |
|---|---|---|
| Produto | Prospecta AI B2B | ProspectAI B2C |
| Repo | `MindOpsTeam/prospectai` (commit `8e44008`) | `MindOpsTeam/remix-of-remix-of-prospectai-b2c` (commit `0f86120`; igual ao projeto Lovable `a804e93b` "ProspectAI - B2C", commit `c4e59b6`) |
| Banco | Lovable Cloud `ajzlmvumcenqucceuckd` | Lovable Cloud do projeto `a804e93b` |
| Tamanho | 30 tabelas, 23 functions, 17 rotas | 11 tabelas, 15 functions, 17 rotas |

**Por que o B2B é o receptor:** tem o motor de disparo, fluxos, follow-up, pipeline de negócios,
multi-instância de WhatsApp e a integração de provedores com chave no servidor. O B2C contribui com
as fontes de pessoa física, o Apollo, a abordagem 1 a 1 e as telas de lista e contato.

**Dados:** o projeto novo nasce vazio. Os dois bancos de origem eram ambientes de modelo (o B2B estava
zerado; o B2C tinha 18 buscas de teste). Nenhum dado foi carregado; por isso não há fase de carga nem de
deduplicação entre bancos. A deduplicação de contato dentro da plataforma é a do `upsert_lead_contact`
(telefone; nome + empresa na mesma lista).

## Esquema

O baseline (`20261021000100_base_b2b.sql`) é o banco real do B2B extraído do catálogo, porque o repo
B2B só versionava uma migration e o B2C nenhuma. Em cima dele:

| Tabela do B2C | Destino | Decisão |
|---|---|---|
| `contacts` (colunas email, title, linkedin_url, instagram, platform) | `contacts` do B2B | Esses campos ficam em `custom_fields`, como o B2B e o próprio `upsert_lead_contact` do B2C já gravavam. Entra só a coluna `source`, para filtrar listas por origem. |
| `contact_lists` | `contact_lists` | Igual. O `contacts_count` do B2C não entra; a contagem sai de `contacts`. |
| `lead_searches` (`source_reports`) | `lead_searches` | Ganha `source_reports` e `audience` (`b2b`/`b2c`). |
| `outreach_messages` | `conversation_messages` | Uma tabela de mensagens só. Ganha `channel`, `status`, `metadata`, `error_message`. Entrada vira `received` por trigger. |
| `settings` (linha única) | `app_settings` (chave/valor) | País, volume, enriquecimento automático, público padrão, remetente do e-mail. |
| `api_keys_registry` + Vault | `provider_secrets` | Mesmo princípio (só o servidor lê), um mecanismo só. Apollo, Tavily e Resend entram como provedores. |
| `user_onboarding`, `project_config` | não entram | O onboarding do B2B é por workspace (`setup_wizard_completed`); domínio permitido e aprovação de conta ficam para depois (§ Fora). |
| `profiles`, `user_roles` | do B2B | `app_role` fica `admin`/`user`. `supervisor`/`agent` do B2C viram `user`. |
| `scraping_jobs` | do B2B | O do B2C era legado sem uso. |

## Segurança corrigida na fusão

- **Cadastro:** o B2B era só convite (num projeto novo nem o primeiro admin entrava) e o front tentava criar o
  próprio papel; o B2C era aberto a todos. Agora o primeiro cadastro vira admin no trigger, depois só convite
  ou cadastro aberto pelo admin (`signup_open()`, `block_public_signup`).
- `system_settings` e `app_settings`: qualquer logado escrevia; agora só admin. Chave (`*api_key*`) só admin lê.
- ElevenLabs: a chave saía do banco para o navegador e voltava no corpo da chamada. Agora a function lê no servidor.
- `get_campaign_response_stats` e `upsert_lead_contact` não executam mais para `anon`.
- B2C: as policies `using(true)` para `public` (inclusive anônimo) e as 7 functions sem checagem de usuário não
  vieram; as telas portadas usam o modelo do B2B (RLS para logado e `requireUser` nas functions).
- B2C: o token Apify em `.claude/settings.local.json` versionado **não foi copiado**. Ele continua no histórico do
  repo de origem e precisa ser trocado na Apify.
- `create-evolution-instance` registrava o webhook em `evolution-webhook`, que não existe; agora aponta para `flow-webhook`.
- Todas as edge functions que usam service role checam quem chama (`requireUser` / `requireUserOrService`); criar,
  apagar e reconfigurar instância de WhatsApp é só admin. Só o `flow-webhook` fica aberto (é o webhook da Evolution).
  Os chats em streaming mandam o token da sessão, não a chave pública.
- Abordagem 1 a 1 não envia para `optout`, `bloqueado` nem `descartado` (servidor e tela).
- Telefone único só quando existe: dois contatos sem telefone convivem; mesmo fixo com outro nome entra sem telefone,
  com o número em `custom_fields.phone_conflict`. Campo vazio de busca nova não apaga e-mail já enriquecido.

**Risco aceito:** qualquer usuário logado pode buscar e enriquecer, como no B2B. O gasto fica em `provider_usage`;
se precisar de teto por usuário, o lugar é um limite diário somado ali.

## Jornadas

| Jornada | B2B | B2C | Na plataforma |
|---|---|---|---|
| Login / cadastro | `/auth` | `/auth` (+ Google) | `/auth` (Google fica para depois) |
| Onboarding | modal no Dashboard | `/setup` obrigatório | modal no Dashboard com passos de público e e-mail |
| Busca por chat com IA | `/scraping` | `/search` | `/scraping` |
| Busca detalhada por público | `/scraping` | `/search` aba 2 | `/scraping`, com público B2B/B2C e várias fontes |
| Listas e contatos | `/contacts` | `/lists`, `/lists/:id`, `/lists/:id/contacts/:id` | `/contacts`, `/lists/:id`, `/contacts/:id` |
| Pipeline | negócios (`deals`) | status do lead | `/pipeline` com as duas visões |
| Abordagem 1 a 1 | — | `/mensagens/*` | `/mensagens/compor`, `inbox`, `enviados`, `fila` |
| Campanhas, disparo, follow-up, fluxos, vozes, A/B | sim | — | iguais ao B2B, agora no menu |
| Analytics | campanhas | contatos | `/analytics` com as duas abas |
| Importar / exportar | importar | os dois | importar em Contatos, `/export` |
| Configurações | integrações, Evolution, ElevenLabs, geral | chaves, Evolution, Resend, preferências | integrações (8 provedores), Evolution, ElevenLabs, geral com preferências e acesso |

## Fora desta entrega (com motivo)

- **Login com Google** (B2C): depende de configurar o provedor no Lovable Cloud do projeto novo.
- **Restrição por domínio de e-mail e aprovação de conta** (B2C `project_config`): o convite do B2B cobre o caso.
- **`facebook-discovery`** (B2C): nenhuma tela chamava. Grupos de Facebook entram pela fonte do Apify do B2B.
- **`apollo-phone-webhook`** (B2C): nunca era registrado no Apollo. O telefone vem da cascata.
- **`remix-health-check`** (B2C): diagnóstico de remix; o assistente de configuração cobre o primeiro uso.
- **Tela "Agentes"** (B2B): dados fixos no código, sem backend. A rota existe, fora do menu.

## Agendamentos

As functions abaixo precisam rodar sozinhas. A migration `20261021190000_dono_funil_cron.sql` cria
`schedule_platform_crons()`, que agenda as 7 rotinas de uma vez (e pode rodar de novo: reagenda sem duplicar).
Ela já roda na migration; se pg_cron, pg_net ou os segredos ainda não existiam, só avisa.

No Lovable Cloud a service role key não sai do servidor, então o cron não a usa. A migration
`20261021210000_cron_sem_service_role.sql` sorteia a `cron_function_key` dentro do próprio banco (64 hex no
Vault) e as functions a conferem pela RPC `cron_key_valid` (só `service_role`), em `requireUserOrService`.
Por isso as 7 rotinas ficam com `verify_jwt = false` no `supabase/config.toml`: a porta é o código.

```sql
select public.ensure_cron_secrets('https://<ref>.supabase.co');
-- {"ok": true, "scheduled": ["flow-timeouts", "broadcast-resume", "followup-processor", "followup-enroller",
--  "check-instances-status", "reply-alerts", "lead-search-recurring"]}
```

O Lovable aplica as migrations pelo próprio migrador (cópias em `drizzle/migrations/`); o migrador dele não
alcança o Vault, então `schedule_platform_crons()` e `ensure_cron_secrets()` são aplicadas e chamadas por fora
(`query_database`). `supabase/migrations/` continua sendo a fonte.

| Rotina | Frequência | Para quê |
| --- | --- | --- |
| `check-flow-timeouts` | 1 min | espera dos fluxos e retomada por janela |
| `broadcast-resume` | 1 min | campanha parada por janela ou teto do dia |
| `followup-processor` | 5 min | passos das cadências |
| `followup-enroller` | 15 min | matrícula automática |
| `check-instances-status` | 10 min | número conectado ou caído |
| `reply-alerts` | 5 min | avisa o dono do lead que respondeu e está sem retorno |
| `lead-search-recurring` | 5 min | buscas com "repetir"; lead novo com intenção vira tarefa |

**Webhook da Evolution:** a URL registrada na Evolution leva `?token=` (segredo `evolution_webhook_token`, criado
sozinho no cofre na primeira instância). O `flow-webhook` recusa chamada sem o token. Instância criada antes disso:
abra Instâncias › configurações e salve de novo (o `update-evolution-settings` regrava o webhook com o token).

**Webhook do Resend:** em Resend › Webhooks, aponte para `<URL do projeto>/functions/v1/resend-webhook` com os eventos
`email.delivered`, `email.bounced`, `email.complained` e `email.received`, e grave o segredo de assinatura com
Configurações › Integrações › "Segredo do webhook do Resend", ou pelo SQL Editor
`select set_app_secret('resend_webhook_secret', '<whsec_...>')`.

Conferir depois em `cron.job_run_details`: o painel mostra "agendado" mesmo quando o comando falha no parse.

## Conformidade de envio (21/10/2026, à tarde)

Avaliação de dois prospectadores experientes (B2B 4/10, B2C 5/10) virou o plano em
`.hermes/plans/2026-10-21_150638-melhorias-eficacia.md`. O que vale agora em TODO envio (1 a 1, campanha, follow-up,
fluxo, e-mail):

| Regra | Onde mora |
| --- | --- |
| Supressão global (opt-out, bounce, reclamação, bloqueio), com variação do 9º dígito | `suppression_list`, `is_suppressed`, `suppress_contact` |
| "Sair", "parar", "não quero"... na resposta tiram o contato de tudo e recebem 1 confirmação | `flow-webhook` + `_shared/compliance.ts` (`detectOptOut`) |
| Status `optout` e `perdido`, blacklist e contato-geral-de-empresa não recebem | `checkRecipient` |
| Teto diário por número com aquecimento (20 → 40 → 80/semana) e janela de horário | `reserve_instance_send` (atômico), Configurações › Geral, Instâncias |
| Teto diário de e-mail, verificação ZeroBounce, `List-Unsubscribe` one-click | `reserve_email_send`, `_shared/email.ts`, `unsubscribe` |
| Resposta move o lead (contatado → respondeu) e encerra a cadência | trigger `conversation_messages_touch_contact` |
| Bounce suprime só o e-mail; reclamação e "sair" suprimem a pessoa; resposta por e-mail entra na caixa | `resend-webhook`, `suppress_contact` |
| Webhook da Evolution só aceita a chamada com o token do cofre; grupo é ignorado | `flow-webhook`, `_shared/webhook_token.ts` |
| Fluxo barrado por horário ou teto espera a próxima janela (não cancela) | `flow-executor` + `check-flow-timeouts` |

Status do lead: `novo → contatado → respondeu → qualificado → reuniao → venda → perdido`, mais `optout`.

## Ciclo da conversa (21/10/2026, noite)

Segunda avaliação dos prospectadores: B2B 7/10 e B2C 7/10. O que faltava era fechar o ciclo da conversa. Migration
`20261021180000_ciclo_da_conversa.sql` e as functions:

| Regra | Onde mora |
| --- | --- |
| Tarefa concluída (DM do Instagram, LinkedIn, ligação) entra no histórico; "Respondeu" encerra a cadência; "Pediu para sair" suprime | trigger `sdr_task_done_to_messages` |
| "Conectou" no LinkedIn é convite aceito e não conta como resposta; na ligação conta | mesmo trigger |
| Reunião e venda contam pelo primeiro momento (`first_meeting_at`, `first_sale_at`) | trigger `contacts_status_milestones`, `funnel_stats` |
| Mesma pessoa com ou sem o 9º dígito, ou pelo @ do Instagram, é um contato só | `upsert_lead_contact`, `instagram_handle` |
| Cliente, concorrente e parceiro não entram como lead (domínio, CNPJ ou nome) | `exclusion_list`, `is_excluded_company` |
| Campanha não fala com quem está em conversa, em cadência ativa, já tocado hoje, nem com pessoa física sem consentimento | `checkRecipient(..., { bulk: true })` |
| Lead novo pode ir sozinho para a equipe em rodízio; quem não é admin vê só os seus e os sem dono | `contacts_auto_assign`, RLS de `contacts` |
| Busca pode repetir sozinha (15 min a 1 dia) | `lead_searches.schedule_minutes`, `lead-search-recurring` |
| Contato-geral-de-empresa fica fora do funil | `funnel_stats` |


## Dono, funil fiel e saúde do envio (21/10/2026, noite)

Terceira avaliação: B2B 8/10, B2C 8/10. A conferência item a item do plano (`.hermes/plans/…-melhorias-eficacia.md`)
fechou o que estava parcial. Migrations `20261021190000_dono_funil_cron.sql` e `20261021200000_saude_do_envio.sql`:

| Regra | Onde mora |
| --- | --- |
| Lista de exclusão e empresa baixada/inapta na Receita barram TODO envio | `checkRecipient` (`excluido`, `empresa_inativa`) |
| Número para sozinho até amanhã quando passa de 5% de pedidos de saída no dia (mínimo 20 envios) | `reserve_instance_send` → `numero_pausado`; `resume_instance` despausa |
| Teto de e-mail por caixa (50/dia por padrão) além do teto global | `reserve_email_send(p_sender)` |
| Mensagens, tarefas e negócios seguem o dono do contato | `can_see_contact`, RLS |
| Negócio no estágio de reunião/visita ou ganho move o lead (e o marco) | `deals_move_contact` |
| "Respondeu" no funil só conta para quem foi abordado; inbound na própria linha | `funnel_stats` |
| Custo atribuído pela fonte do contato; custo por reunião | `provider_usage.contact_id`, `funnel_stats` |
| Resposta por variante de abertura | `metadata.opener_variant`, `funnel_stats.by_opener` |
| Pessoa física de fonte B2C sem consentimento: campanha não, cadência vira tarefa manual | `contacts_derive_audience`, `followup-processor` |
| Número de planilha sem contato só recebe com base legal "consentimento" ou "cliente" na campanha | `broadcast_campaigns.legal_basis` |
| Funil por contato (marcos, canal, cadência, dono) | view `contact_funnel` |
| Agendamentos de uma vez | `schedule_platform_crons()` |

## Revisão de lançamento (27/10/2026)

A revisão dos dois originais (`viverdeia-solucoes/original-prospecta-ai-b2b` e `...-b2c`) listou 28 correções.
O unificado já fechava os 6 P0, P1-1/P1-2, P2-1, P2-4, P3-3 a P3-6 e o B1. O que faltava entrou assim:

| Item | Onde mora |
| --- | --- |
| P0-5 (parte): 23 tabelas com "qualquer logado" | `is_member()` e reescrita das policies `true` / `auth.uid() is not null` (`20261027100000_rls_por_papel.sql`); `has_role` só para logado; bucket privado e leitura por papel |
| P1-1: convite com papel | tabela `invites`, `signup_mode()`, `block_public_signup` e `handle_new_user` lendo o convite (`20261027110000_convites.sql`); Usuários › Convidar; `/auth?convite=1` |
| P1-3: Firecrawl e Google Maps no cofre | provedores `firecrawl` e `google_maps` em `provider_connections` (`20261027120000`), adaptadores `_shared/providers/firecrawl.ts` e `google_maps.ts`, `enabledProviderKey()`; Places API direto, sem o conector do Lovable |
| P1-4: Apollo em plano grátis | `testApollo` faz `mixed_people/api_search` com `per_page: 1`; `account_info.plan_ok` e aviso no cartão |
| P1-5: nome de outro produto | "Evo Disparo" saiu do assistente. Campanhas ficaram, no recurso `whatsapp_envio`. Em 28/10/2026 a dona decidiu manter e deixar ligado por padrão, com o aviso de bloqueio no topo de Campanhas |
| P1-7: assistente | etapas por recurso (`buildSteps`), "Sair e terminar depois", `SetupChecklist` no painel, "Gerar minha primeira lista" (`/scraping?exemplo=1`), "Refazer configuração inicial", erro real no toast |
| P1-8: ajuda | `src/content/ajuda.ts`, `/ajuda` e `/ajuda/:slug`, links "Como configurar" nas etapas |
| P1-9: recursos | `app_modules` (`20261027130000_modulos.sql`), `src/lib/modules.ts`, `useModules`, `filterNavGroups` (menu e Cmd+K), Configurações › Recursos, etapa "O que você quer usar" |
| P2-2: sobras | exclamações, `Index.tsx` órfão; ✓✓ são status do WhatsApp, não emoji; uppercase só em eyebrow e cabeçalho de tabela (padrão do DS) |
| P2-3: marca | `og:image` e `twitter:image` próprias (`/brand/VIA_app_icon.png`), sem referência ao Lovable |
| P2-6: CORS | `corsHeaders` único em `_shared/auth.ts`, origem por `APP_ORIGIN` |
| P2-7 / P3-1 / P3-2 | `npm install` (lockfile), `npm audit fix` (restam zod 4 e react-router 7, versão maior), `tailwind.config.ts` sem `require` |
| B2: empresa por CNPJ | `cnpj-enrich` (BrasilAPI, `upsert_company`, contato-geral-de-empresa com sócios em `decisores`); "Completar por CNPJ" na lista |
| B3: avaliação e consumo | `evaluation_mode` em app_settings (teto de 20 em `run.ts` e na tela); `SourceUsagePanel` em Analytics › Funil |
| B4: contato verificado | `contact-verify` (MX via DNS da Cloudflare; WhatsApp pela instância), selos na lista, `VERIFIED_OR` na exportação, `verified_only` na entrega |
| Flow CRM | `deliver-flowcrm` (`contact.upsert`, Bearer `fcrm_`, pula suprimidos), `flowcrm_token` no cofre (`20261027140000_flowcrm.sql`), cartão em Integrações e botão na lista |
| Realtime (achado no E2E) | o supabase-js 2.118 que o `package.json` já pedia recusa dois assinantes no mesmo canal: a tela de busca com o formulário aberto quebrava. `uniqueChannel()` em `src/lib/realtime.ts` dá um nome por montagem aos 7 canais fixos |

| Conferência de 28/10 | `docs/CONFERENCIA-REVISAO.md` confere item a item. Sobras fechadas nela: `get-evolution-qrcode` só admin; etapa Equipe (convite) no assistente; 18 botões-ícone com `aria-label`; tipos de template "em breve" deixaram de aparecer; `/users` não manda o admin de volta ao painel antes de o papel carregar; datas ausentes não quebram Usuários e Convites; testes `apollo_test.ts` e jornadas E2E (j), (j'), (k), (l) |

Os E2E rodam com o Chrome instalado: `E2E_CHANNEL=chrome npm run test:e2e` (sem baixar o Chromium do Playwright).

**Fora, com motivo:** Nina (depende da entrada de leads do lado da Nina); rotação das chaves dos originais (contas dos
provedores, não código); aplicar migrations e deploy (Lovable Cloud); roteiro de teste logado (sem conta e sem banco
com as migrations novas).
