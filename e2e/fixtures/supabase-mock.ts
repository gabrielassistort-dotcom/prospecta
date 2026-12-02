// Supabase de mentira para o E2E: intercepta auth, rest/v1, rpc e functions/v1 por page.route.
// Banco em memória por teste, com o mínimo de PostgREST que as telas usam (eq/neq/in/not/gte/lte/
// is/ilike/or, order, limit/offset, count com head, single). Nada sai para a rede.
import { test as base, expect, type Page, type Route, type Request } from "@playwright/test";

export const SUPABASE_URL = "http://127.0.0.1:54399";
export const STORAGE_KEY = "sb-127-auth-token";

export const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "admin@e2e.test",
  full_name: "Ana Teste",
};

type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;
type Handler = (body: Record<string, unknown>) => unknown;

export interface FunctionCall { name: string; body: Record<string, unknown> }
export interface RpcCall { name: string; args: Record<string, unknown> }

/* ── sessão ─────────────────────────────────────────────────────── */

const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");

export function fakeSession() {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 3600 * 24;
  const user = {
    id: USER.id, aud: "authenticated", role: "authenticated", email: USER.email,
    email_confirmed_at: new Date().toISOString(), app_metadata: { provider: "email" },
    user_metadata: { full_name: USER.full_name }, created_at: new Date().toISOString(),
  };
  const accessToken = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USER.id, role: "authenticated", aud: "authenticated", exp, iat: now, email: USER.email })}.e2e`;
  return { access_token: accessToken, token_type: "bearer", expires_in: 3600 * 24, expires_at: exp, refresh_token: "e2e-refresh", user };
}

/* ── filtros PostgREST ──────────────────────────────────────────── */

function readPath(row: Row, column: string): unknown {
  // custom_fields->>enriched_at e custom_fields->x
  const parts = column.split(/->>?/);
  let value: unknown = row[parts[0]];
  for (const key of parts.slice(1)) {
    if (value && typeof value === "object") value = (value as Row)[key];
    else return undefined;
  }
  return value;
}

const parseList = (raw: string) => raw.replace(/^\(|\)$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, ""));

function likeToRegex(pattern: string, flags: string) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*");
  return new RegExp(`^${escaped}$`, flags);
}

function compare(value: unknown, op: string, arg: string): boolean {
  const str = value === null || value === undefined ? null : String(value);
  switch (op) {
    case "eq": return str === arg || (typeof value === "boolean" && String(value) === arg);
    case "neq": return str !== arg;
    case "gt": return str !== null && str > arg;
    case "gte": return str !== null && str >= arg;
    case "lt": return str !== null && str < arg;
    case "lte": return str !== null && str <= arg;
    case "in": return str !== null && parseList(arg).includes(str);
    case "is": return arg === "null" ? value === null || value === undefined : String(value) === arg;
    case "like": return str !== null && likeToRegex(arg, "").test(str);
    case "ilike": return str !== null && likeToRegex(arg, "i").test(str);
    case "cs": return Array.isArray(value) && parseList(arg.replace(/^\{|\}$/g, "")).every((v) => (value as unknown[]).map(String).includes(v));
    default: return true; // operador que o mock não conhece não filtra
  }
}

function matchExpr(row: Row, column: string, expr: string): boolean {
  let negate = false;
  let rest = expr;
  if (rest.startsWith("not.")) { negate = true; rest = rest.slice(4); }
  const dot = rest.indexOf(".");
  const op = dot < 0 ? rest : rest.slice(0, dot);
  const arg = dot < 0 ? "" : rest.slice(dot + 1);
  const ok = compare(readPath(row, column), op, arg);
  return negate ? !ok : ok;
}

// or=(name.ilike.%x%,company.ilike.%x%)
function matchOr(row: Row, raw: string): boolean {
  const inner = raw.replace(/^\(|\)$/g, "");
  return inner.split(/,(?![^(]*\))/).some((part) => {
    const dot = part.indexOf(".");
    return matchExpr(row, part.slice(0, dot), part.slice(dot + 1));
  });
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

function applyFilters(rows: Row[], params: URLSearchParams): Row[] {
  return rows.filter((row) => {
    for (const [key, value] of params.entries()) {
      if (RESERVED.has(key)) continue;
      if (key === "or") { if (!matchOr(row, value)) return false; continue; }
      if (key === "and") continue;
      if (!matchExpr(row, key, value)) return false;
    }
    return true;
  });
}

function applyOrder(rows: Row[], order: string | null): Row[] {
  if (!order) return rows;
  const rules = order.split(",").map((r) => {
    const [column, dir = "asc"] = r.split(".");
    return { column, desc: dir === "desc" };
  });
  return [...rows].sort((a, b) => {
    for (const { column, desc } of rules) {
      const av = readPath(a, column);
      const bv = readPath(b, column);
      if (av === bv) continue;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const cmp = av < bv ? -1 : 1;
      return desc ? -cmp : cmp;
    }
    return 0;
  });
}

/* ── o mock ─────────────────────────────────────────────────────── */

const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
  route.fulfill({
    status,
    contentType: "application/json",
    headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", ...headers },
    body: body === undefined ? "" : JSON.stringify(body),
  });

let idSeq = 1000;
const newId = () => `00000000-0000-4000-8000-${String(++idSeq).padStart(12, "0")}`;

export class SupabaseMock {
  readonly db: Tables;
  readonly functionCalls: FunctionCall[] = [];
  readonly rpcCalls: RpcCall[] = [];
  private readonly functions = new Map<string, Handler>();
  private readonly rpcs = new Map<string, Handler>();

  constructor(seed: Tables) {
    this.db = structuredClone(seed);
    this.rpcs.set("signup_open", () => false);
    // Tela de login: 'bootstrap' (banco vazio), 'open' ou 'invite'. Padrão fechado, como em produção.
    this.rpcs.set("signup_mode", () => "invite");
    this.rpcs.set("is_member", () => true);
    this.rpcs.set("is_suppressed", () => false);
    this.rpcs.set("funnel_stats", () => ({}));
    this.rpcs.set("app_secret_status", () => []);
    // Rotinas automáticas (R3): no banco falso já estão todas ligadas.
    this.rpcs.set("rotinas_status", () => ({ disponivel: true, agendadas: 7, total: 7 }));
    this.rpcs.set("ativar_rotinas", () => ({ ok: true, scheduled: [] }));
  }

  onFunction(name: string, handler: Handler) { this.functions.set(name, handler); return this; }
  onRpc(name: string, handler: Handler) { this.rpcs.set(name, handler); return this; }
  callsTo(name: string) { return this.functionCalls.filter((c) => c.name === name); }

  async install(page: Page) {
    await page.route(`${SUPABASE_URL}/**`, (route, request) => this.handle(route, request));
  }

  private async handle(route: Route, request: Request) {
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    }
    if (path.startsWith("/auth/v1/")) return this.auth(route, request, path);
    if (path.startsWith("/functions/v1/")) return this.fn(route, request, path.slice("/functions/v1/".length));
    if (path.startsWith("/rest/v1/rpc/")) return this.rpc(route, request, path.slice("/rest/v1/rpc/".length));
    if (path.startsWith("/rest/v1/")) return this.rest(route, request, path.slice("/rest/v1/".length), url.searchParams);
    // realtime e storage: responde vazio, a tela segue sem eles.
    return json(route, 200, {});
  }

  private auth(route: Route, request: Request, path: string) {
    const session = fakeSession();
    if (path.endsWith("/token")) return json(route, 200, session);
    if (path.endsWith("/user")) return json(route, 200, session.user);
    if (path.endsWith("/logout")) return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
    if (path.endsWith("/signup")) {
      this.handleNewUser((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return json(route, 200, session);
    }
    return json(route, 200, {});
  }

  // Espelho do trigger handle_new_user: cria o perfil e o papel; o primeiro usuário do projeto vira admin.
  private handleNewUser(body: Record<string, unknown>) {
    const meta = (body.data ?? {}) as Record<string, unknown>;
    const roles = (this.db.user_roles ??= []);
    const profiles = (this.db.profiles ??= []);
    const hasAdmin = roles.some((r) => r.role === "admin");
    if (!profiles.some((p) => p.user_id === USER.id)) {
      profiles.push({ id: USER.id, user_id: USER.id, full_name: String(meta.full_name ?? ""), email: String(body.email ?? "") });
    }
    if (!roles.some((r) => r.user_id === USER.id)) roles.push({ id: newId(), user_id: USER.id, role: hasAdmin ? "user" : "admin" });
  }

  private fn(route: Route, request: Request, name: string) {
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    this.functionCalls.push({ name, body });
    const handler = this.functions.get(name);
    return json(route, 200, handler ? handler(body) : { success: true });
  }

  private rpc(route: Route, request: Request, name: string) {
    const args = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    this.rpcCalls.push({ name, args });
    const handler = this.rpcs.get(name);
    return json(route, 200, handler ? handler(args) : null);
  }

  private rest(route: Route, request: Request, table: string, params: URLSearchParams) {
    const method = request.method();
    const headers = request.headers();
    const prefer = headers["prefer"] ?? "";
    const wantsObject = (headers["accept"] ?? "").includes("vnd.pgrst.object");
    const rows = (this.db[table] ??= []);

    if (method === "GET" || method === "HEAD") {
      const filtered = applyOrder(applyFilters(rows, params), params.get("order"));
      const offset = Number(params.get("offset") ?? 0);
      const limit = params.has("limit") ? Number(params.get("limit")) : filtered.length;
      const page = filtered.slice(offset, offset + limit);
      const range = { "content-range": `${page.length ? `${offset}-${offset + page.length - 1}` : "*"}/${prefer.includes("count=") ? filtered.length : "*"}` };
      if (method === "HEAD") return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", ...range } });
      return this.respond(route, page, wantsObject, range);
    }

    const payload = request.postDataJSON() as Row | Row[] | null;
    const returns = prefer.includes("return=representation");

    if (method === "POST") {
      const incoming = (Array.isArray(payload) ? payload : [payload ?? {}]).map((r) => ({ ...r }));
      const conflict = params.get("on_conflict");
      const out: Row[] = [];
      for (const raw of incoming) {
        const existing = conflict && prefer.includes("merge-duplicates") ? rows.find((r) => r[conflict] === raw[conflict]) : undefined;
        if (existing) { Object.assign(existing, raw); out.push(existing); continue; }
        const row = { id: newId(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...raw };
        rows.push(row);
        out.push(row);
      }
      return returns ? this.respond(route, out, wantsObject, {}, 201) : json(route, 201, undefined);
    }

    const targets = applyFilters(rows, params);
    if (method === "PATCH") {
      for (const r of targets) Object.assign(r, payload ?? {});
      return returns ? this.respond(route, targets, wantsObject) : json(route, 204, undefined);
    }
    if (method === "DELETE") {
      this.db[table] = rows.filter((r) => !targets.includes(r));
      return returns ? this.respond(route, targets, wantsObject) : json(route, 204, undefined);
    }
    return json(route, 405, { message: `método ${method} não suportado no mock` });
  }

  private respond(route: Route, rows: Row[], wantsObject: boolean, headers: Record<string, string> = {}, status = 200) {
    if (!wantsObject) return json(route, status, rows, headers);
    if (rows.length !== 1) {
      return json(route, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `${rows.length} rows`, hint: null });
    }
    return json(route, status, rows[0], headers);
  }
}

/* ── dados de partida ───────────────────────────────────────────── */

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

