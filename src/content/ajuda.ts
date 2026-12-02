import { NINA_VISIVEL, WHATSAPP_OFICIAL_VISIVEL } from "@/lib/modules";

// Trecho que só entra no texto quando a Nina Zernio está na tela (NINA_VISIVEL).
const comNina = (trecho: string): string => (NINA_VISIVEL ? trecho : "");

// Central de ajuda do Prospecta AI. Só texto: quem mantém o produto edita aqui, sem mexer em tela.
// Cada guia tem um slug (/ajuda/<slug>) e pode ganhar um vídeo (URL do player do Panda) quando existir.

export interface FaqItem {
  id: string;
  pergunta: string;
  resposta: string;
  /** Guia relacionado (slug). */
  guia?: string;
}

export interface Guia {
  slug: string;
  titulo: string;
  resumo: string;
  passos: string[];
  /** Observações curtas no fim do guia. */
  notas?: string[];
  /** URL do vídeo (player do Panda). Vazio até gravar. */
  video?: string;
}

export const AJUDA_ATUALIZADO_EM = "2026-10-27";

export const FAQ: FaqItem[] = [
  {
    id: "chaves",
    pergunta: "Preciso de todas as chaves?",
    resposta:
      "Não. Você precisa de pelo menos uma fonte de dados. Para Empresas: Apollo, Firecrawl, Crustdata ou People Data Labs. Para Pessoas: Apify (Instagram, TikTok, X, grupos de Facebook, Google Maps e LinkedIn), Tavily ou People Data Labs. Telefone pago, e-mail, WhatsApp e dados da empresa pelo Google Maps são opcionais e podem ser ligados depois.",
    guia: "fontes",
  },
  {
    id: "onde-chaves",
    pergunta: "Onde coloco as chaves?",
    resposta:
      "Em Configurações › Integrações, ou no assistente de configuração inicial. Cada chave é testada no provedor antes de ser guardada, fica só no servidor e nunca volta para a tela: você vê apenas os 4 últimos caracteres. Nunca mande uma chave pelo chat do Lovable; se o agente pedir, pule.",
    guia: "primeiro-acesso",
  },
  {
    id: "apollo-vazio",
    pergunta: "O teste da Apollo deu certo, mas a busca voltou vazia. Por quê?",
    resposta:
      "O plano grátis da Apollo valida a chave, mas bloqueia a busca pela API. O botão Testar faz uma busca de 1 resultado e avisa quando o plano não libera; e o histórico da busca mostra, por fonte, quantos contatos vieram e o motivo da falha. Use outra fonte ou assine um plano pago da Apollo.",
    guia: "apollo",
  },
  {
    id: "custo",
    pergunta: "Quanto custa usar?",
    resposta:
      "O app não cobra por busca. Você paga direto às ferramentas que ligar, cada uma com o próprio plano grátis: Apify (Starter US$ 19/mês), Tavily (1.000 créditos grátis por mês), Firecrawl (500 créditos), Resend (3.000 e-mails por mês), ZeroBounce (100 verificações por mês), People Data Labs (mínimo US$ 98/mês) e Apollo (busca pela API só em plano pago). A IA do app usa os créditos do seu plano Lovable. Em Analytics › Funil você vê o custo por provedor e por reunião. Confira os valores atuais no site de cada provedor.",
  },
  {
    id: "empresas-pessoas",
    pergunta: "Qual a diferença entre Empresas e Pessoas?",
    resposta:
      "Empresas (B2B) encontra companhias e seus decisores por cargo, senioridade, setor e porte, com e-mail corporativo. Pessoas (B2C) encontra profissionais liberais, criadores e consumidores por profissão, cidade, interesse e presença digital, com Instagram e telefone na bio. Você escolhe em Configurações › Geral › Quem você prospecta, e pode usar os dois.",
  },
  {
    id: "whatsapp",
    pergunta: "Posso enviar mensagens pelo WhatsApp direto do app?",
    resposta:
      "Pode, pela Evolution API, que é uma conexão não oficial. Para reduzir o risco de bloqueio o app aplica teto diário por número com aquecimento (20, 40 e depois 80 por dia), janela de horário, pausa automática quando os pedidos de saída passam de 5% e supressão de quem pediu para sair. Mesmo assim o risco existe." + comNina(" Para conversar com leads em escala, prefira a Nina, que usa a API oficial."),
    guia: "whatsapp",
  },
  {
    id: "idade",
    pergunta: "Dá para buscar pessoas por idade, por exemplo jovens de 17 e 18 anos?",
    resposta:
      "Não. As fontes não informam idade de forma confiável, e prospectar menores de 18 anos é vedado pela LGPD (art. 14). Para esse público, use anúncios com segmentação por idade e capte os interessados com o TypeFlow" + comNina(" e a Nina") + ".",
  },
  {
    id: "equipe",
    pergunta: "Como convido minha equipe?",
    resposta:
      "Em Usuários › Convidar: informe o e-mail e o papel (Admin ou Usuário) e copie o link. A pessoa abre o link, cria a senha com o mesmo e-mail e entra direto, sem confirmação por e-mail. O convite vale 7 dias. Usuário vê os próprios leads e os sem dono; Admin vê tudo e muda configurações.",
    guia: "equipe",
  },
  {
    id: "ia-parou",
    pergunta: "A IA parou de responder ou o app ficou lento.",
    resposta:
      "Confira os créditos do seu plano Lovable em Settings › Plans. O chat de busca, as aberturas e o mapeamento de CSV usam esses créditos. Banco pausado por falta de crédito volta ao recarregar.",
  },
  {
    id: "flowcrm-nina",
    pergunta: NINA_VISIVEL ? "Como levo a lista para o Flow CRM ou para a Nina?" : "Como levo a lista para o Flow CRM?",
    resposta:
      "Para o Flow CRM: informe a URL e o token em Configurações › Integrações › Flow CRM e salve. O envio liga sozinho e o botão Enviar para o Flow CRM aparece na lista. Os contatos chegam com a tag prospecção." + comNina(" Para a Nina: informe a URL da entrada de leads e a chave da Nina em Configurações › Nina Zernio e salve. Use o botão Enviar para a Nina na lista, ou ligue Aquecer com a Nina na lista ou na pasta para o envio sair sozinho. A Nina manda o primeiro contato pelo WhatsApp oficial e assume a conversa quando a pessoa responder."),
    guia: NINA_VISIVEL ? "nina" : "flowcrm",
  },
  {
    id: "pessoa-fisica",
    pergunta: "Posso prospectar pessoas físicas a frio?",
    resposta:
      "Só com base legal, como legítimo interesse documentado, e oferecendo saída. O app registra a base legal de cada contato, suprime quem responder sair ou parar, tira de tudo quem clicar em descadastrar no e-mail, e não coloca pessoa física sem consentimento em campanha em massa: ela vai para a abordagem 1 a 1 ou para uma tarefa manual.",
  },
  {
    id: "recursos",
    pergunta: "Como ligo ou desligo partes do app?",
    resposta:
      "Em Configurações › Recursos. Buscar, organizar e exportar são o núcleo e ficam sempre. Abordagem 1 a 1, e-mail, validação de WhatsApp, campanhas e a entrega ao Flow CRM podem ser ligados ou desligados: o que está desligado some do menu e do assistente, sem apagar nada.",
    guia: "recursos",
  },
  {
    id: "glossario",
    pergunta: "O que querem dizer os termos técnicos do app?",
    resposta:
      "Chave de acesso (API key): a senha que a ferramenta (Apollo, Apify, Tavily…) dá para o app usar a sua conta; ela fica guardada no servidor. Evolution API: servidor que conecta um número de WhatsApp ao app. Instância: cada número de WhatsApp conectado pela Evolution. Apify: serviço que lê Instagram, Google Maps, LinkedIn e TikTok. Tavily: busca na web. People Data Labs (PDL): base de perfis profissionais. Firecrawl: lê o site de uma empresa. Webhook: endereço que outra ferramenta chama para avisar o app de algo (por exemplo, uma resposta no WhatsApp). Enriquecimento: completar telefone, e-mail e redes de um contato já encontrado.",
  },
];

