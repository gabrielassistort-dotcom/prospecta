# Conferência da revisão de lançamento · Prospecta AI unificado (28/10/2026)

**O que é.** A revisão de 27/10/2026 avaliou os dois originais (`viverdeia-solucoes/original-prospecta-ai-b2b` e
`...-solucao-b2c-de-prospeccao-ativa`) e listou 28 correções, 4 recursos obrigatórios, ajuda, módulos, concorrentes
e conexões. Este documento confere **cada ponto** contra o código do unificado em `juliapdealbuquerque/prospecta-ai`
(branch `main`), depois das correções de 27 e 28/10.

**Método.** Leitura do código, `grep` nas migrations e functions, testes automatizados e build. Nenhum banco vivo:
as conferências que a revisão faz por SQL (`pg_policies`, `pg_proc`, `diagnostico-seguranca.sql`, sonda externa) ficam
para depois de aplicar as migrations `20261027*` no Lovable Cloud. Onde a prova é só código, está escrito "código".

**Legenda.** ✅ feito · ◐ parcial · ⛔ decisão da dona (não feito de propósito) · ⏳ depende do ambiente vivo · n/a não existe no unificado.

## Resumo

| Ponto | Originais (revisão) | Unificado agora |
|---|---|---|
| Build e tipos | ESLint 408 e 95 erros · `npm ci` falha | `tsc` ok · `vite build` ok · ESLint **0 erros** (11 avisos de `react-refresh`) · `npm ci` ok (lockfile sincronizado) |
| Segurança | Reprovada nos dois | Sem policy pública, sem RPC de cofre aberta, 36 de 36 functions conferem quem chama, nenhum segredo versionado. **Veredito final só com o SQL no banco vivo** |
| Design System | 20% e 32,5% | 19,5/20 na autoavaliação abaixo (nota oficial é da mentora) |
| Cadastro / Vault / Onboarding | Não · Não · Não | Sim · Sim · Sim |
| Relatos a atender | 1 relato + 7 temas | 7 de 8 linhas cobertas (a unificação em si é o oitavo) |
| Onboarding | 33% e 46% | 11,5/12 (O9 parcial) |
| Módulos | sem escolha | 9 recursos com interruptor; só `entrega_nina` ficou fora |
| Recursos obrigatórios que faltam | 4 | 0 que faltam; B3 e B4 com ressalvas abaixo |
| Ajuda no produto | não tem | `/ajuda`: 12 perguntas, 10 guias, busca, links nas etapas; vídeos ainda vazios |
| Concorrentes | 3 must have faltando | CNPJ com sócios ✅ · verificação ✅ · LGPD ✅ · CRM via Flow CRM ✅ |
| Conexões | 0 de 2 | Flow CRM ✅ (teste vivo pendente) · Nina ⏳ (sem entrada do lado dela) |
| Testes | não citados | 99 unitários do front · 253 das functions · 14 jornadas E2E com Supabase simulado |

## Correções, por prioridade

