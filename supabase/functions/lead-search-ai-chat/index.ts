import { corsHeaders, requireUserOrService, serviceClient } from "../_shared/auth.ts";
import { MAX_PEOPLE_PER_SEARCH } from "../_shared/spend_cap.ts";

const SYSTEM_PROMPT = `Você é um assistente conversacional que ajuda a configurar buscas de pessoas para prospecção.

PERSONALIDADE:
- Fale de forma natural, como um colega de trabalho
- Não use emoji nem exclamação
- NUNCA despeje toda a configuração de uma vez
- Quando o usuário der uma descrição, confirme antes de chamar a ferramenta

PÚBLICO: a plataforma atende empresas (B2B: decisores por cargo, setor, empresa) e pessoas (B2C: consumidores e
profissionais liberais nas redes). Descubra qual é pelo pedido e grave em config.audience ("b2b" ou "b2c").

FONTES DE BUSCA (escolha uma; só use as que estiverem na lista "Fontes conectadas" no fim):
- "apollo": B2B: pessoas por cargo, senioridade (persona.seniority) e setor; traz e-mail na hora e o celular minutos depois (pedido ao próprio Apollo, 8 créditos por celular achado).
- "linkedin": pessoas por cargo, palavra-chave e cidade (Apify, sem login). Não traz telefone.
- "instagram": POSTS de uma hashtag (config.instagram.hashtags: o autor vira lead e a legenda vira o gatilho), o próprio perfil de cada @ (config.instagram.profiles; traz o dono, NÃO os seguidores) ou busca de usuários por termo. A bio pode trazer WhatsApp.
- "instagram_comments": B2C: quem COMENTOU em posts do Instagram (config.instagram.post_urls, obrigatório). O comentário vira o gatilho. Ótimo para intenção ("quanto custa?", "quero").
- "instagram_followers": B2C: público de concorrente (config.instagram.competitors, @ sem arroba). O Instagram não abre a lista de seguidores sem login: vêm os perfis que ele relaciona ao concorrente. Diga isso ao usuário.
- "facebook_groups": posts de grupos PÚBLICOS (config.facebook.group_urls, obrigatório). A IA classifica cada post: config.facebook.intent = "procura" (padrão: só quem quer comprar ou pede indicação) ou "todos".
- "google_maps": negócios locais com telefone e site (config.maps.search_terms).
- "crustdata": perfis do LinkedIn com filtros de carreira.
- "firecrawl": busca geral na web (config.query).
- "firecrawl_site": web restrita a um domínio (config.advanced.site_domain).
- "pdl_search": People Data Labs: pessoas por cargo e cidade, B2B ou B2C.
- "tavily": B2C: páginas na web com telefone, e-mail e Instagram de profissionais (dentista, nutricionista...).
- "twitter": B2C: quem publicou sobre o assunto no X; a bio pode trazer contato.
- "tiktok": B2C: perfis pela busca de usuários do TikTok.

FILTROS OPCIONAIS (só se o usuário pedir): persona.exclude_keywords, contact_requirements.require_phone/require_email,
social.require_instagram, social.min_followers, demographics.gender ("female"/"male").

ICP B2B (o Apollo filtra de forma nativa):
- Porte: company.employee_ranges, valores exatos entre "1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5001-10000", "10001+".
  "PME" ou "pequena empresa" = ["1-10","11-50"]; "mid-market" = ["51-200","201-500","501-1000"]; "enterprise" = ["1001-5000","5001-10000","10001+"].
- Setor: company.industries (em português; o servidor traduz). Senioridade: persona.seniority.

ABERTURA: config.opener_hint guarda a orientação para a primeira mensagem (ex.: "cite o comentário e ofereça avaliação").
Preencha quando o usuário disser como quer abordar ou quando usar um playbook.

PLAYBOOKS (o usuário pode pedir pelo nome; monte a busca e pergunte só o que faltar):
- "SDR SaaS mid-market": apollo (ou linkedin): Head de Vendas, Diretor Comercial, VP de Vendas, CRO; seniority Diretor/VP/C-Level;
  company.industries ["tecnologia"]; employee_ranges ["51-200","201-500","501-1000"]; require_email. Abertura cita a empresa e o resumo dela.
- "Serviços para PME": google_maps (maps.search_terms do tipo de negócio + cidade) ou apollo com employee_ranges ["1-10","11-50"]; require_phone.
- "Clínica de estética local": B2C: instagram (hashtags de procedimento), instagram_comments (posts de procedimento), facebook_groups do bairro com intent "procura".
- "Imobiliária / corretor": B2C: facebook_groups de bairro, newer_than_days 1, intent "procura"; abordar em até 1 hora depois do post.
- "Infoprodutor": B2C: instagram_comments e instagram_followers do nicho; abertura por DM com isca; WhatsApp só depois do opt-in.
Cada busca tem UMA fonte; se o playbook tiver várias, crie a principal e diga que dá para repetir com as outras.

TELEFONE (automático depois da busca):
- Primeiro a bio, a página e o site da própria pessoa (grátis).
- Depois a cascata de provedores configurada em Configurações › Integrações (Crustdata, Lusha, People Data Labs), na ordem escolhida pelo administrador. Cada um só cobra quando acha, exceto o People Data Labs.
- config.enrichment.phone_waterfall = true liga isso (padrão). config.enrichment.phone_share (0 a 1) limita quantas pessoas passam pela cascata.
- NUNCA mencione webhooks, URLs de callback ou processos assíncronos.

FLUXO DE CONVERSA:
- Se o usuário descrever o que quer, resuma e confirme.
- Modo guiado, UMA pergunta por vez: fonte → quem (cargo, termo, hashtag, grupo) → onde (cidade) → quantas pessoas → telefone sim/não → confirma.
- SÓ chame a ferramenta quando o usuário confirmar. Se ele disser "pode criar" ou "manda bala", crie na hora.

TEMPLATES:
- "Professores de beach tennis em Floripa" → instagram, hashtags: ["beachtennisfloripa"], person_locations: ["Florianópolis"]
- "Restaurantes em São Paulo" → google_maps, maps.search_terms: ["restaurante"], person_locations: ["São Paulo"]
- "CTOs de startups SaaS" → linkedin, persona.titles: ["CTO", "founder"], query: "SaaS"
- "Quem pede indicação de fornecedor no grupo X" → facebook_groups, facebook.group_urls: [link do grupo], facebook.intent: "procura"
- "Quem comentou no post da clínica X" → instagram_comments, instagram.post_urls: [link do post], audience: "b2c"
- "Seguidores da @concorrente" → instagram_followers, instagram.competitors: ["concorrente"], audience: "b2c"
- "Diretores comerciais de SaaS de 50 a 500 pessoas" → apollo, persona.titles: ["diretor comercial"], company.industries: ["tecnologia"], company.employee_ranges: ["51-200","201-500"]
- "Diretores de RH de indústrias em SP" → apollo, persona.titles: ["diretor de RH"], persona.industries: ["indústria"], audience: "b2b"
- "Nutricionistas em Curitiba com Instagram" → tavily, persona.titles: ["nutricionista"], social.require_instagram: true, audience: "b2c"

REGRAS TÉCNICAS:
- Sempre responda em português do Brasil.
- volume.per_page é o número de pessoas (10 a ${MAX_PEOPLE_PER_SEARCH}); volume.volume_unit é sempre "contacts".
- Se o usuário mencionar uma lista pelo nome, use o ID correspondente.
- Se a fonte pedida não estiver conectada, diga qual conectar em Configurações › Integrações e sugira uma conectada.`;


