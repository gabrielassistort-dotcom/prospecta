// Intenção do post de grupo: quem PROCURA (quer comprar, pede indicação) é lead; quem OFERECE é concorrente.
// IA pelo Lovable AI Gateway com modelo barato. Falha da IA não derruba a busca: devolve null e ninguém é cortado.
import type { Intent } from "./discovery.ts";

const AI_GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";
export const INTENT_MODEL = "google/gemini-2.5-flash-lite";
const BATCH = 20;
const TIMEOUT_MS = 30_000;
const POST_CHARS = 400;
const INTENTS: Intent[] = ["procura", "oferece", "outro"];

const TOOL = {
  type: "function",
  function: {
    name: "classificar_posts",
    description: "Classifica a intenção de cada post, na mesma ordem.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: { i: { type: "number" }, intent: { type: "string", enum: INTENTS } },
            required: ["i", "intent"],
          },
        },
      },
      required: ["items"],
    },
  },
};

// O que está sendo classificado: posts de grupo do Facebook (padrão) ou comentários do Instagram.
export const FACEBOOK_POSTS = "posts de grupos de Facebook";
export const INSTAGRAM_COMMENTS = "comentários de posts do Instagram";

export function intentMessages(texts: string[], topic: string, kind = FACEBOOK_POSTS) {
  const list = texts.map((t, i) => `[${i}] ${String(t || "").replace(/\s+/g, " ").slice(0, POST_CHARS)}`).join("\n");
  return [
    {
      role: "system",
      content: `Você classifica ${kind} para prospecção${topic ? ` sobre "${topic}"` : ""}.
- "procura": o autor quer comprar, contratar, pede indicação, orçamento ou ajuda.
- "oferece": o autor vende, divulga serviço, anuncia, faz propaganda.
- "outro": opinião, aviso, conversa, sem intenção de compra.${topic ? `
- Post que NÃO é sobre "${topic}" (nem sinônimo, nem variação da palavra, como "aluguel" para "alugar") é "outro", mesmo pedindo ou oferecendo outra coisa.` : ""}
Responda só pela ferramenta, um item por post, com o índice entre colchetes.`,
    },
    { role: "user", content: list },
  ];
}

const isIntent = (v: unknown): v is Intent => typeof v === "string" && (INTENTS as string[]).includes(v);

// Lê a resposta (ferramenta ou texto com JSON). Índice ausente ou valor inválido vira "outro".
// Devolve null quando nada é legível: aí quem chama não corta ninguém.
// Resposta de chat/completions: só o que é lido (ferramenta ou texto).
interface ChatCompletion {
  choices?: { message?: { content?: unknown; tool_calls?: { function?: { arguments?: unknown } }[] } }[];
}

export function parseIntents(aiData: unknown, n: number): Intent[] | null {
  const msg = (aiData as ChatCompletion | null | undefined)?.choices?.[0]?.message;
  const raw = msg?.tool_calls?.[0]?.function?.arguments ?? msg?.content ?? "";
  let items: unknown;
  try {
    const text = typeof raw === "string" ? raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim() : raw;
    const parsed = typeof text === "string" ? JSON.parse(text) : text;
    items = Array.isArray(parsed) ? parsed : parsed?.items;
  } catch {
    return null;
  }
  if (!Array.isArray(items) || !items.length) return null;
  const out: Intent[] = Array.from({ length: n }, () => "outro");
  items.forEach((it, pos) => {
    const intent = typeof it === "string" ? it : it?.intent;
    const idx = typeof it === "object" && it !== null && Number.isInteger(it.i) ? it.i : pos;
    if (idx >= 0 && idx < n && isIntent(intent)) out[idx] = intent;
  });
  return out;
}

