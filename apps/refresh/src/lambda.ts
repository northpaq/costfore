/**
 * The nightly refresh on AWS Lambda (aws-platform D3, task 4.1), started by EventBridge Scheduler at 06:00 UTC.
 * It reaches the Amplify database with its own IAM role (AMPLIFY_* variables set by the CDK stack) and reads
 * the Socrata app token from SSM Parameter Store. A failed run throws, so Lambda counts an error and the alarm fires.
 */
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createStoreFromEnv, type RankingStore } from "@haunting/store";
import { runRefresh, type RefreshResult } from "./refresh";

/** Lambda's limit is 15 minutes; the run stops itself 13 minutes in, so it records a failed run instead of being killed. */
export const LAMBDA_DEADLINE_MS = 13 * 60_000;
/** Time kept back from Lambda's own remaining time, for recording the outcome and closing connections. */
export const SAFETY_MARGIN_MS = 60_000;
export const DEFAULT_TOKEN_PARAMETER = "/haunting/socrata-app-token";

export interface LambdaDeps {
  openStore: () => Promise<RankingStore>;
  /** Decrypted value of an SSM SecureString, or undefined if it isn't there. */
  getParameter: (name: string) => Promise<string | undefined>;
  fetch: typeof fetch;
  log: (line: string) => void;
}

/** 13 minutes, or less if Lambda has less time left than that plus the safety margin. */
export function refreshDeadline(remainingMs: number | undefined): number {
  if (remainingMs === undefined || !Number.isFinite(remainingMs)) return LAMBDA_DEADLINE_MS;
  return Math.max(30_000, Math.min(LAMBDA_DEADLINE_MS, remainingMs - SAFETY_MARGIN_MS));
}

export async function handleRefresh(
  deps: LambdaDeps,
  env: NodeJS.ProcessEnv,
  remainingMs?: number,
): Promise<{ runId: number; publishedAt: string; rowCounts: Record<string, number>; durationMs: number }> {
  // The token only raises Socrata's rate limits, so a missing one slows the run down but doesn't stop it.
  let appToken: string | undefined;
  try {
    appToken = (await deps.getParameter(env.SOCRATA_TOKEN_PARAMETER || DEFAULT_TOKEN_PARAMETER))?.trim() || undefined;
  } catch (err) {
    deps.log(`Socrata app token unavailable, running without it: ${err instanceof Error ? err.name : String(err)}`);
  }
  const store = await deps.openStore();
  let result: RefreshResult;
  try {
    result = await runRefresh({ store, fetch: deps.fetch, appToken, deadlineMs: refreshDeadline(remainingMs), log: deps.log });
  } finally {
    await store.close().catch(() => undefined);
  }
  if (!result.ok) throw new Error(`Refresh run ${result.runId ?? "(not recorded)"} failed: ${result.error}`);
  return { runId: result.runId, publishedAt: result.published.publishedAt, rowCounts: result.rowCounts, durationMs: result.durationMs };
}

const ssm = new SSMClient({});

export const handler = async (_event: unknown, context?: { getRemainingTimeInMillis?: () => number }) =>
  handleRefresh(
    {
      openStore: () => createStoreFromEnv(process.env, { max: 2 }),
      getParameter: async (name) => (await ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true }))).Parameter?.Value,
      fetch,
      log: (line) => console.log(line),
    },
    process.env,
    context?.getRemainingTimeInMillis?.(),
  );
