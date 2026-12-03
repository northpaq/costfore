/**
 * A global daily budget for Gemini calls (aws-platform Requirement 5.1, D4). Amplify runs many short-lived
 * server instances, so a per-process counter can't cap total spend; this one is counted in PostgreSQL.
 */
import type pg from "pg";
import { assertCivilDate } from "./rows";
import { qualified } from "./schema";

export interface SummaryBudget {
  /** Records one call for `day` (a UTC civil date) and returns true, or returns false once `limit` calls are spent. */
  trySpend(day: string, limit: number): Promise<boolean>;
}

function checkArgs(day: string, limit: number) {
  assertCivilDate(day, "day");
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("limit must be a positive integer");
}

/** The UTC civil date of an instant: the budget resets at 00:00 UTC. */
export function budgetDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function createPgBudget(opts: { pool: pg.Pool; schema: string }): SummaryBudget {
  const table = qualified(opts.schema, "summary_budget");
  return {
    async trySpend(day, limit) {
      checkArgs(day, limit);
      // One statement, so concurrent instances can't both take the last call: the row lock serializes them.
      const { rowCount } = await opts.pool.query(
        `insert into ${table} as b (day, calls) values ($1::date, 1)
         on conflict (day) do update set calls = b.calls + 1 where b.calls < $2
         returning calls`,
        [day, limit],
      );
      return rowCount === 1;
    },
  };
}

export function createMemoryBudget(): SummaryBudget & { spent(day: string): number } {
  const calls = new Map<string, number>();
  return {
    async trySpend(day, limit) {
      checkArgs(day, limit);
      const n = calls.get(day) ?? 0;
      if (n >= limit) return false;
      calls.set(day, n + 1);
      return true;
    },
    spent: (day) => calls.get(day) ?? 0,
  };
}
