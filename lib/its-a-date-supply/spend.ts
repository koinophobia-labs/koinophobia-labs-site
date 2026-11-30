/**
 * Monthly Foursquare spending cap (WO-0367).
 *
 * Foursquare Places is pay-as-you-go: Pro calls (search with the default Pro fields) cost $15.00 per
 * 1,000 and Premium calls (a search that asks for a Premium field such as `hours`) $18.75 per 1,000.
 * The free first 500 calls are ignored, so every call is counted. Costs are kept in millicents
 * (1/1000 of a cent): a Pro call is 1,500 and a Premium call 1,875.
 *
 * Every Foursquare call asks `allow(cost)` first and calls `record(cost, kind)` after. Over the cap
 * the site stops calling Foursquare and answers as it does when Foursquare fails, so the apps fall
 * back to their curated spots. The month is the UTC month ("2026-11").
 *
 * Budget: FOURSQUARE_MONTHLY_BUDGET_USD (default 20; invalid or negative values mean 20; 0 turns
 * Foursquare off).
 *
 * Storage: with POSTGRES_URL or DATABASE_URL, one row per month in its_a_date_fsq_spend
 * (db/025_its_a_date_fsq_spend.sql), shared by every server instance. Without a database, or once
 * the database errors, each instance keeps its own meter in memory with a share of the budget:
 * what is left of the budget divided by FOURSQUARE_SPEND_INSTANCE_SHARE (default 4, so $5 per
 * instance from a fresh month). It never fails open.
 *
 * Logs never carry keys, connection strings, coordinates or anything about the user.
 */
import { Pool } from "pg";
import type { Env } from "./types";

export const FSQ_PRO_MILLICENTS = 1500;
export const FSQ_PREMIUM_MILLICENTS = 1875;
export const DEFAULT_MONTHLY_BUDGET_USD = 20;
export const DEFAULT_INSTANCE_SHARE = 4;
/** Millicents per US dollar. */
const PER_USD = 100_000;

export type FoursquareCallKind = "pro" | "premium";

export const SPEND_TABLE_SQL = `create table if not exists its_a_date_fsq_spend (
  month text primary key,
  millicents bigint not null default 0,
  updated_at timestamptz not null default now()
)`;

/** Shared storage for the month's total. Both return the month's total in millicents. */
export interface SpendStore {
  get(month: string): Promise<number>;
  add(month: string, millicents: number): Promise<number>;
}

export function monthlyBudgetUsd(env: Env): number {
  const raw = env.FOURSQUARE_MONTHLY_BUDGET_USD?.trim();
  if (!raw) return DEFAULT_MONTHLY_BUDGET_USD;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_MONTHLY_BUDGET_USD;
}

export function instanceShare(env: Env): number {
  const raw = env.FOURSQUARE_SPEND_INSTANCE_SHARE?.trim();
  if (!raw) return DEFAULT_INSTANCE_SHARE;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1 ? value : DEFAULT_INSTANCE_SHARE;
}

/** The UTC month, "2026-11". */
export const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);

const toMillicents = (usd: number) => Math.floor(usd * PER_USD);
const cents = (millicents: number) => millicents / 1000;

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Postgres store: the table is created lazily, once per instance. */
export class PostgresSpendStore implements SpendStore {
  private ready: Promise<unknown> | null = null;

  constructor(private readonly db: { query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }) {}

  private ensure() {
    this.ready ??= this.db.query(SPEND_TABLE_SQL).catch((error) => { this.ready = null; throw error; });
    return this.ready;
  }

  async get(month: string): Promise<number> {
    await this.ensure();
    const { rows } = await this.db.query("select millicents from its_a_date_fsq_spend where month = $1", [month]);
    return num(rows[0]?.millicents);
  }

  async add(month: string, millicents: number): Promise<number> {
    await this.ensure();
    const { rows } = await this.db.query(
      `insert into its_a_date_fsq_spend (month, millicents) values ($1, $2)
       on conflict (month) do update set millicents = its_a_date_fsq_spend.millicents + excluded.millicents, updated_at = now()
       returning millicents`,
      [month, Math.round(millicents)],
    );
    return num(rows[0]?.millicents);
  }
}

/** A Postgres store when POSTGRES_URL or DATABASE_URL is set, otherwise null. */
export function spendStoreFromEnv(env: Env): SpendStore | null {
  const url = env.POSTGRES_URL?.trim() || env.DATABASE_URL?.trim();
  if (!url) return null;
  const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 2000, query_timeout: 2000, idleTimeoutMillis: 10_000 });
  // An idle client error must never crash the instance; the next query fails and the meter falls back.
  pool.on("error", () => {});
  return new PostgresSpendStore(pool);
}

export interface SpendSnapshot { month: string; spentCents: number; budgetCents: number; shared: boolean }

export interface FoursquareSpendOptions {
  env: Env;
  /** Shared storage, or null for the in-memory meter only. */
  store: SpendStore | null;
  now?: () => number;
  log?: (line: string) => void;
}

/**
 * The monthly gate. `allow` says whether a call of that cost still fits under the budget; `record`
 * adds a call that was made (whatever Foursquare answered, since it may bill it).
 */