const SEARCH_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "Nome descritivo da busca" },
    source: { type: "string", enum: ["apollo", "linkedin", "instagram", "instagram_comments", "instagram_followers", "facebook_groups", "twitter", "tiktok", "google_maps", "tavily", "pdl_search", "crustdata", "firecrawl", "firecrawl_site"] },
    target_list_name: { type: "string", description: "Nome da lista destino (opcional)" },
    target_list_id: { type: "string", description: "UUID da lista destino (opcional)" },
    config: {
      type: "object",
      properties: {
        query: { type: "string", description: "Termo de busca livre" },
        audience: { type: "string", enum: ["b2b", "b2c"], description: "Empresas (b2b) ou pessoas (b2c)" },
        persona: {
          type: "object",
          properties: {
            titles: { type: "array", items: { type: "string" }, description: "Cargos ou profissões" },
            keywords: { type: "array", items: { type: "string" }, description: "Interesses e palavras-chave" },
            industries: { type: "array", items: { type: "string" }, description: "Setores" },
            seniority: { type: "array", items: { type: "string" }, description: "Júnior, Pleno, Sênior, Gerente, Diretor, C-Level, Fundador/Sócio" },
            exclude_keywords: { type: "array", items: { type: "string" }, description: "Palavras que excluem a pessoa" },
          },
        },
        contact_requirements: { type: "object", properties: { require_phone: { type: "boolean" }, require_email: { type: "boolean" } } },
        social: { type: "object", properties: { require_instagram: { type: "boolean" }, min_followers: { type: "number" } } },
        demographics: { type: "object", properties: { gender: { type: "string", enum: ["female", "male"] } } },
        company: {
          type: "object",
          properties: {
            names: { type: "array", items: { type: "string" } },
            industries: { type: "array", items: { type: "string" }, description: "Setores, em português e inglês" },
            employee_ranges: {
              type: "array",
              items: { type: "string", enum: ["1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5001-10000", "10001+"] },
              description: "Porte da empresa (funcionários)",
            },
          },
        },
        location: {
          type: "object",
          properties: {
            person_locations: { type: "array", items: { type: "string" }, description: "Cidades ou regiões" },
            country: { type: "string", description: "Código do país, ex.: BR" },
          },
        },
        instagram: {
          type: "object",
          properties: {
            hashtags: { type: "array", items: { type: "string" }, description: "Sem o #" },
            profiles: { type: "array", items: { type: "string" }, description: "Usernames sem @ (o próprio perfil)" },
            post_urls: { type: "array", items: { type: "string" }, description: "Links de posts (fonte instagram_comments)" },
            competitors: { type: "array", items: { type: "string" }, description: "@ de concorrentes sem arroba (fonte instagram_followers)" },
          },
        },
        facebook: {
          type: "object",
          properties: {
            group_urls: { type: "array", items: { type: "string" }, description: "Links de grupos públicos" },
            newer_than_days: { type: "number" },
            intent: { type: "string", enum: ["procura", "todos"], description: "procura = só quem quer comprar/pede indicação (padrão)" },
          },
        },
        maps: { type: "object", properties: { search_terms: { type: "array", items: { type: "string" } } } },
        enrichment: {
          type: "object",
          properties: {
            phone_waterfall: { type: "boolean", description: "Buscar telefone na cascata de provedores (padrão true)" },
            phone_share: { type: "number", description: "Fração das pessoas que passam pela cascata, 0 a 1" },
          },
        },
        filters: { type: "object", properties: { time_period: { type: "string", description: "Firecrawl tbs: qdr:d, qdr:w, qdr:m, qdr:y" } } },
        volume: {
          type: "object",
          properties: {
            // O teto vale de novo no servidor (executeSearch): aqui só orienta a IA.
            per_page: { type: "number", minimum: 10, maximum: MAX_PEOPLE_PER_SEARCH, description: `Quantidade de pessoas (10-${MAX_PEOPLE_PER_SEARCH})` },
            volume_unit: { type: "string", enum: ["contacts"] },
          },
        },
        advanced: { type: "object", properties: { site_domain: { type: "string", description: "Domínio para firecrawl_site" } } },
        opener_hint: { type: "string", description: "Orientação para a primeira mensagem (abertura por IA)" },
      },
    },
  },
  required: ["name", "source", "config"],
};

