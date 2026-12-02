// Banco falso em memória para teste Deno: o mínimo do supabase-js que followup-processor, flow-executor e
// o opt-out do flow-webhook usam (from/select/insert/update, filtros, rpc e functions.invoke).
// Não é deployado: só os *_test.ts importam este arquivo.
//
// O que imita do banco real (migrations/20261021170000_eficacia.sql):
// - trigger conversation_messages_touch_contact (:313-340): saída move last_outbound_at/status; entrada marca
//   first_reply_at/'respondeu' e encerra a cadência com on_reply_behavior 'cancel';
// - is_suppressed (:65-72) com as variantes do 9º dígito; suppress_contact (:77-135) para reason <> 'bounce';
// - reserve_instance_send / reserve_email_send sempre liberam (teto e janela do número têm teste próprio).
// A porta send-evolution-message é imitada por evolutionPort: confere o destinatário com o checkRecipient
// REAL e só então "chama a Evolution" (registra em db.evolution).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { checkRecipient, isPhoneSuppressed, type RecipientContact } from "../compliance.ts";

export type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };
type Handler = (body: Row) => Promise<{ data: unknown; error: { message: string } | null }>;
type Rpc = (args: Row) => unknown;

export interface FakeOptions {
  clock: () => Date;
  /** Trigger de resposta encerra a cadência (padrão true). false prova a rede de segurança do processador. */
  replyClosesCadence?: boolean;
}

// Telefone como o banco guarda (normalize_phone_br): só dígitos, com 55 e o 9º dígito.
export function normPhone(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (!d) return "";
  if (!d.startsWith("55") && (d.length === 10 || d.length === 11)) d = `55${d}`;
  if (d.length === 12 && Number(d[4]) >= 6) d = `${d.slice(0, 4)}9${d.slice(4)}`;
  return d;
}

function readPath(row: Row, col: string): unknown {
  const m = col.match(/^(\w+)->>(\w+)$/);
  if (!m) return row[col];
  const obj = row[m[1]] as Row | null | undefined;
  const v = obj?.[m[2]];
  return v === undefined || v === null ? null : String(v);
}

const clone = <T>(v: T): T => structuredClone(v);

