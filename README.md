# Prospecta AI

Plataforma de prospecção ativa para **empresas (B2B)** e **pessoas (B2C)**. Nasceu da unificação do
Prospecta AI B2B com o ProspectAI B2C. O que configurar depois do remix (rotinas automáticas e webhooks) está em
[`docs/IMPLANTACAO.md`](docs/IMPLANTACAO.md) e o design em [`docs/DESIGN.md`](docs/DESIGN.md).
Repositório: `viverdeia-solucoes/prospecta-ai`. Documentos internos do time ficam em `_interno/`, que não vai na cópia do membro.

## O que ela faz

| Etapa | Onde | O que acontece |
|---|---|---|
| Achar o público | Nova busca | Chat com IA ou formulário. Fontes B2B (Apollo, LinkedIn, Vibe, Crustdata, Google Maps, busca na web) e B2C (Instagram, grupos de Facebook, X, TikTok, Tavily, People Data Labs). Várias fontes de uma vez, com relatório do que cada uma achou ou por que falhou. |
| Completar o contato | Automático ou no detalhe | Site, Firecrawl, bio e link do perfil (grátis), depois a cascata paga de telefone na ordem que você escolher. |
| Organizar | Contatos e listas, Pipeline | Listas, status do lead, negócios com etapas, importação de CSV com mapeamento por IA, exportação. |
| Abordar 1 a 1 | Compor, Caixa de entrada, Enviados, Falhas | Três aberturas por contato geradas por IA, envio por WhatsApp (Evolution) ou e-mail (Resend), resposta em tempo real. |
| Abordar em escala | Campanhas, Motor de disparo, Follow-up, Fluxos | Disparo em lote com rotação de instância e mídia, voz (ElevenLabs), sequências de follow-up e fluxos conversacionais. |
| Medir | Analytics, Teste A/B | Respostas por campanha, contatos por fonte e por dia, custo por provedor (`provider_usage`). |

## Primeiro uso

1. O **primeiro cadastro vira administrador**. Depois disso o cadastro fecha; o admin convida pessoas ou
   reabre em Configurações › Geral › Acesso.
2. O assistente de configuração abre no Dashboard: público, Evolution API, instância de WhatsApp, fontes,
   cascata de telefone e e-mail. Tudo pode ser feito depois em Configurações.
3. As chaves dos provedores vão para `provider_secrets` e **nunca voltam para o navegador**. Cada chave é
   testada antes de ser salva.

## Stack

- Front: Vite + React 18 + TypeScript + shadcn/ui + TanStack Query (SPA).
- Backend: Lovable Cloud (Supabase). Migrations em `supabase/migrations/`, edge functions em `supabase/functions/`.
- Fluxo git-first: o código é escrito e versionado aqui; o Lovable só sincroniza e publica.

## Desenvolvimento

```sh
npm install
npm run dev            # http://localhost:8080
npx vitest run         # testes do front
npm run test:e2e       # 6 jornadas no Playwright, com Supabase simulado (sem backend)
cd supabase/functions && deno test --node-modules-dir=none --no-lock -A _shared/   # testes das functions
```

Sempre rode o Deno com `--node-modules-dir=none --no-lock`: sem isso ele reescreve o `node_modules` do Vite.

## Agendamentos

Fluxos com espera, follow-up e status das instâncias dependem de chamadas periódicas às functions
`check-flow-timeouts`, `broadcast-resume`, `followup-enroller`, `followup-processor` e `check-instances-status`.
Elas ligam sozinhas no fim do assistente de configuração inicial; como conferir e o SQL de reserva estão em
[`docs/IMPLANTACAO.md`](docs/IMPLANTACAO.md).

## Revisão de lançamento (27/10/2026)

O que entrou a partir da revisão dos dois originais:

- **Acesso:** só quem tem papel lê e grava (`is_member()`, migration `20261027100000`). Convite com papel em
  Usuários › Convidar: a pessoa cria a senha em `/auth?convite=1` com o mesmo e-mail.
- **Chaves:** Firecrawl e Google Maps (Places) entram por Configurações › Integrações, como os outros provedores.
  Nenhuma chave vem mais de variável de ambiente.
- **Apollo:** o "Testar" faz uma busca de 1 resultado e avisa quando o plano grátis bloqueia a API.
- **Recursos:** Configurações › Recursos liga e desliga abordagem, e-mail, validação de WhatsApp, campanhas e Flow CRM.
  Desligado some do menu, do Cmd+K e do assistente.
- **Assistente:** etapas seguem os recursos ligados; termina em "Gerar minha primeira lista"; "Sair e terminar depois"
  deixa o cartão "Configuração X de Y" no painel; "Refazer configuração inicial" em Configurações › Geral.
- **Ajuda:** `/ajuda` com FAQ e guias (`src/content/ajuda.ts`), e links "Como configurar" nas etapas.
- **Empresa por CNPJ:** botão "Completar por CNPJ" na lista (BrasilAPI, grátis): razão social, CNAE, porte, situação e sócios.
- **Modo avaliação:** Configurações › Geral, 20 contatos por busca. Analytics › Funil ganha "Consumo do mês por fonte".
- **Contato verificado:** "Verificar" na lista (domínio com MX, grátis; WhatsApp pela instância), selos na tabela e o
  filtro "Só contatos verificados" na exportação.
- **Flow CRM:** Configurações › Integrações › Flow CRM (URL e token no cofre) e "Enviar para o Flow CRM" na lista.
- **CORS:** `APP_ORIGIN` nos segredos das functions restringe a origem depois de publicar (sem a variável, aceita qualquer).

Depois de aplicar as migrations `20261027*` no Lovable Cloud, confira `src/integrations/supabase/types.ts` (regenerado)
e faça o deploy das functions novas: `cnpj-enrich`, `contact-verify`, `deliver-flowcrm`, além das alteradas.