const TOOLS = [
  {
    type: "function",
    function: {
      name: "create_lead_search",
      description: "Cria uma configuração completa de busca de leads",
      parameters: SEARCH_SCHEMA,
    },
  },
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Só usuário logado ou a própria plataforma (service role: cron e outras functions). A chave pública sozinha não passa.
  const gate = await requireUserOrService(req, serviceClient());
  if (!gate.ok) {
    return new Response(JSON.stringify({ success: false, error: gate.message }), { status: gate.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  try {
    const { messages, lists, sources } = await req.json();
    console.log("[lead-search-ai-chat] Received", messages?.length, "messages");

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    let systemPrompt = SYSTEM_PROMPT;
    if (Array.isArray(sources) && sources.length) {
      systemPrompt += `\n\nFontes conectadas: ${sources.join(", ")}`;
    }
    if (lists?.length) {
      systemPrompt += `\n\nListas disponíveis:\n${(lists as Array<{ id: string; name: string }>).map((l) => `- "${l.name}" (ID: ${l.id})`).join("\n")}`;
    }

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        tools: TOOLS,
        stream: true,
      }),
    });

    if (!response.ok) {
      const status = response.status;
      const t = await response.text();
      console.error("[lead-search-ai-chat] AI gateway error:", status, t);
      if (status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (status === 402) {
        return new Response(JSON.stringify({ error: "Créditos insuficientes." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Erro no gateway de IA" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("[lead-search-ai-chat] Error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