export class FoursquareSpend {
  readonly budgetMillicents: number;
  private readonly share: number;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private store: SpendStore | null;
  /** The shared total as last read or written, for the month in `sharedMonth`. */
  private sharedSpent = 0;
  private sharedMonth = "";
  /** In-memory meter (no database, or after the database failed). */
  private memMonth = "";
  private memSpent = 0;
  private memAllowance = 0;
  private reachedMonth = "";
  /** This instance's calls this month, by kind (for the budget_reached log). */
  private callsMonth = "";
  private calls: Record<FoursquareCallKind, number> = { pro: 0, premium: 0 };

  constructor(options: FoursquareSpendOptions) {
    this.budgetMillicents = toMillicents(monthlyBudgetUsd(options.env));
    this.share = instanceShare(options.env);
    this.store = options.store;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.info(line));
  }

  get shared(): boolean { return this.store !== null; }

  /** This instance's in-memory allowance for the month: what is left of the budget, divided by the share. */
  private memory(month: string) {
    if (this.memMonth !== month) {
      const known = this.sharedMonth === month ? this.sharedSpent : 0;
      this.memMonth = month;
      this.memSpent = 0;
      this.memAllowance = Math.max(0, this.budgetMillicents - known) / this.share;
    }
  }

  private fallBack(month: string, error: unknown) {
    this.store = null;
    this.memMonth = "";
    this.memory(month);
    const reason = error instanceof Error && /timeout/i.test(error.message) ? "timeout" : "error";
    this.log(JSON.stringify({
      scope: "its-a-date-foursquare", event: "spend_store_failed", month, reason, fallback: "memory",
      allowanceCents: cents(this.memAllowance),
    }));
  }

  /**
   * Logged once per instance per month, once not even a Pro call (the cheapest) fits. A refused
   * Premium call with room left for Pro calls is not "reached". In memory mode the spend and budget
   * are this instance's share.
   */
  private reached(month: string, spent: number, budget: number) {
    if (this.reachedMonth === month || spent + FSQ_PRO_MILLICENTS <= budget) return;
    this.reachedMonth = month;
    this.log(JSON.stringify({
      scope: "its-a-date-foursquare", event: "budget_reached", month, spentCents: cents(spent), budgetCents: cents(Math.floor(budget)),
      shared: this.shared, calls: this.callsMonth === month ? { ...this.calls } : { pro: 0, premium: 0 },
    }));
  }

  async allow(costMillicents: number): Promise<boolean> {
    const month = monthOf(this.now());
    if (this.budgetMillicents <= 0) {
      this.reached(month, 0, 0);
      return false;
    }
    if (this.store) {
      try {
        const spent = await this.store.get(month);
        this.sharedSpent = spent;
        this.sharedMonth = month;
        if (spent + costMillicents <= this.budgetMillicents) return true;
        this.reached(month, spent, this.budgetMillicents);
        return false;
      } catch (error) {
        this.fallBack(month, error);
      }
    }
    this.memory(month);
    if (this.memSpent + costMillicents <= this.memAllowance) return true;
    this.reached(month, this.memSpent, this.memAllowance);
    return false;
  }

  async record(costMillicents: number, kind: FoursquareCallKind): Promise<void> {
    const month = monthOf(this.now());
    if (this.callsMonth !== month) { this.callsMonth = month; this.calls = { pro: 0, premium: 0 }; }
    this.calls[kind] += 1;
    if (this.store) {
      try {
        this.sharedSpent = await this.store.add(month, costMillicents);
        this.sharedMonth = month;
        return;
      } catch (error) {
        this.fallBack(month, error);
      }
    }
    this.memory(month);
    this.memSpent += costMillicents;
  }

  /** For logs: the month, what is spent (as last seen), the budget, and whether the meter is shared. */
  snapshot(): SpendSnapshot {
    const month = monthOf(this.now());
    const shared = this.shared;
    const spent = shared ? (this.sharedMonth === month ? this.sharedSpent : 0) : (this.memMonth === month ? this.memSpent : 0);
    const budget = shared ? this.budgetMillicents : this.memMonth === month ? this.memAllowance : this.budgetMillicents / this.share;
    return { month, spentCents: cents(spent), budgetCents: cents(Math.floor(budget)), shared };
  }
}

let instance: FoursquareSpend | undefined;

/** The instance-wide gate every route shares, built from process.env on first use. */
export function sharedFoursquareSpend(): FoursquareSpend {
  instance ??= new FoursquareSpend({ env: process.env, store: spendStoreFromEnv(process.env) });
  return instance;
}

/**
 * Runs one Foursquare call under the cap: `null` when the budget can't cover it (nothing is
 * called), otherwise the call's result. The call is recorded whether it succeeded or threw.
 */
export async function underBudget<T>(spend: FoursquareSpend, kind: FoursquareCallKind, call: () => Promise<T>): Promise<{ value: T } | null> {
  const cost = kind === "premium" ? FSQ_PREMIUM_MILLICENTS : FSQ_PRO_MILLICENTS;
  if (!(await spend.allow(cost))) return null;
  try {
    return { value: await call() };
  } finally {
    await spend.record(cost, kind);
  }
}
