import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { loadRankingWithRetry, retryAfterMs } from "../lib/ranking-retry";
import { rankingResponse, RANKING_RETRY_AFTER_S } from "../lib/ranking-response";

const ok = { kind: "not_rankable", reason: "no_rankings_yet", building: null, asOf: null };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function harness(answers: (Response | Error)[]) {
  const calls: string[] = [];
  const waits: number[] = [];
  const fetchFake = (async (url: string) => {
    calls.push(url);
    const a = answers.shift() ?? new Error("no more answers");
    if (a instanceof Error) throw a;
    return a;
  }) as unknown as typeof fetch;
  return { calls, waits, opts: { fetch: fetchFake, sleep: async (ms: number) => void waits.push(ms) } };
}

describe("loadRankingWithRetry", () => {
  it("succeeds after the database wakes: two 503s, then the ranking", async () => {
    const h = harness([json({}, 503, { "Retry-After": "3" }), json({}, 503, { "Retry-After": "3" }), json(ok)]);
    expect(await loadRankingWithRetry("/api/building/1/ranking", h.opts)).toEqual(ok);
    expect(h.calls).toHaveLength(3);
    expect(h.waits).toEqual([3000, 3000]);
  });

  it("gives up after 4 tries and reports the entry unavailable", async () => {
    const h = harness([json({}, 503), new TypeError("Failed to fetch"), json({}, 503), json({}, 503), json(ok)]);
    expect(await loadRankingWithRetry("/r", h.opts)).toMatchObject({ kind: "error", source: "rankings" });
    expect(h.calls).toHaveLength(4);
    expect(h.waits).toEqual([3000, 3000, 3000]);
  });

  it("does not retry an answer that waiting won't change", async () => {
    const h = harness([json({ kind: "bad_request" }, 400), json(ok)]);
    expect(await loadRankingWithRetry("/r", h.opts)).toMatchObject({ kind: "error", reason: "http" });
    expect(h.calls).toHaveLength(1);
  });

  it("never makes more than `attempts` calls or waits after the last one (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), fc.array(fc.constantFrom(200, 503, 500, -1), { minLength: 6, maxLength: 6 }), async (attempts, codes) => {
        const h = harness(codes.map((c) => (c === -1 ? new TypeError("offline") : json(ok, c))));
        const r = await loadRankingWithRetry("/r", { ...h.opts, attempts });
        const firstFinal = codes.findIndex((c) => c !== 503 && c !== -1);
        const expectedCalls = firstFinal === -1 ? attempts : Math.min(firstFinal + 1, attempts);
        expect(h.calls).toHaveLength(expectedCalls);
        expect(h.waits).toHaveLength(expectedCalls - 1);
        expect(r.kind === "error").toBe(!(firstFinal !== -1 && firstFinal < attempts && codes[firstFinal] === 200));
      }),
    );
  });
});

describe("retryAfterMs", () => {
  it("reads whole seconds and caps the wait at 10 s", () => {
    expect(retryAfterMs("3")).toBe(3000);
    expect(retryAfterMs(" 120 ")).toBe(10_000);
    expect(retryAfterMs(null)).toBeNull();
    expect(retryAfterMs("Wed, 21 Oct 2026 07:28:00 GMT")).toBeNull();
    expect(retryAfterMs("-1")).toBeNull();
  });
});

describe("rankingResponse", () => {
  it("answers a failed lookup with 503, Retry-After and no caching, without the error message", async () => {
    const res = rankingResponse({ kind: "error", source: "rankings", reason: "timeout", message: "connect to 10.0.0.5 timed out" });
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe(String(RANKING_RETRY_AFTER_S));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.text()).not.toContain("10.0.0.5");
  });

  it("answers a lookup with 200, cached at the edge for an hour", async () => {
    const res = rankingResponse(ok as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300, s-maxage=3600");
    expect(await res.json()).toEqual(ok);
  });
});

describe("cache headers", async () => {
  const { CACHE_REPORT, CACHE_RANKINGS, NO_STORE } = await import("../lib/cache-headers");
  it("share successful answers at the edge, and never store errors", () => {
    for (const v of [CACHE_REPORT, CACHE_RANKINGS]) expect(v).toMatch(/^public, .*s-maxage=\d+/);
    expect(CACHE_REPORT).toContain("s-maxage=21600"); // the server's own 6-hour cache
    expect(NO_STORE).toBe("no-store");
  });
});