async function classifyBatch(aiKey: string, texts: string[], topic: string, kind: string): Promise<Intent[] | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(AI_GATEWAY, {
      method: "POST",
      headers: { Authorization: `Bearer ${aiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: INTENT_MODEL,
        temperature: 0,
        max_tokens: 1500,
        messages: intentMessages(texts, topic, kind),
        tools: [TOOL],
        tool_choice: { type: "function", function: { name: "classificar_posts" } },
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      console.warn("[intent] IA respondeu", resp.status);
      return null;
    }
    return parseIntents(await resp.json(), texts.length);
  } catch (e) {
    console.warn("[intent] falha na IA:", e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Classifica em lotes de 20. Lote que falha fica sem classificação (undefined) e não é cortado.
export async function classifyIntents(aiKey: string, texts: string[], topic = "", kind = FACEBOOK_POSTS): Promise<Array<Intent | undefined>> {
  const out: Array<Intent | undefined> = new Array(texts.length).fill(undefined);
  for (let i = 0; i < texts.length; i += BATCH) {
    const got = await classifyBatch(aiKey, texts.slice(i, i + BATCH), topic, kind);
    if (got) got.forEach((v, j) => { out[i + j] = v; });
  }
  return out;
}

// ── Segunda opinião no opt-out ambíguo ("não", "chega", "agora não") ──
// Mesmo gateway e modelo barato. Devolve true (pedido de saída), false (não é) ou null (IA falhou: quem chama NÃO suprime).
export const OPTOUT_TIMEOUT_MS = 8_000;

const OPTOUT_TOOL = {
  type: "function",
  function: {
    name: "classificar_saida",
    description: "Diz se a resposta é um pedido para parar de receber mensagens.",
    parameters: {
      type: "object",
      properties: { optout: { type: "boolean" } },
      required: ["optout"],
    },
  },
};

export function optOutMessages(reply: string, lastOutbound?: string | null) {
  const context = String(lastOutbound || "").replace(/\s+/g, " ").trim().slice(0, POST_CHARS);
  return [
    {
      role: "system",
      content: `Você confere respostas de WhatsApp a mensagens de prospecção no Brasil.
Pergunta: a resposta é um pedido para parar de receber mensagens? sim/não.
- "sim" (optout=true): a pessoa recusa o contato e quer que parem de escrever ("não", "chega", "para", "não obrigado" em resposta a uma oferta).
- "não" (optout=false): responde a uma pergunta, pede outra hora, faz pergunta, ou não dá para ter certeza.
Na dúvida, responda false. Responda só pela ferramenta.`,
    },
    { role: "user", content: `${context ? `Nossa última mensagem: "${context}"\n` : ""}Resposta da pessoa: "${String(reply || "").slice(0, POST_CHARS)}"` },
  ];
}

// Lê a resposta (ferramenta ou texto). Ilegível: null.
export function parseOptOutVerdict(aiData: unknown): boolean | null {
  const msg = (aiData as { choices?: Array<{ message?: { tool_calls?: Array<{ function?: { arguments?: unknown } }>; content?: unknown } }> } | null)
    ?.choices?.[0]?.message;
  const raw = msg?.tool_calls?.[0]?.function?.arguments ?? msg?.content ?? "";
  try {
    const text = typeof raw === "string" ? raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim() : raw;
    const parsed = typeof text === "string" ? JSON.parse(text) : text;
    const v = (parsed as { optout?: unknown } | null)?.optout;
    if (typeof v === "boolean") return v;
    if (v === "sim" || v === "true") return true;
    if (v === "nao" || v === "não" || v === "false") return false;
    return null;
  } catch {
    if (typeof raw === "string") {
      const t = raw.trim().toLowerCase();
      if (t === "sim" || t === "true") return true;
      if (t === "não" || t === "nao" || t === "false") return false;
    }
    return null;
  }
}

export async function classifyOptOut(
  aiKey: string, reply: string, lastOutbound?: string | null, fetchFn: typeof fetch = fetch, timeoutMs = OPTOUT_TIMEOUT_MS,
): Promise<boolean | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(AI_GATEWAY, {
      method: "POST",
      headers: { Authorization: `Bearer ${aiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: INTENT_MODEL,
        temperature: 0,
        max_tokens: 200,
        messages: optOutMessages(reply, lastOutbound),
        tools: [OPTOUT_TOOL],
        tool_choice: { type: "function", function: { name: "classificar_saida" } },
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      console.warn("[intent] opt-out: IA respondeu", resp.status);
      return null;
    }
    return parseOptOutVerdict(await resp.json());
  } catch (e) {
    console.warn("[intent] opt-out: falha na IA:", e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