class Query implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" = "select";
  private filters: Array<(r: Row) => boolean> = [];
  private sort: { col: string; asc: boolean } | null = null;
  private max: number | null = null;
  private skip = 0;
  private one: "single" | "maybe" | null = null;
  private countOnly = false;
  private returning = false;
  private payload: Row | Row[] | null = null;
  private joinSequence = false;

  constructor(private db: FakeDb, private table: string) {}

  select(cols = "*", opts: { count?: string; head?: boolean } = {}): this {
    if (this.op === "select") {
      this.countOnly = !!opts.head;
      this.joinSequence = /followup_sequences!inner/.test(cols);
    } else this.returning = true;
    return this;
  }
  insert(rows: Row | Row[]): this { this.op = "insert"; this.payload = rows; return this; }
  update(patch: Row): this { this.op = "update"; this.payload = patch; return this; }

  eq(col: string, v: unknown): this { this.filters.push((r) => readPath(r, col) === v); return this; }
  neq(col: string, v: unknown): this { this.filters.push((r) => readPath(r, col) !== v); return this; }
  gt(col: string, v: unknown): this { this.filters.push((r) => cmp(readPath(r, col), v) > 0); return this; }
  gte(col: string, v: unknown): this { this.filters.push((r) => cmp(readPath(r, col), v) >= 0); return this; }
  lt(col: string, v: unknown): this { this.filters.push((r) => cmp(readPath(r, col), v) < 0); return this; }
  lte(col: string, v: unknown): this { this.filters.push((r) => cmp(readPath(r, col), v) <= 0); return this; }
  in(col: string, vs: unknown[]): this { this.filters.push((r) => vs.includes(readPath(r, col))); return this; }
  is(col: string, v: unknown): this { this.filters.push((r) => (readPath(r, col) ?? null) === v); return this; }
  filter(col: string, op: string, v: unknown): this {
    if (op !== "eq") throw new Error(`fake: filter ${op} não suportado`);
    return this.eq(col, v);
  }
  order(col: string, opts: { ascending?: boolean } = {}): this { this.sort = { col, asc: opts.ascending !== false }; return this; }
  limit(n: number): this { this.max = n; return this; }
  range(from: number, to: number): this { this.skip = from; this.max = to - from + 1; return this; }
  single(): this { this.one = "single"; return this; }
  maybeSingle(): this { this.one = "maybe"; return this; }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, fail);
  }

  private matches(): Row[] {
    let rows = this.db.rows(this.table);
    if (this.joinSequence) {
      rows = rows
        .map((r) => ({ ...r, followup_sequences: this.db.rows("followup_sequences").find((s) => s.id === r.sequence_id) ?? null }))
        .filter((r) => r.followup_sequences);
    }
    return rows.filter((r) => this.filters.every((f) => f(r)));
  }

  private shape(rows: Row[]): Result {
    if (this.one) {
      if (this.one === "single" && rows.length !== 1) return { data: null, error: { message: `fake: ${rows.length} linhas em ${this.table}` } };
      return { data: rows[0] ? clone(rows[0]) : null, error: null };
    }
    return { data: clone(rows), error: null };
  }

  private run(): Result {
    if (this.op === "insert") {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) => this.db.insertRow(this.table, r));
      return this.returning ? this.shape(list) : { data: null, error: null };
    }
    if (this.op === "update") {
      const hit = this.db.rows(this.table).filter((r) => this.filters.every((f) => f(r)));
      for (const r of hit) Object.assign(r, clone(this.payload as Row));
      return this.returning ? this.shape(hit) : { data: null, error: null };
    }
    let rows = this.matches();
    if (this.countOnly) return { data: null, error: null, count: rows.length };
    if (this.sort) {
      const { col, asc } = this.sort;
      rows = [...rows].sort((a, b) => (asc ? 1 : -1) * cmp(readPath(a, col), readPath(b, col)));
    }
    if (this.skip) rows = rows.slice(this.skip);
    if (this.max !== null) rows = rows.slice(0, this.max);
    return this.shape(rows);
  }
}

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
function isoTime(v: unknown): number | null {
  if (typeof v !== "string" || !ISO_TS.test(v)) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

function cmp(a: unknown, b: unknown): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === "boolean" || typeof b === "boolean") return Number(a) - Number(b);
  // timestamptz: compara o instante, não o texto ("...00Z" e "...00.000Z" são o mesmo momento).
  const ta = isoTime(a);
  const tb = isoTime(b);
  if (ta !== null && tb !== null) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
}

export class FakeDb {
  readonly tables: Record<string, Row[]> = {};
  readonly rpcCalls: Array<[string, Row]> = [];
  readonly invokes: Array<[string, Row]> = [];
  /** O que de fato saiu pela Evolution (depois da porta conferir o destinatário). */
  readonly evolution: Array<Row & { at: string }> = [];
  readonly handlers: Record<string, Handler> = {};
  readonly rpcs: Record<string, Rpc>;
  private seq = 0;

  constructor(readonly opts: FakeOptions) {
    this.rpcs = {
      is_suppressed: (a) => this.isSuppressed(a.p_phone, a.p_email),
      is_excluded_company: () => false,
      normalize_phone_br: (a) => normPhone(a.p),
      reserve_instance_send: () => ({ allowed: true, sent: 1, cap: 100 }),
      release_instance_send: () => null,
      reserve_email_send: () => ({ allowed: true, sent: 1, cap: 100 }),
      release_email_send: () => null,
      suppress_contact: (a) => this.suppressContact(String(a.p_contact_id), String(a.p_reason), String(a.p_source), a.p_note),
    };
    this.handlers["send-evolution-message"] = (body) => this.evolutionPort(body);
  }

  get client(): SupabaseClient {
    return {
      from: (table: string) => new Query(this, table),
      rpc: (fn: string, args: Row = {}) => {
        this.rpcCalls.push([fn, args]);
        const impl = this.rpcs[fn];
        if (!impl) return Promise.resolve({ data: null, error: { message: `fake: rpc ${fn} não existe` } });
        return Promise.resolve({ data: impl(args), error: null });
      },
      functions: {
        invoke: (name: string, { body }: { body: Row }) => {
          this.invokes.push([name, body]);
          const h = this.handlers[name];
          if (!h) return Promise.resolve({ data: null, error: { message: `fake: function ${name} não existe` } });
          return h(body);
        },
      },
    } as unknown as SupabaseClient;
  }

  rows(table: string): Row[] {
    return (this.tables[table] ??= []);
  }

  seed(table: string, rows: Row[]): void {
    for (const r of rows) this.insertRow(table, r, false);
  }