| Item | Estado | Evidência no unificado | Observação |
|---|---|---|---|
| P0-1 · Vault aberto a visitante | n/a ✅ | não existe `get_vault_key`/`vault_*`; `provider_secrets` e `app_secrets` com `revoke all ... from anon, authenticated`; só o servidor lê (`_shared/providers/core.ts › getProviderKey`) | o unificado nunca teve o Vault do B2C |
| P0-2 · tabelas abertas a visitante | n/a ✅ | nenhuma policy `to public`/`to anon` em `supabase/migrations/`; `revoke all on public.* from anon` em `20261027100000_rls_por_papel.sql` | |
| P0-3 · chaves versionadas | ✅ | `git ls-files` sem `.claude/`, `.mcp.json`, `AUDIT.md`; `.env` só com `VITE_SUPABASE_*` (públicas) | **rotacionar as 5 chaves dos originais continua pendente** (contas dos provedores) |
| P0-4 · functions sem checar quem chama (B2C) | ✅ | `_shared/auth.ts › requireUser` / `requireUserOrService`; conferido function a function (tabela abaixo) | |
| P0-5 · cadastro aberto + 26 tabelas só com login + chaves em `app_settings` | ✅ | triggers `zzz_block_public_signup` e `on_auth_user_created` em `auth.users` (base + `20261027110000`); `is_member()` reescreve toda policy `true`/`auth.uid() is not null` (`20261027100000`); chaves migradas para `app_secrets` em `20261021170000:582` | prova das 23 tabelas só no banco vivo (`pg_policies`) |
| P0-6 · 21 functions sem checar quem chama (B2B) | ✅ | tabela abaixo; admin em `create/delete/update-evolution-*`, `get-evolution-qrcode` (fechado em 28/10) e `provider-connect`; cron por `cron_key_valid`; `flow-webhook` com token do cofre; `resend-webhook` com assinatura Svix; `unsubscribe` por token do contato | |
| P1-1 · ninguém vira admin (B2B) | ✅ | `handle_new_user` (1º = admin), `invites`, `signup_mode()` (`20261027110000`); `Auth.tsx` com `/auth?convite=1`; `InvitesCard` em Usuários e na etapa Equipe do assistente | E2E (f), (j), (j') |
| P1-2 · idem (B2C) | n/a ✅ | mesmo mecanismo | |
| P1-3 · chaves fora do cofre; Firecrawl e Maps pelo chat | ✅ | provedores `firecrawl` e `google_maps` (`20261027120000`, `src/lib/providers.ts:130,142`); `enabledProviderKey()` em `lead-search-execute`, `lead-search-recurring`, `scraping-execute`, `lead-enrich-ai`; `grep Deno.env.get("FIRECRAWL\|GOOGLE_MAPS"` = 0; conector do Lovable removido (Places API direto) | |
| P1-4 · Apollo grátis diz "ok" | ✅ | `testApollo` faz `mixed_people/api_search` com `per_page: 1` e grava `plan_ok` (`_shared/providers/apollo.ts`); aviso no `ProviderCard`; `source_reports` por fonte em `LeadSearchDetail` e `SearchHistory` | teste `apollo_test.ts` cobre 403 e 200 |
| P1-5 · vitrine promete o que o menu esconde | ◐ ⛔ | "Evo Disparo" = 0 ocorrências; README reescrito; campanhas, fluxos, follow-up, vozes e A/B **ficaram**, atrás do recurso `whatsapp_envio` (desligado por padrão, com o aviso de bloqueio) | a revisão recomendava apagar; decisão da dona |
| P1-6 · Finalizar preso à Apollo (B2C) | n/a ✅ | `StepFinish` não exige chave; etapas opcionais têm Pular | |
| P1-7 · onboarding sem retomada | ✅ | `SetupWizard.tsx`: etapas por recurso, "Sair e terminar depois", erro real no toast (`Não salvou: …`), "Gerar minha primeira lista" → `/scraping?exemplo=1`; `SetupChecklist` no painel; "Refazer configuração inicial" em Configurações › Geral | |
| P1-8 · ajuda | ✅ | `src/content/ajuda.ts` (12 FAQ, 10 guias), `/ajuda` e `/ajuda/:slug`, item "Ajuda" no menu e no Cmd+K, "Como configurar" nas etapas | E2E (l) |
| P1-9 · módulos | ✅ | `app_modules` (`20261027130000`), `src/lib/modules.ts`, `useModules`, `filterNavGroups`, Configurações › Recursos, etapa "O que você quer usar" | `modules.test.ts`; E2E (k) |
| P2-1 · tokens, claro, Geist | ✅ | 1.146 usos de `--via-*`; `:root` claro, escuro só por `data-theme`; Geist e Geist Mono em `index.css` (Inter/JetBrains = 0) | |
| P2-2 · paleta, emoji, Sparkles, pills, pesos | ✅ | cores banidas 0 · emoji 0 (✓✓ e ✕ são status do WhatsApp) · Sparkles 0 · `font-bold` 0 · `border-l-[248]` 0 · badge 11px peso 500 · 53 botões-ícone, todos com rótulo (18 recebidos em 28/10) | `uppercase` só em eyebrow e cabeçalho de tabela, padrão do DS |
| P2-3 · logo, favicon, og do Lovable | ✅ | `BrandLogo` com o monograma VIA, `favicon` = `/brand/via-icon.png`, `og:image` e `twitter:image` próprias, `<title>` Prospecta AI | |
| P2-4 · filtro de idade falso | ✅ | não existe `age_range` nem "Faixa etária" | |
| P2-5 · Maps no bundle, bucket público, `has_role`/`get_campaign_response_stats` para anon | ✅ | sem chave de navegador no `.env`; bucket privado e leitura por papel (`20261027100000`); `revoke ... has_role ... from public, anon` e `get_campaign_response_stats` idem | o `update storage.buckets` pode ser recusado pelo migrador: o bucket já está privado no banco vivo (roadmap) |
| P2-6 · `app-config` sem admin, CORS `*` | ✅ | preferências só admin (RLS de `app_settings`); `corsHeaders` único por `APP_ORIGIN` (`_shared/auth.ts`) | gravar `APP_ORIGIN` depois de publicar |
| P2-7 · dependências com falhas | ◐ | `npm audit fix` aplicado; restam 3 (zod 4, react-router 7) que exigem versão maior | troca de major fica para depois do lançamento |
| P3-1 · `npm ci` falha | ✅ | lockfile regenerado; `npm ci --dry-run` sem "Missing" | |
| P3-2 · ESLint | ✅ | 0 erros; 11 avisos (`react-refresh/only-export-components` em arquivos do shadcn, 1 `exhaustive-deps` antigo) | |
| P3-3 · arquivos alheios | ✅ | sem `.firecrawl/`, `AUDIT.md`, `.lovable/`, `supabase/.temp/` | |
| P3-4 · opções que não fazem nada | ✅ | sem `export_to_crm`/`webhook_url`; filtro de tipo de template "em breve" deixou de aparecer (`CampaignWizard.tsx`) | |
| P3-5 · órfãs | ✅ | sem `facebook-discovery`, `AbordagemPage`; `Index.tsx` do Lovable apagado | |
| P3-6 · bundle | ✅ | 28 rotas em `React.lazy`; 156 arquivos; maior: App 494 KB, Messages 455 KB, gráficos 350 KB | |

**Quem chama cada function** (`grep` em 28/10): `requireUser` em `cnpj-enrich`, `contact-verify`, `deliver-flowcrm`,
`email-send`, `generate-opener`, `outreach-send`, `provider-connect`, `test-elevenlabs-tts` e nas de instância (com
`isAdmin`); `requireUserOrService` (usuário, service role ou chave do cron) nas demais 20; `flow-webhook` por
`isValidWebhookToken`; `resend-webhook` por Svix; `unsubscribe` por `unsubscribe_token`. Nenhuma sem checagem.

## Relatos de usuários

| Relato | Estado | Onde |
|---|---|---|
| Autoescola: idade e menores de 18 | ✅ | sem filtro de idade; FAQ "Dá para buscar pessoas por idade?" com a saída (anúncio + TypeFlow + Nina) |
| Apollo grátis volta vazio | ✅ | sonda do plano no Testar; relatório por fonte no histórico; FAQ 3 e guia "Chave da Apollo" |
| Assistente não abre / virar admin pelo Lovable | ✅ | 1º cadastro vira admin no trigger; assistente abre para o admin |
| Firecrawl pelo chat do agente | ✅ | provedor com cartão em Integrações |
| Evolution leva a bloqueio | ◐ ⛔ | disparo atrás do recurso desligado por padrão, com teto, aquecimento, janela e pausa; FAQ 6 recomenda a Nina |
| Fluxo errado B2B/B2C, link, lock | ✅ | app único com público por recurso; link e lock são operação |
| IA gastando créditos do Lovable | ✅ | FAQ 9 |
| CRM e prospecção num sistema só | ✅ | "Enviar para o Flow CRM" na lista |
| Enriquecimento Apollo não chamava | n/a | o unificado enriquece por `contact-enrich`/`lead-enrich-ai` depois da busca |

## Design System (autoavaliação)

| # | Estado | Evidência |
|---|---|---|
| D01 Tokens | ✅ | 1.146 usos de `--via-*`, `src/styles/via/` |
| D02 Tema mapeado | ✅ | nomes do shadcn apontam para os tokens em `index.css` (DESIGN.md) |
| D03 Geist | ✅ | `@font-face` Geist e Geist Mono; Inter/JetBrains = 0 |
| D04 Paleta | ✅ | 0 classes amber/yellow/orange/pink/purple/violet/indigo/cyan/fuchsia/lime/emerald/teal/rose/sky |
| D05 Semânticas | ✅ | `pill--danger` 18 (erro/falha), `pill--success` 7 (conectado/verificado), `text-warning` 5 (avisos), status de busca em navy |
| D06 Light-first | ✅ | `data-theme="light"` no `index.html`; escuro só por `data-theme="dark"` |
| D07 Hex no código | ◐ | 1 fora do preview do WhatsApp (`flow/HelperLines.tsx:41`, linha-guia do editor); 30 no preview, que imita o WhatsApp |
| D08 Pill | ✅ | `badge.tsx`: `text-[11px] font-medium`, `whitespace-nowrap`, sem uppercase |
| D09 CTA primário | ✅ | `bg-primary` (navy), peso 500 |
| D10 Pesos | ✅ | `font-bold/extrabold/black` = 0 |
| D11 Cards | ✅ | `glass-card` hairline; `border-l-[248]` = 0 |
| D12 Tabelas e dados | ✅ | gráficos pela rampa `--via-chart-1..5` (`chartTheme.ts`), com rótulo |
| D13 Ícones | ✅ | Lucide; Sparkles = 0 |
| D14 Emoji | ✅ | 0 (✓✓/✕ são status de entrega) |
| D15 Logo | ✅ | `BrandLogo`, favicon e og próprios |
| D16 Estados | ✅ | `focus-visible` e `hover` no `button.tsx` |
| D17 Acessibilidade | ✅ | 53 botões-ícone, 53 com `aria-label`/`title` |
| D18 Voz | ✅ | "!" = 0; "Evo Disparo" = 0 |
| D19 Vazios, erro, loading | ✅ | `RouteFallback`, estados vazios nas listas, erro por fonte na busca |
| D20 Raios | ✅ | `--radius: 0.875rem` (14px = `--via-radius-md` do DS; a revisão citava 12px, o DS define 14) |
| **Nota** | **19,5/20** | |

## Núcleo e módulos

| Recurso | Chave | Padrão | Liga | Desliga |
|---|---|---|---|---|
| Empresas (B2B) | `b2b` | ligado | opção Empresas na busca | some o público |
| Pessoas (B2C) | `b2c` | ligado | opção Pessoas na busca | some o público |
| Enriquecimento | `enriquecimento` | ligado | etapa Telefone, seções Empresa e Telefone em Integrações, botão Enriquecer | somem |
| Pipeline | `pipeline` | ligado | menu Pipeline | some |
| Abordagem 1 a 1 | `abordagem` | desligado | Compor, Caixa de entrada, Enviados, Falhas, Tarefas | somem |
| Envio por e-mail | `email` | desligado | etapa E-mail, seção E-mail em Integrações, webhook do Resend | somem |
| Validação de WhatsApp | `validacao_whatsapp` | desligado | Instâncias; WhatsApp no Verificar | somem |
| Campanhas por WhatsApp | `whatsapp_envio` | desligado, com aviso | Campanhas, Motor, Modelos, Follow-up, Fluxos, Vozes, Teste A/B, Instâncias | somem |
| Enviar para o Flow CRM | `entrega_flowcrm` | desligado | cartão em Integrações, botão na lista | somem |
| Enviar para a Nina | — | — | **não entrou**: a Nina ainda não tem entrada de lead | — |

`b2b`/`b2c` seguem "Quem você prospecta" (Configurações › Geral). As três dependências indevidas da revisão não existem:
Evolution só aparece com um recurso de WhatsApp ligado; Firecrawl tem cartão; nenhuma fonte é obrigatória.

## Onboarding

| # | Estado | Evidência |
|---|---|---|
| O1 Aparece sozinho | ✅ | abre para o admin uma vez por sessão; depois o cartão "Configuração X de Y" (`Dashboard.tsx`, `SetupChecklist`) |
| O2 Cobre tudo | ✅ | público, recursos, Evolution, instância, fontes + empresa, telefone, e-mail, equipe |
| O3 Retomável | ✅ | Anterior, Pular, "Sair e terminar depois", "Refazer configuração inicial" |
| O4 Ensina | ✅ | "Onde pegar a chave" em cada cartão; "Como configurar" leva ao guia |
| O5 Testa | ✅ | Testar por chave; Apollo com sonda do plano |
| O6 Não trava | ✅ | Finalizar sempre habilitado; etapas opcionais |
| O7 Valor rápido | ✅ | "Gerar minha primeira lista" abre a busca com IA já escrita (10 contatos); a busca roda ao confirmar, não sozinha |
| O8 Progresso visível | ✅ | stepper e cartão no painel |
| O9 Linguagem leiga | ◐ | explicações em cada etapa ("servidor que conecta um número de WhatsApp ao app"), mas os campos mantêm "API key"/"instância", sem glossário |
| O10 Erros com saída | ✅ | erro real do banco no toast |
| O11 Escolha de módulos | ✅ | etapa "O que você quer usar" |
| O12 Recursos nas Configurações | ✅ | aba Recursos |
| **Nota** | **11,5/12** | |

Melhorias sugeridas: 1 primeira lista ✅ (prefill, não execução automática) · 2 teste real da Apollo ✅ · 3 checklist ✅ ·
4 sair e retomar ✅ · 5 glossário ◐ · 6 custo antes de configurar ✅ (linha de preço em cada cartão; limites "a confirmar
com a dona" no FAQ 4) · 7 convite da equipe como etapa ✅ (etapa Equipe, opcional).

## Recursos obrigatórios

| | Estado | Evidência | Ressalva |
|---|---|---|---|
| B1 Supressão e descadastro | ✅ | `suppression_list`, `is_suppressed`, `detectOptOut`, `List-Unsubscribe` e `unsubscribe`, botão "Não contatar", painel de supressão com importação | já existia no unificado |
| B2 Empresa por CNPJ com sócios | ✅ | `cnpj-enrich` (BrasilAPI, `upsert_company`, sócios em `decisores`); "Completar por CNPJ" na lista; empresa inapta barrada no envio | teste vivo pendente (BrasilAPI limita por IP) |
| B3 Primeira lista sem chave paga e consumo | ✅ | Modo avaliação (20 por busca) em Configurações › Geral e no assistente; "Consumo do mês por fonte" em Analytics › Funil | a revisão pedia "Configurações › Consumo"; ficou junto do custo por provedor |
| B4 Contato verificado | ✅ | `contact-verify` (MX pela DNS da Cloudflare; WhatsApp pela instância), selos na lista, "Só contatos verificados" na exportação, `verified_only` na entrega | ZeroBounce continua opcional e paga |

## Ajuda no produto

| # | Estado | Evidência |
|---|---|---|
| A1 Central | ✅ | `/ajuda` |
| A2 FAQ | ✅ | 12 perguntas, em acordeão com busca |
| A3 Guias | ✅ | 10 guias com passo a passo (`/ajuda/:slug`) |
| A4 Vídeos | ◐ | campo `video` pronto para o player do Panda; nenhum gravado |
| A5 Contextual | ✅ | "Como configurar" nas etapas de fontes, telefone, e-mail e Evolution |
| A6 Conteúdo correto | ◐ | escrito a partir do código; preços e limites dos planos grátis são os dos cartões de provedor, a conferir pela dona |
| A7 Fácil de achar | ✅ | menu Geral › Ajuda e Cmd+K |

## Concorrentes: a coluna "Nós", atualizada

| Recurso | Agora |
|---|---|
| Base própria | ❌ (decisão: fontes de terceiros com a chave do cliente) |
| Linguagem natural | ✅ chat de IA |
| Filtros | ◐ sem idade (de propósito) |
| Pessoas físicas | ✅ |
| Decisores | ✅ Apollo e, por CNPJ, o quadro de sócios |
| Cascata | ✅ |
| Verificação | ✅ WhatsApp pela instância, e-mail por ZeroBounce ou MX |
| CRM | ✅ Flow CRM (saída); sem sincronização de volta |
| API / MCP | ❌ (decisão) |
| Sequências | ◐ follow-up atrás do recurso de campanhas; Nina recomendada |
| Extensão | ❌ (decisão) |
| LGPD | ✅ supressão, descadastro, base legal, pessoa física sem consentimento fora de campanha |

## Conexões

| De → Para | Estado |
|---|---|
| Prospecta → Flow CRM | ✅ `deliver-flowcrm` (`contact.upsert`, Bearer `fcrm_`, lotes, pula suprimidos e opt-out, `verified_only`); cartão com Testar; botão na lista. ⏳ teste com um Flow CRM real |
| Prospecta → Nina | ⏳ depende da entrada de lead da Nina; hoje, CSV |

## Segurança: os achados, um a um

| Achado | Unificado |
|---|---|
| CRÍTICO B2C · Vault aberto | n/a: sem RPCs de cofre; segredos só no servidor |
| CRÍTICO B2C · tabelas abertas | n/a: nenhuma policy pública; anon sem privilégio |
| CRÍTICO B2C · functions sem checagem; webhooks sem segredo | ✅ 36 de 36 conferem; webhook da Evolution com token do cofre; Resend com Svix |
| ALTO B2C · chaves versionadas | ✅ nenhuma; **rotação nas contas pendente** |
| CRÍTICO B2B · cadastro aberto + policies só login + chaves em `app_settings` | ✅ triggers de cadastro; `is_member()`; chaves no `app_secrets`/`provider_secrets` |
| CRÍTICO B2B · 21 functions sem checagem | ✅ idem; QR code agora só admin |
| MÉDIO B2B · chave do Maps no bundle | ✅ não existe; Places API com chave do cofre |
| MÉDIO B2B · bucket público | ✅ privado e leitura por papel; URL assinada |
| MÉDIO B2C · `app-config` sem admin | n/a: preferências só admin |
| MÉDIO · dependências | ◐ 3 restantes exigem versão maior |
| BAIXO · `has_role`/`get_campaign_response_stats` para anon | ✅ revogados |
| BAIXO · CORS `*` | ✅ por `APP_ORIGIN` |

**Veredito possível hoje:** aprovado no código. O veredito de segurança da revisão só fecha com `diagnostico-seguranca.sql`
e a sonda externa rodando contra o banco com as migrations `20261027*` aplicadas.

## Roteiro de teste logado: o que já está coberto

| Passo | Cobertura | Como |
|---|---|---|
| 1 Remix sem pedir chave pelo chat | ⏳ | Lovable |
| 2 Primeiro acesso vira admin e abre o assistente | ✅ | E2E (f) |
| 3 Setup com "Os dois" e etapas por recurso | ✅ código | `modules.test.ts › buildSteps` |
| 4 Apollo grátis avisa no Testar | ✅ | `apollo_test.ts` |
| 5 Concluir com uma fonte só | ✅ código | `StepFinish` sem trava |
| 6 e 7 Buscas de Empresas e Pessoas | ⏳ | chaves reais |
| 8 Verificar contatos e filtro | ✅ parcial | `contact-verify/index_test.ts`; filtro `VERIFIED_OR` |
| 9 Não contatar some da exportação e das entregas | ✅ | E2E (d) e (d'); `deliver-flowcrm` pula suprimidos |
| 10 Entrega ao Flow CRM | ✅ parcial | `deliver-flowcrm/index_test.ts`; ⏳ Flow CRM real |
| 11 Convite entra como Usuário | ✅ parcial | E2E (j) cria o convite; (j') abre o formulário; o aceite é o trigger no banco ⏳ |
| 12 Cadastro sem convite é recusado | ⏳ | trigger `block_public_signup` no banco |
| 13 Chaves só com 4 dígitos; desligar Pessoas | ✅ | `key_hint`/`app_secret_status`; E2E (k) |
| 14 Ajuda com busca "Apollo" | ✅ | E2E (l) |
| 15 SQL e sonda externa | ⏳ | banco vivo |

## Fora desta conferência, com motivo

- **Rotacionar as chaves dos originais** (Apollo, PDL, Apify, Tavily, CrustData): contas dos provedores.
- **Aplicar as 5 migrations, deploy das functions, `APP_ORIGIN`, rotinas do cron**: Lovable Cloud (roadmap).
- **Nina**: sem entrada de lead do lado dela.
- **Campanhas, fluxos e follow-up**: mantidos atrás de recurso desligado, contra a recomendação de apagar. Decisão da dona.
- **Glossário e vídeos** da ajuda: conteúdo a produzir.

## Observação para a planilha "Revisão Soluções"

Solução unificada (`juliapdealbuquerque/prospecta-ai`) conferida ponto a ponto contra a revisão de 27/10: dos 28 itens, 25 feitos,
2 parciais (dependências que exigem versão maior; glossário do onboarding) e 1 decisão da dona (campanhas mantidas atrás de
recurso desligado). Segurança sem policy pública, sem RPC de cofre, 36 functions conferindo quem chama, sem segredo versionado;
veredito final depende do SQL no banco vivo depois das migrations. Cadastro com primeiro admin e convite com papel; chaves só no
cofre, inclusive Firecrawl e Maps; Apollo avisa o plano no Testar. Recursos ligáveis, assistente por recurso com primeira lista e
retomada, ajuda com 12 perguntas e 10 guias, CNPJ com sócios, modo avaliação, contato verificado e entrega ao Flow CRM. DS 19,5/20
e onboarding 11,5/12 na autoavaliação. Pendente da dona: rotacionar as chaves dos originais, aplicar migrations e deploy no
Lovable, gravar `APP_ORIGIN`, testar Flow CRM real e decidir a Nina.
