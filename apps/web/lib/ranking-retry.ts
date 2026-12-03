/**
 * Browser-side retry for the ranking entry (aws-platform Requirement 2.5). Amplify's database sleeps after
 * 5 minutes without traffic and takes a few seconds to wake, so the page's first lookup can fail.
 * Pure apart from the injected fetch and sleep.
 */
import type { RankingLookup } from "@haunting/store";

export interface RetryOptions {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  /** Total tries, the first included. Default 4. */
  attempts?: number;
  /** Wait between tries when the server doesn't say. Default 3 s. */
  delayMs?: number;
  signal?: AbortSignal;
}

const MAX_WAIT_MS = 10_000;
const unavailable = (reason: "network" | "timeout" | "http"): RankingLookup => ({ kind: "error", source: "rankings", reason, message: "" });

/** `Retry-After` in seconds (the only form this API sends), capped; null if missing or unreadable. */
export function retryAfterMs(header: string | null): number | null {
  if (header === null || !/^\d{1,4}$/.test(header.trim())) return null;
  return Math.min(Number(header.trim()) * 1000, MAX_WAIT_MS);
}

/** Retries only a 503 or a network failure; any other answer is final. Resolves to an error lookup when tries run out. */
export async function loadRankingWithRetry(url: string, opts: RetryOptions): Promise<RankingLookup> {
  const attempts = Math.max(1, opts.attempts ?? 4);
  let last: RankingLookup = unavailable("network");
  for (let i = 0; i < attempts; i++) {
    let wait = opts.delayMs ?? 3000;
    try {
      const res = await opts.fetch(url, { signal: opts.signal });
      if (res.ok) return (await res.json()) as RankingLookup;
      if (res.status !== 503) return unavailable("http");
      last = unavailable("network");
      wait = retryAfterMs(res.headers.get("Retry-After")) ?? wait;
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      last = unavailable("network");
    }
    if (i < attempts - 1) await opts.sleep(wait);
  }
  return last;
}
