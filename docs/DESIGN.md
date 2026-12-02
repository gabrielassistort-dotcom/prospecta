# Design · Prospecta AI

O app segue o **design system da Viver de IA** (https://viver-de-ia-ds.vercel.app · repositório
`rafaelmilagre7/viver-de-ia-ds`). Os arquivos oficiais do plugin `viver-de-ia-design` (commit `38176c8`,
02/11/2026) estão copiados em `src/styles/via/`: `tokens.css` (= `colors_and_type.css`), `surfaces.css`,
`data.css` e `material.css` (o aro especular da library). Os nomes do shadcn (`primary`, `card`, `muted`,
`accent`...) apontam para esses tokens em `src/index.css`, então um componente shadcn novo herda o DS sem ajuste.
A camada própria do app (logo em vetor, animações do onboarding, item de menu, rótulo de grupo) fica em
`src/styles/via/app.css`; a tela de acesso em `src/styles/via/auth.css`.

## Regras que não se negociam

1. **Claro primeiro.** Off-white é a tela, com a atmosfera navy no canto (`body`). Navy `#0A1F3B` é a única
   cor de marca. O escuro é escolha do usuário (`data-theme="dark"`), nunca o ponto de partida.
2. **Paleta restrita.** Sem dourado, âmbar, amarelo, roxo, ciano, magenta ou neon. Coral (`destructive`) só
   para erro e ação destrutiva. Verde (`--via-success`) só para presença ao vivo. "Ativo/conectado" é navy.
   Gráfico e palco usam `--via-data-1` / `--via-data-2`, a régua validada do DS (nunca uma terceira cor).
3. **Geist** como família única; **Geist Mono** em números, horários e código. Sem itálico. Títulos peso 500.
4. **Vidro por elevação, quatro materiais** (`--via-material-<chrome|regular|thick|control>-*`):
   - *chrome* na sidebar e na barra do celular (`.ds-chrome`);
   - *regular* só onde o DS manda: card de métrica (`.ds-glass`, com atmosfera e aro especular);
   - *thick* em tudo que flutua: diálogo, gaveta, menu, select, popover, toast (`.ds-float`), scrim `.ds-scrim`;
   - *control* em campo (`.ds-field`) e nos botões que continuam com caixa (ícone, gatilho de menu).
   Card de conteúdo (`<Card>`, `.glass-card`) é **papel**: superfície sólida, hairline e assento de 1px.
   Vidro nunca em tabela densa nem card dentro de card.
5. **Hover sobe e ganha luz** (`.lift`: `translateY(-2px)` + sombra pela tinta navy). Barra lateral colorida,
   anel colorido em avatar e bolinha decorativa em pill são banidos.
6. **Pill canônica**: 11px, minúscula, peso 500, raio 999 (`<Badge>`, `.pill`, `.badge-status`).
7. **Um destaque navy por tela** (`.via-hero-navy`, o card navy do DS) para o próximo passo.
8. **Banidos**: Sparkles, emoji decorativo, CAPS em botão, sombra preta genérica (sempre `--via-shadow-ink-*`),
   borda grossa como contorno de card, raio em px cru (sempre `--via-radius-*`).

## Marca

- Logo oficial em vetor: `components/brand/via-logo.tsx` (porta da `BrandLogo` da library; caminhos em
  `via-logo-paths.ts`). Lockup = monograma VIA + "VIVER DE IA"; `monoOnly` só na sidebar recolhida.
- `components/layout/BrandLogo.tsx` põe o nome do produto ("PROSPECTA AI", caps 11px) embaixo do lockup.
  A marca é a Viver de IA; o app é o produto.
- Tinta do logo `#010F1D` no claro, branco no escuro e sobre navy (`.via-brand-logo--*`). Nunca recolorir
  por CSS fora dessas variantes.
- Favicon, og e ícone do app: `public/brand/` (monograma VIA).

## Peças prontas

| Uso | Onde |
| --- | --- |
| Cabeçalho de página (eyebrow, título, ações) | `components/layout/PageHeader.tsx` |
| Métrica em vidro (North Star no 1º da fileira) | `components/layout/MetricCard.tsx` |
| Marca | `components/layout/BrandLogo.tsx` · `components/brand/via-logo.tsx` |
| Moldura (sidebar chrome, drawer no celular, container 1152px) | `components/AppLayout.tsx` · `components/AppSidebar.tsx` |
| Telas de acesso (login, 404, descadastro) | `components/auth/AuthShell.tsx` · `LoginStage.tsx` |
| Busca Cmd+K e tema | `components/layout/CommandPalette.tsx` · `lib/theme.ts` |
| Menu (fonte única para sidebar e Cmd+K) | `lib/navigation.ts` |
| Card clicável que sobe 2px | `lift` |
| Linha de lista que lava de navy | `row-wash` (`data-selected="true"` para a selecionada) |
| Rótulo de seção | `eyebrow` |
| Logos de ferramentas (provedores, canais) | `components/brand/brand-icon.tsx` · `public/brand/marcas` |

| Elemento | Classe |
| --- | --- |
| Título de página | `PageHeader` (30px, peso 500, tracking -0.025em) |
| Título de card | `CardTitle` (16px, peso 500, tracking -0.015em) |
| Número de métrica | `text-[32px] font-medium tracking-[-0.035em] tabular-nums` |
| Meta / data | `font-mono text-[13px] text-[var(--via-text-soft)]` |
| Corpo | `text-[13px]` a `text-[14px]`, `text-muted-foreground` para o secundário |

Raios: botão e pill `--via-radius-pill`, campo `--via-radius-md`, card `--via-radius-lg`, painel grande
`--via-radius-xl`, palco do login `--via-radius-2xl`; filho um degrau abaixo do pai. Movimento só em
`transform` e `opacity`, nas durações dos tokens (`--via-dur-quick/base/panel`, press `--via-dur-press`);
`prefers-reduced-motion` vira crossfade curto (já nos tokens).

## Camada de produto (`src/index.css`, fim do arquivo)

Regras que valem para toda tela e vencem as utilities do Tailwind: uma ação navy por tela (secundárias viram
texto sublinhado), destrutivo em contorno fora do diálogo, mínimo de 13px em conteúdo, KPI sem ícone com o
primeiro da fileira em destaque, primário invertido dentro do bloco navy.

## Atualizar os tokens

Quando o DS mudar, copie de novo `colors_and_type.css` (como `tokens.css`), `surfaces.css` e `data.css` de
`viver-de-ia-ds/plugins/viver-de-ia/skills/viver-de-ia-design/`, e `src/lib/_shared/material.css`, para
`src/styles/via/`. Depois confira: os triplets HSL de `src/index.css` contra `--via-*`, e que todo
`--via-*` usado em `src/` continua definido (`grep -rhoE -- "--via-[a-z0-9_-]+" src | sort -u`).
