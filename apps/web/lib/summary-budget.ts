/**
 * The global Gemini budget check (aws-platform Requirement 5.1). Fails closed: if the count can't be
 * recorded, no Gemini call is made. Pure apart from the injected budget, clock and logger.
 */
import { budgetDay, type SummaryBudget } from "@haunting/store";

export const DEFAULT_DAILY_LIMIT = 500;

/** SUMMARY_DAILY_LIMIT, or the default when unset or not a positive integer. */
export function dailyLimit(raw: string | undefined): number {
  const n = Number(raw?.trim());
  return raw && Number.isSafeInteger(n) && n >= 1 ? n : DEFAULT_DAILY_LIMIT;
}

export async function spendSummaryBudget(
  budget: () => Promise<SummaryBudget>,
  opts: { limit: number; now?: () => Date; log?: (msg: string) => void },
): Promise<boolean> {
  try {
    return await (await budget()).trySpend(budgetDay((opts.now ?? (() => new Date()))()), opts.limit);
  } catch (err) {
    (opts.log ?? console.error)(`[summary] budget check failed, refusing the call: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
