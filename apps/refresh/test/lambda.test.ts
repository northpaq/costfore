import { describe, expect, it, vi } from "vitest";
import { createMemoryStore, type RankingStore } from "@haunting/store";

vi.mock("../src/refresh", () => ({ runRefresh: vi.fn() }));
const { runRefresh } = await import("../src/refresh");
const { DEFAULT_TOKEN_PARAMETER, handleRefresh, LAMBDA_DEADLINE_MS, refreshDeadline } = await import("../src/lambda");

const published = { runId: 7, formulaVersion: "v1", windowStart: "2023-12-01", windowEnd: "2026-12-01", sourceAsOf: {}, publishedAt: "2026-12-01T06:07:00.000Z" };

function deps(store: RankingStore, token: string | Error | undefined = "tok") {
  const asked: string[] = [];
  const logs: string[] = [];
  return {
    asked,
    logs,
    deps: {
      openStore: async () => store,
      getParameter: async (name: string) => {
        asked.push(name);
        if (token instanceof Error) throw token;
        return token;
      },
      fetch: (async () => new Response("")) as unknown as typeof fetch,
      log: (l: string) => logs.push(l),
    },
  };
}

describe("handleRefresh", () => {
  it("runs the refresh with the SSM token and a 13-minute deadline, and closes the store", async () => {
    const store = createMemoryStore();
    const close = vi.spyOn(store, "close");
    vi.mocked(runRefresh).mockResolvedValueOnce({ ok: true, runId: 7, published, rowCounts: { pluto: 3 }, stats: {} as never, durationMs: 1234 });
    const h = deps(store);
    await expect(handleRefresh(h.deps, {}, 900_000)).resolves.toEqual({ runId: 7, publishedAt: published.publishedAt, rowCounts: { pluto: 3 }, durationMs: 1234 });
    expect(h.asked).toEqual([DEFAULT_TOKEN_PARAMETER]);
    expect(vi.mocked(runRefresh).mock.lastCall?.[0]).toMatchObject({ store, appToken: "tok", deadlineMs: LAMBDA_DEADLINE_MS });
    expect(close).toHaveBeenCalledOnce();
  });

  it("throws on a failed run, so Lambda records an error and the alarm fires", async () => {
    const store = createMemoryStore();
    const close = vi.spyOn(store, "close");
    vi.mocked(runRefresh).mockResolvedValueOnce({ ok: false, runId: 8, error: "violations: timeout", rowCounts: {}, durationMs: 10 });
    await expect(handleRefresh(deps(store).deps, {})).rejects.toThrow("Refresh run 8 failed: violations: timeout");
    expect(close).toHaveBeenCalledOnce();
  });

  it("runs without a token when SSM fails, and says so without printing any value", async () => {
    vi.mocked(runRefresh).mockResolvedValueOnce({ ok: true, runId: 9, published, rowCounts: {}, stats: {} as never, durationMs: 1 });
    const h = deps(createMemoryStore(), Object.assign(new Error("secret-ish detail"), { name: "AccessDeniedException" }));
    await handleRefresh(h.deps, { SOCRATA_TOKEN_PARAMETER: "/other/name" });
    expect(h.asked).toEqual(["/other/name"]);
    expect(vi.mocked(runRefresh).mock.lastCall?.[0].appToken).toBeUndefined();
    expect(h.logs.join("\n")).toContain("AccessDeniedException");
    expect(h.logs.join("\n")).not.toContain("secret-ish");
  });
});

describe("refreshDeadline", () => {
  it("is 13 minutes, or Lambda's remaining time less a minute, whichever is shorter", () => {
    expect(refreshDeadline(undefined)).toBe(LAMBDA_DEADLINE_MS);
    expect(refreshDeadline(900_000)).toBe(LAMBDA_DEADLINE_MS); // a fresh 15-minute invocation
    expect(refreshDeadline(600_000)).toBe(540_000);
    expect(refreshDeadline(10_000)).toBe(30_000); // never below 30 s
  });

  it("always leaves at least the safety margin when Lambda has time for it (property)", async () => {
    const fc = (await import("fast-check")).default;
    fc.assert(
      fc.property(fc.integer({ min: 90_001, max: 900_000 }), (remaining) => {
        const d = refreshDeadline(remaining);
        expect(d).toBeLessThanOrEqual(remaining - 60_000);
        expect(d).toBeLessThanOrEqual(LAMBDA_DEADLINE_MS);
      }),
    );
  });
});
