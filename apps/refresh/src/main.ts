/**
 * Entry point for manual runs from a laptop (the nightly run is lambda.ts):
 *   npm run refresh -w @haunting/refresh   (uses DATABASE_URL from the root .env)
 * Exit code 0 when rankings were published, 1 otherwise.
 */
import { createStoreFromEnv } from "@haunting/store";
import { runRefresh } from "./refresh";

async function main(): Promise<number> {
  let store;
  try {
    store = await createStoreFromEnv();
  } catch (err) {
    console.error(`Could not set up the database connection: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  try {
    // Optional overrides for slow Socrata days, local runs only (milliseconds).
    const ms = (name: string) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : undefined);
    const result = await runRefresh({
      store,
      fetch,
      appToken: process.env.SOCRATA_APP_TOKEN,
      socrataTimeoutMs: ms("REFRESH_QUERY_TIMEOUT_MS"),
      deadlineMs: ms("REFRESH_DEADLINE_MS"),
    });
    return result.ok ? 0 : 1;
  } finally {
    await store.close().catch(() => undefined);
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(err);
    process.exitCode = 1;
  },
);
