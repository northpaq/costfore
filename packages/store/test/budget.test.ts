import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { budgetDay, createMemoryBudget } from "../src";

describe("memory budget", () => {
  it("allows exactly `limit` calls a day, and each day starts at 0 (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 30 }), fc.array(fc.constantFrom("2026-12-01", "2026-12-02", "2026-12-03"), { maxLength: 120 }), async (limit, days) => {
        const b = createMemoryBudget();
        const granted = new Map<string, number>();
        for (const d of days) if (await b.trySpend(d, limit)) granted.set(d, (granted.get(d) ?? 0) + 1);
        for (const d of new Set(days)) {
          const asked = days.filter((x) => x === d).length;
          expect(granted.get(d) ?? 0).toBe(Math.min(asked, limit));
        }
      }),
    );
  });

  it("refuses the 501st call of a day", async () => {
    const b = createMemoryBudget();
    for (let i = 0; i < 500; i++) expect(await b.trySpend("2026-12-01", 500)).toBe(true);
    expect(await b.trySpend("2026-12-01", 500)).toBe(false);
    expect(await b.trySpend("2026-12-02", 500)).toBe(true);
  });

  it("rejects a bad day or limit", async () => {
    const b = createMemoryBudget();
    await expect(b.trySpend("12/01/2026", 5)).rejects.toThrow();
    await expect(b.trySpend("2026-12-01", 0)).rejects.toThrow(RangeError);
  });
});

describe("budgetDay", () => {
  it("is the UTC date, so the budget resets at 00:00 UTC", () => {
    expect(budgetDay(new Date("2026-12-01T23:59:59.999Z"))).toBe("2026-12-01");
    expect(budgetDay(new Date("2026-12-02T00:00:00.000Z"))).toBe("2026-12-02");
    // 7 pm in New York on Dec 1 is already Dec 2 in UTC.
    expect(budgetDay(new Date("2026-12-01T19:00:00-05:00"))).toBe("2026-12-02");
  });
});
