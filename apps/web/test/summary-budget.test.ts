import { describe, expect, it } from "vitest";
import { createMemoryBudget, type SummaryBudget } from "@haunting/store";
import { dailyLimit, DEFAULT_DAILY_LIMIT, spendSummaryBudget } from "../lib/summary-budget";

describe("spendSummaryBudget", () => {
  it("refuses the 501st call of a UTC day, and allows calls again the next day", async () => {
    const budget = createMemoryBudget();
    let now = new Date("2026-12-01T12:00:00Z");
    const spend = () => spendSummaryBudget(async () => budget, { limit: 500, now: () => now });
    for (let i = 0; i < 500; i++) expect(await spend()).toBe(true);
    expect(await spend()).toBe(false);
    now = new Date("2026-12-02T00:00:00Z");
    expect(await spend()).toBe(true);
  });

  it("fails closed: a database error refuses the call and is logged", async () => {
    const logs: string[] = [];
    const broken: SummaryBudget = { trySpend: async () => { throw Object.assign(new Error("connection terminated"), { code: "57P01" }); } };
    expect(await spendSummaryBudget(async () => broken, { limit: 500, log: (m) => logs.push(m) })).toBe(false);
    expect(await spendSummaryBudget(async () => { throw new Error("Missing environment variables: DATABASE_URL or AMPLIFY_BACKEND_BRANCH_ARN"); }, { limit: 500, log: (m) => logs.push(m) })).toBe(false);
    expect(logs).toHaveLength(2);
  });
});

describe("dailyLimit", () => {
  it("reads SUMMARY_DAILY_LIMIT, falling back to 500", () => {
    expect(dailyLimit("120")).toBe(120);
    expect(dailyLimit(undefined)).toBe(DEFAULT_DAILY_LIMIT);
    for (const bad of ["", "0", "-5", "1.5", "lots"]) expect(dailyLimit(bad)).toBe(DEFAULT_DAILY_LIMIT);
  });
});