const TODOS_GUIAS: Guia[] = [
  {
    slug: "primeiro-acesso",
    titulo: "Primeiro acesso e configuração inicial",
    resumo: "Do cadastro à primeira lista, em uma sentada.",
    passos: [
      "Abra o app e crie o primeiro acesso: esse cadastro vira administrador. Depois disso o cadastro fecha e só entra quem for convidado.",
      "O assistente abre no painel. Escolha quem você prospecta: Empresas, Pessoas ou os dois.",
      "Marque o que você quer usar: enriquecimento, pipeline, abordagem 1 a 1, e-mail, validação de WhatsApp, campanhas, Flow CRM" + comNina(", Nina") + ". As etapas seguintes só pedem as chaves do que está ligado.",
      "Conecte ao menos uma fonte de prospecção. Cada chave tem o botão Testar e o link de onde pegar.",
      "Se ligou algo de WhatsApp, informe a URL e a chave do seu servidor Evolution e conecte uma instância lendo o QR code.",
      "Termine em Gerar minha primeira lista: a busca com IA abre com um exemplo de 10 contatos. Confirme e veja a lista com o relatório por fonte.",
      "Saiu no meio? O painel mostra Configuração X de Y com o que falta e o botão Continuar. Para refazer tudo: Configurações › Geral › Refazer configuração inicial.",
    ],
    notas: ["As chaves ficam no servidor e a tela mostra só os 4 últimos caracteres."],
  },
  {
    slug: "apollo",
    titulo: "Chave da Apollo",
    resumo: "Para Empresas: pessoas por cargo, senioridade e empresa, com e-mail corporativo e celular.",
    passos: [
      "Crie a conta em apollo.io e confira o plano: a busca pela API exige plano pago. No grátis a chave vale, mas a busca não roda.",
      "Em Settings › Integrations › API Keys, crie uma chave e copie.",
      "No app, Configurações › Integrações › Apollo: cole a chave e clique em Conectar. O teste faz uma busca de 1 resultado e avisa se o plano bloqueia.",
      "Ligue a fonte Apollo na busca de Empresas. O e-mail revelado custa 1 crédito. O celular é pedido ao próprio Apollo na mesma busca e entra no contato alguns minutos depois (8 créditos por celular achado; sem número, não cobra). \"Enriquecer X% das pessoas\" limita para quantas o celular é pedido.",
    ],
  },
  {
    slug: "fontes",
    titulo: "Fontes de prospecção: Apify, Tavily, People Data Labs, Firecrawl e Google Maps",
    resumo: "O que cada fonte traz, onde pegar a chave e o limite grátis.",
    passos: [
      "Apify (recomendado para Pessoas): um token cobre Instagram por hashtag, comentários em post, público de concorrente, TikTok, X, grupos de Facebook, Google Maps e LinkedIn. Chave em console.apify.com › Settings › Integrations. Plano Starter US$ 19/mês; o telefone só vem quando a pessoa publicou na bio.",
      "Tavily (Pessoas): busca na web por páginas com telefone, e-mail e Instagram; bom para profissionais liberais. 1.000 créditos grátis por mês; a busca avançada gasta 2. Chave em app.tavily.com.",
      "People Data Labs (os dois): pessoas por cargo e cidade, e enriquecimento de telefone. Só cobra quando devolve celular, mas a base brasileira tem pouco. Mínimo US$ 98/mês. Chave em dashboard.peopledatalabs.com.",
      "Firecrawl (Empresas): páginas que citam o público e pesquisa restrita a um site, com extração por IA. 500 créditos grátis; cada resultado gasta cerca de 5. Chave em firecrawl.dev › API keys.",
      "Google Maps, Places API (dados da empresa): no enriquecimento, completa telefone, site e endereço pelo Google Meu Negócio. Crie uma chave de servidor no Google Cloud com a Places API (New) habilitada e restrita a ela. Usa o crédito mensal do Google.",
      "Crustdata (Empresas): base de pessoas por cargo, empresa e região, com celular.",
      "Cole cada chave em Configurações › Integrações, clique em Conectar e ligue a fonte. Na busca, só as fontes conectadas e ligadas aparecem ativas.",
    ],
  },
  {
    slug: "telefone",
    titulo: "Cascata de telefone",
    resumo: "Como o app acha o número de quem não publicou.",
    passos: [
      "Primeiro o grátis: bio do Instagram, link wa.me, página e site da pessoa. Se o número está publicado, nenhum provedor é cobrado.",
      "Depois os provedores pagos, na ordem que você define em Configurações › Integrações › Cascata de telefone: Crustdata, People Data Labs e Lusha.",
      "O primeiro que acha o número encerra a busca daquela pessoa. Provedor sem crédito ou com chave recusada sai da cascata naquela execução.",
      "Deixe a Lusha por último: cobra a consulta mesmo quando não acha e a cobertura no Brasil é fraca.",
      "O gasto fica em Analytics › Funil › Custo por provedor, atribuído à fonte e ao contato.",
    ],
  },
  {
    slug: "whatsapp",
    titulo: "WhatsApp pela Evolution: validar números, abordar e disparar",
    resumo: "Servidor, instância, limites e o aviso de bloqueio.",
    passos: [
      "Contrate ou instale um servidor Evolution API e anote a URL e a chave global.",
      "Em Configurações › Evolution API, informe a URL e a chave e clique em Testar conexão.",
      "Em Instâncias WhatsApp, crie uma instância e leia o QR code com o celular que vai enviar. O status mostra conectado ou caído.",
      "Validação de números: ao gerar uma lista a partir de uma busca, escolha a instância e valide; o app marca quem tem WhatsApp.",
      "Limites que o app aplica sozinho: teto diário por número com aquecimento (20, 40 e depois 80 por dia), janela de horário em Configurações › Geral, pausa automática do número quando os pedidos de saída passam de 5% no dia, e supressão de quem respondeu sair ou parar.",
      "Aviso: a Evolution é uma API não oficial. Envio em volume pode bloquear o número." + comNina(" Para conversar com leads em escala, prefira a Nina (API oficial)."),
    ],
  },
  {
    slug: "email",
    titulo: "E-mail pelo Resend",
    resumo: "Domínio verificado, remetente, verificação e descadastro.",
    passos: [
      "Crie a conta em resend.com, verifique o domínio que vai enviar (DNS) e crie uma API key.",
      "Em Configurações › Integrações › Resend, cole a chave e conecte. Sem domínio verificado o e-mail sai de onboarding@resend.dev e só entrega para você.",
      "Em Configurações › Geral › Remetente dos e-mails, informe nome e e-mail do remetente no domínio verificado.",
      "Verificação de e-mail (opcional): em Configurações › Integrações, abra Opcional: verificação de e-mail e conecte a ZeroBounce para conferir cada endereço antes do primeiro e-mail. Com a exigência de verificação ligada em Configurações › Geral, o primeiro e-mail para quem nunca respondeu só sai para endereço verificado; sem a ZeroBounce, desligue a exigência para enviar. Sem verificação, bounce acima de 2% derruba a entrega do domínio.",
      "Em Resend › Webhooks, aponte para a função resend-webhook do projeto com os eventos delivered, bounced, complained e received, e grave o segredo em Configurações › Integrações › Segredo do webhook do Resend. Bounce suprime o e-mail; reclamação suprime a pessoa; resposta entra na caixa de entrada.",
      "Todo e-mail sai com link de descadastro e List-Unsubscribe de um clique. O teto diário de e-mail, global e por caixa, fica em Configurações › Geral.",
    ],
  },
  {
    slug: "fluxo-principal",
    titulo: "O fluxo principal: buscar, enriquecer, verificar, abordar ou exportar, entregar",
    resumo: "O caminho de uma lista do zero até o CRM.",
    passos: [
      "Buscar: Busca de leads › Buscar com IA (descreva quem quer) ou Manual (público, fontes e filtros). Várias fontes de uma vez, cada uma com o próprio relatório.",
      "Enriquecer: automático depois da busca (Configurações › Geral) ou em lote na lista. Completa site, telefone, e-mail, Instagram e dados da empresa, inclusive CNPJ e situação na Receita.",
      "Verificar: valide WhatsApp pela instância e e-mail pela ZeroBounce ou pela checagem de domínio. Na exportação e nas entregas, filtre só verificados.",
      "Organizar: listas, status do lead (novo, contatado, respondeu, qualificado, reunião, venda, perdido), dono do contato e pipeline de negócios.",
      "Abordar: Compor gera três aberturas por contato e envia por WhatsApp ou e-mail. Respostas chegam na Caixa de entrada e viram tarefa quando precisam de ação manual.",
      "Exportar ou entregar: Exportar gera o CSV com filtros; Enviar para o Flow CRM leva os contatos para o CRM da suíte" + comNina("; Enviar para a Nina entrega para a Nina abordar pelo WhatsApp oficial") + ".",
      "Medir: Analytics mostra funil por fonte, custo por provedor e por reunião, e resposta por variante de abertura.",
    ],
  },
  {
    slug: "equipe",
    titulo: "Equipe e papéis",
    resumo: "Convites, Admin e Usuário, dono do lead e rodízio.",
    passos: [
      "Usuários › Convidar: e-mail e papel. Copie o link e mande para a pessoa; ela cria a senha com o mesmo e-mail. O convite vale 7 dias e pode ser revogado.",
      "Admin: vê tudo, muda integrações, recursos, Evolution e preferências, e convida pessoas. Usuário: vê os próprios leads e os sem dono, busca, enriquece e aborda.",
      "Dono do lead: Configurações › Geral › Equipe e envio define se o lead novo vai sozinho para a equipe em rodízio e quando o dono é avisado de resposta sem retorno.",
      "Para remover acesso, escolha “Sem acesso” na permissão da pessoa em Usuários: ela deixa de entrar no app na hora. Para devolver, escolha o papel de novo.",
    ],
  },
  {
    slug: "cnpj",
    titulo: "Completar empresas por CNPJ",
    resumo: "Razão social, CNAE, porte, situação e sócios, sem chave paga.",
    passos: [
      "Abra uma lista de Empresas e clique em Completar por CNPJ.",
      "Cole os CNPJs (um por linha, com ou sem pontuação) ou deixe em branco para usar os CNPJs já achados nos sites dos contatos.",
      "O app consulta a BrasilAPI (dados públicos da Receita, grátis) e grava razão social, nome fantasia, CNAE, porte, situação cadastral, cidade, telefone e e-mail cadastrais e o quadro de sócios.",
      "Empresa baixada ou inapta na Receita fica fora de todo envio. Sócios aparecem na ficha do contato como decisores.",
    ],
    notas: ["A BrasilAPI limita consultas por minuto; lotes grandes são feitos aos poucos."],
  },
  {
    slug: "flowcrm",
    titulo: "Enviar contatos para o Flow CRM",
    resumo: "Da lista do Prospecta para o CRM da suíte, com a tag prospecção.",
    passos: [
      "No Flow CRM, copie a URL da função webhook-inbound e o token (começa com fcrm_).",
      "No Prospecta, ligue Enviar para o Flow CRM em Configurações › Recursos.",
      "Em Configurações › Integrações › Flow CRM, informe a URL e o token e clique em Testar: um contato de teste chega lá com a tag teste-prospecta.",
      "Na lista, selecione os contatos (ou todos) e clique em Enviar para o Flow CRM. Quem está suprimido não vai; o resumo mostra enviados e erros.",
    ],
  },
  {
    slug: "nina",
    titulo: "Enviar contatos para a Nina",
    resumo: "A Nina faz o primeiro contato pelo WhatsApp oficial e conversa com quem responder.",
    passos: [
      "Na Nina, em Configurações › Canais e leads › Entrada de leads, escolha o template aprovado de primeiro contato, copie o endereço da tela (termina em /functions/v1/lead-inbound) e gere a chave de entrada (começa com nina_).",
      "Em Configurações › Nina Zernio, informe a URL e a chave, salve e clique em Testar: ninguém é cadastrado nem recebe mensagem, só a chave é conferida. Ao salvar, o envio para a Nina liga sozinho.",
      "Se o modelo da Nina tiver uma 2ª variável (a origem do lead), escreva o Texto da origem, por exemplo \"seu perfil no Instagram\". O nome da lista nunca vai para a mensagem.",
      "Na lista, selecione os contatos (ou todos), clique em Enviar para a Nina e confirme. Por padrão só vão os contatos com WhatsApp verificado.",
      "O resumo mostra quem recebeu o primeiro contato, quem entrou na Nina sem mensagem (falta escolher o modelo lá), quem já estava e quem foi pulado.",
      "Para aquecer sozinho: em Contatos › Pastas, ligue Aquecer com a Nina na pasta do segmento, ou abra a lista e use o botão Aquecimento. Cada contato novo com telefone recebe o primeiro contato sem ninguém clicar.",
      "Modelos de aquecimento: em Configurações › Nina Zernio, crie um modelo por segmento com o texto de origem (a 2ª variável) e escolha o modelo de cada pasta ou lista.",
      "Teto de primeiros contatos em 24 horas: fica em Configurações › Nina Zernio (padrão 50). Batido o teto, o restante vai no ciclo seguinte.",
      "Flow CRM na primeira resposta: em Configurações › Integrações › Flow CRM, ligue Enviar ao Flow CRM quando o lead responder. Para valer nas conversas da Nina, abra Aviso de resposta em Configurações › Nina Zernio, copie o endereço e cadastre na Nina em Configurações › Canais e leads › Webhooks de saída, com os eventos lead.qualified, deal.stage_changed, appointment.scheduled, handoff.requested e opt_out.registered. A Nina avisa quando qualifica, muda a etapa, agenda ou passa para uma pessoa, não na primeira mensagem do lead.",
    ],
    notas: [
      "Quem está na supressão, em opt-out ou sem telefone não vai, e o mesmo contato nunca recebe dois primeiros contatos.",
      "O texto da mensagem é o modelo aprovado na Nina (o WhatsApp oficial só abre conversa com modelo aprovado). O Prospecta envia o primeiro nome (1ª variável) e o texto de origem (2ª variável). O template em si é criado e escolhido na Nina, e é o mesmo para todos os leads que chegam pela Entrada de leads.",
      "O aquecimento automático roda quando a busca termina, quando o celular do Apollo chega e junto das buscas repetidas. Use Aquecer agora na lista para não esperar.",
      "Para lista fria, a Meta cobra o modelo de marketing e mede bloqueios e denúncias do número da Nina. Envie listas segmentadas e use um modelo com botão de saída.",
    ],
  },
  {
    slug: "whatsapp-oficial",
    titulo: "WhatsApp oficial (API da Meta)",
    resumo: "Número oficial, sem risco de banimento por volume. Primeiro contato só por modelo aprovado.",
    passos: [
      "No Gerenciador de Negócios da Meta (business.facebook.com), verifique a empresa e crie um app do tipo Empresa com o produto WhatsApp.",
      "Adicione um número que não esteja em uso no aplicativo do WhatsApp do celular e confirme pelo código SMS ou ligação.",
      "Em WhatsApp › Configuração da API, copie o Phone Number ID e o ID da conta do WhatsApp Business (WABA).",
      "Em Configurações do negócio › Usuários do sistema, crie um usuário do sistema administrador, dê a ele o app e a conta do WhatsApp e gere um token sem validade com as permissões whatsapp_business_management e whatsapp_business_messaging.",
      "No Prospecta, em Configurações › Integrações › WhatsApp oficial (Meta), cole os dois IDs e o token, clique em Salvar e depois em Testar: aparecem o número, o nome verificado e a qualidade.",
      "Cadastre e aprove na Meta os modelos de mensagem que vai usar no primeiro contato (categoria Marketing ou Utilidade). Use {{1}}, {{2}} no texto para nome, empresa e o que mais a campanha preencher.",
      "De volta ao cartão, clique em Sincronizar modelos: aparecem os modelos da conta com o status (aprovado, em análise, recusado) e, quando recusado, o motivo da Meta.",
      "Para disparar: em Campanhas › Nova campanha, na etapa Mensagem escolha Enviar por › Número oficial (Meta), um modelo aprovado e de qual campo vem cada {{n}} (nome, empresa, cidade, cargo, gatilho). O número oficial já vem escolhido na última etapa.",
    ],
    notas: [
      "Pelo número oficial vão só as campanhas com modelo aprovado. Follow-up, fluxos e abordagem 1 a 1 seguem pela Evolution por enquanto; respostas e status de entrega pela Meta chegam na próxima etapa.",
      "Quem não tem o dado de uma variável (por exemplo, sem empresa) é pulado e aparece na campanha com o motivo.",
      "A Meta cobra por mensagem de modelo e começa com cerca de 250 conversas iniciadas por dia, limite que sobe conforme a qualidade do número.",
      "Mesmo na API oficial, a Meta exige que a pessoa tenha aceitado receber mensagens. Muitos bloqueios derrubam a qualidade e o limite do número.",
    ],
  },
  {
    slug: "whatsapp-zernio",
    titulo: "WhatsApp oficial pela Zernio",
    resumo: "Número oficial da Meta conectado pelo cadastro incorporado, através da Zernio (parceira homologada). Primeiro contato só por modelo aprovado.",
    passos: [
      "Crie uma conta na Zernio (zernio.com) e, em Dashboard › API keys, gere uma chave (começa com sk_). Ela aparece uma vez só: copie na hora.",
      "No Prospecta, em Instâncias WhatsApp, clique em WhatsApp oficial, cole a chave e clique em Salvar e reconhecer. O app confere a chave na Zernio e guarda no cofre do servidor.",
      "Se a conta Zernio já tiver mais de um número de WhatsApp, o app pede o Profile ID do perfil que vai valer aqui (cada perfil da Zernio tem um número). Clique no perfil na lista ou copie o id em Dashboard › Profiles e clique em Usar este perfil.",
      "Clique em Conectar WhatsApp pela Meta. Abre o cadastro incorporado da Meta numa página da Zernio: entre no Facebook, escolha ou crie a empresa e a conta do WhatsApp Business, informe um número que não esteja no aplicativo do WhatsApp do celular e confirme pelo código.",
      "Ao terminar, você volta para Instâncias e o número aparece como API oficial (Meta via Zernio), conectado. Um número que já estava conectado na Zernio aparece no diálogo com o botão Registrar aqui.",
      "No menu do número: Conferir na Meta atualiza o status e a qualidade; Desconectar tira o número da Zernio; Reconectar refaz o cadastro da Meta para o mesmo número; Sincronizar modelos traz os modelos aprovados para a campanha.",
      "Para disparar: em Campanhas › Nova campanha, na etapa Mensagem escolha Enviar por › Número oficial (Zernio), um modelo aprovado e de qual campo vem cada {{n}}.",
    ],
    notas: [
      "Pelo número oficial, o primeiro contato sai só por modelo aprovado pela Meta. Texto livre e mídia só dentro das 24 h depois de a pessoa escrever. Follow-up, fluxos e abordagem 1 a 1 seguem pela Evolution.",
      "A Zernio cobra pelo número e a Meta cobra por mensagem de modelo. Um número novo começa com cerca de 250 conversas iniciadas por dia; o teto do dia da instância começa aí e você ajusta em Configurações.",
      "Remover a instância também desconecta o número na Zernio. Trocar a chave da Zernio não apaga os números registrados.",
      "As respostas dos leads pelo número oficial ainda não chegam ao app: o aviso (webhook) da Zernio é a próxima etapa.",
    ],
  },
  {
    slug: "recursos",
    titulo: "Recursos: ligar e desligar partes do app",
    resumo: "O que cada recurso mostra e do que precisa.",
    passos: [
      "Configurações › Recursos lista os recursos com um interruptor cada. Só administradores mudam.",
      "Núcleo, sempre ligado: busca, contatos e listas, exportação, analytics e ajuda.",
      "Enriquecimento: etapa de telefone no assistente, seção de telefone e empresa em Integrações, botão Enriquecer na lista.",
      "Pipeline: menu Pipeline. Abordagem 1 a 1: Compor, Caixa de entrada, Enviados, Falhas e Tarefas. Campanhas por WhatsApp: Campanhas, Motor de disparo, Modelos de mensagem, Follow-up, Fluxos, Vozes e Comparar campanhas.",
      "E-mail: etapa de e-mail no assistente e o canal de e-mail na abordagem. Validação de WhatsApp, Abordagem e Campanhas mostram Instâncias WhatsApp e a etapa Evolution.",
      "Enviar para o Flow CRM: o cartão em Integrações e o botão na lista.",
      ...(NINA_VISIVEL ? ["Enviar para a Nina: a seção Nina Zernio em Configurações e o botão na lista."] : []),
    ],
  },
];

// Os guias do WhatsApp oficial e da Nina só aparecem quando estão na tela (WHATSAPP_OFICIAL_VISIVEL, NINA_VISIVEL).
export const GUIAS: Guia[] = TODOS_GUIAS
  .filter((g) => g.slug !== "whatsapp-oficial" || WHATSAPP_OFICIAL_VISIVEL)
  .filter((g) => g.slug !== "nina" || NINA_VISIVEL);

export const guiaBySlug = (slug: string | undefined): Guia | undefined => GUIAS.find((g) => g.slug === slug);

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function buscarAjuda(termo: string): { faq: FaqItem[]; guias: Guia[] } {
  const q = norm(termo.trim());
  if (!q) return { faq: FAQ, guias: GUIAS };
  return {
    faq: FAQ.filter((f) => norm(`${f.pergunta} ${f.resposta}`).includes(q)),
    guias: GUIAS.filter((g) => norm(`${g.titulo} ${g.resumo} ${g.passos.join(" ")}`).includes(q)),
  };
}