export const LIST_ID = "00000000-0000-4000-8000-0000000000a1";
export const CONTACT_OK = "00000000-0000-4000-8000-0000000000c1";
export const CONTACT_OPTOUT = "00000000-0000-4000-8000-0000000000c2";
export const INSTANCE_ID = "00000000-0000-4000-8000-0000000000e1";

export function seedTables(): Tables {
  return {
    user_roles: [{ id: newId(), user_id: USER.id, role: "admin" }],
    profiles: [{ id: USER.id, user_id: USER.id, full_name: USER.full_name, email: USER.email }],
    app_settings: [
      { id: newId(), key: "setup_wizard_completed", value: "true" },
      { id: newId(), key: "evolution_api_url", value: "https://evo.e2e.test" },
      { id: newId(), key: "default_audience", value: "b2b" },
    ],
    contact_lists: [{ id: LIST_ID, name: "Clínicas Floripa", source: "lead_search", created_at: daysAgo(3) }],
    contacts: [
      {
        id: CONTACT_OK, name: "Carla Souza", phone: "5548999990001", company: "Clínica Sorriso", city: "Florianópolis",
        status: "novo", score: 80, tags: [], list_id: LIST_ID, is_blacklisted: false,
        custom_fields: { email: "carla@sorriso.test", enriched_at: daysAgo(1) }, created_at: daysAgo(2), updated_at: daysAgo(1),
      },
      {
        id: CONTACT_OPTOUT, name: "Otávio Saiu", phone: "5548999990002", company: "Odonto Sul", city: "São José",
        status: "optout", score: 70, tags: [], list_id: LIST_ID, is_blacklisted: false,
        custom_fields: { email: "otavio@odonto.test" }, created_at: daysAgo(2), updated_at: daysAgo(1),
      },
    ],
    lead_searches: [{
      id: newId(), name: "Clínicas · Floripa", source: "google_maps", audience: "b2b", status: "completed",
      config: {}, contacts_found: 2, contacts_new: 2, contacts_enriched: 0, created_at: daysAgo(3), updated_at: daysAgo(3),
    }],
    conversation_messages: [{
      id: newId(), contact_id: CONTACT_OK, direction: "inbound", channel: "whatsapp", status: "received",
      content: "Oi, tenho interesse", created_at: daysAgo(1), metadata: {},
    }],
    whatsapp_instances: [{
      id: INSTANCE_ID, name: "Comercial", instance_name: "comercial", phone_number: "5548999990000",
      status: "connected", is_default: true, is_active: true, created_at: daysAgo(10), metadata: {},
    }],
    provider_connections: [
      { provider: "apify", enabled: true, status: "connected", key_hint: "1234", account_info: {}, phone_priority: null },
      { provider: "resend", enabled: false, status: "disconnected", key_hint: null, account_info: {}, phone_priority: null },
    ],
    campaigns: [],
    suppression_list: [],
  };
}

/* ── fixture do Playwright ──────────────────────────────────────── */

type Fixtures = {
  supa: SupabaseMock;
  /** Entra já logado: grava a sessão no localStorage antes do app subir. */
  loggedIn: Page;
};

export const test = base.extend<Fixtures>({
  supa: async ({ page }, provide) => {
    const mock = new SupabaseMock(seedTables());
    await mock.install(page);
    await provide(mock);
  },
  loggedIn: async ({ page, supa }, provide) => {
    void supa;
    const session = fakeSession();
    await page.addInitScript(([key, value]) => {
      window.localStorage.setItem(key, value);
    }, [STORAGE_KEY, JSON.stringify(session)] as const);
    await provide(page);
  },
});

export { expect };