  get(table: string, id: string): Row | undefined {
    return this.rows(table).find((r) => r.id === id);
  }

  insertRow(table: string, input: Row, fireTriggers = true): Row {
    const row: Row = { id: `${table}-${++this.seq}`, created_at: this.opts.clock().toISOString(), ...clone(input) };
    this.rows(table).push(row);
    if (fireTriggers && table === "conversation_messages") this.touchContact(row);
    return row;
  }

  // trigger conversation_messages_touch_contact
  private touchContact(m: Row): void {
    const contact = this.get("contacts", String(m.contact_id));
    if (!contact) return;
    const at = String(m.created_at);
    if (m.direction === "inbound") {
      contact.last_inbound_at = at;
      contact.first_reply_at ??= at;
      if (contact.status === "novo" || contact.status === "contatado") contact.status = "respondeu";
      if (this.opts.replyClosesCadence === false) return;
      for (const e of this.rows("followup_enrollments")) {
        const s = this.get("followup_sequences", String(e.sequence_id));
        if (e.contact_id === contact.id && e.status === "active" && s?.on_reply_behavior === "cancel") {
          Object.assign(e, { status: "replied", completed_at: this.opts.clock().toISOString() });
        }
      }
    } else if (m.direction === "outbound" && m.status !== "failed") {
      if (cmp(contact.last_outbound_at ?? null, at) < 0) contact.last_outbound_at = at;
      contact.first_outbound_at ??= at;
      if (contact.status === "novo") contact.status = "contatado";
    }
  }

  private isSuppressed(phone: unknown, email: unknown): boolean {
    const p = normPhone(phone);
    const e = String(email ?? "").trim().toLowerCase();
    return this.rows("suppression_list").some((s) =>
      (!!p && !!s.phone && normPhone(s.phone) === p) || (!!e && !!s.email && String(s.email).toLowerCase() === e)
    );
  }

  // suppress_contact para pedido de saída (o ramo de bounce não é usado aqui).
  private suppressContact(contactId: string, reason: string, source: string, note: unknown): Row {
    const c = this.get("contacts", contactId);
    if (!c) return { ok: false, error: "contato não encontrado" };
    const now = this.opts.clock().toISOString();
    const email = String((c.custom_fields as Row | null)?.email ?? "");
    if (normPhone(c.phone)) this.insertRow("suppression_list", { phone: normPhone(c.phone), reason, source, contact_id: c.id, note });
    if (email) this.insertRow("suppression_list", { email: email.toLowerCase(), reason, source, contact_id: c.id, note });
    Object.assign(c, { status: "optout", is_blacklisted: true, updated_at: now });
    let enrollments = 0;
    for (const e of this.rows("followup_enrollments")) {
      if (e.contact_id === c.id && (e.status === "active" || e.status === "paused")) { Object.assign(e, { status: "cancelled", completed_at: now }); enrollments++; }
    }
    let flows = 0;
    for (const f of this.rows("flow_executions")) {
      if (f.contact_id === c.id && ["waiting", "running", "in_progress"].includes(String(f.status))) { Object.assign(f, { status: "cancelled", completed_at: now }); flows++; }
    }
    for (const t of this.rows("sdr_tasks")) {
      if (t.contact_id === c.id && t.status === "open") Object.assign(t, { status: "skipped", done_at: now });
    }
    return { ok: true, enrollments_cancelled: enrollments, flows_cancelled: flows };
  }

  // send-evolution-message: com contato, a regra completa; sem contato, a supressão pelo número. Depois "envia".
  private async evolutionPort(body: Row): Promise<{ data: unknown; error: null }> {
    const db = this.client;
    const phone = normPhone(body.phone_number);
    if (body.contact_id) {
      const contact = this.get("contacts", String(body.contact_id)) as RecipientContact | undefined;
      const check = contact
        ? await checkRecipient(db, contact, "whatsapp", { phone })
        : { ok: !(await isPhoneSuppressed(db, phone)), reason: "suprimido" as const };
      if (!check.ok) return { data: { success: false, skipped: true, reason: check.reason }, error: null };
    } else if (await isPhoneSuppressed(db, phone)) {
      return { data: { success: false, skipped: true, reason: "suprimido" }, error: null };
    }
    const messageId = `evo-${this.evolution.length + 1}`;
    this.evolution.push({ ...clone(body), at: this.opts.clock().toISOString(), messageId });
    return { data: { success: true, messageId }, error: null };
  }
}
