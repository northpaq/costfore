/**
 * Builds the PostgreSQL pool from the environment (aws-platform design, "Storage").
 * - Local development and tests: DATABASE_URL.
 * - Amplify (server functions and the refresh Lambda): AMPLIFY_BACKEND_BRANCH_ARN with the AMPLIFY_DATABASE_* relay
 *   variables, signed in with a short-lived IAM token from @aws-amplifygen3/db-js. No password exists.
 */
import pg from "pg";
import { createDatabaseConnector } from "@aws-amplifygen3/db-js";
import { assertSchemaName, DEFAULT_SCHEMA } from "./schema";

/** PostgreSQL's `date` type. */
export const DATE_OID = 1082;

/**
 * Type parsers for this pool only (no global mutation): `date` stays the `YYYY-MM-DD` text the server sends.
 * The default parser builds a local-midnight JS Date, which can shift a civil date by a day (data-conventions).
 */
export const pgTypes = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (oid === DATE_OID && format !== "binary") return (value: string) => value;
    return pg.types.getTypeParser(oid, format as "text");
  },
} as pg.CustomTypesConfig;

export type DbConfig =
  | { kind: "url"; url: string; schema: string }
  | { kind: "amplify"; branchArn: string; schema: string };

/** Reads the database settings. Throws "Missing environment variables: ..." with names only, never values. */
export function dbConfigFromEnv(env: NodeJS.ProcessEnv = process.env): DbConfig {
  const schema = assertSchemaName(env.DB_SCHEMA?.trim() || DEFAULT_SCHEMA);
  const url = env.DATABASE_URL?.trim();
  const branchArn = env.AMPLIFY_BACKEND_BRANCH_ARN?.trim();
  if (url && branchArn) throw new Error("Set DATABASE_URL or AMPLIFY_BACKEND_BRANCH_ARN, not both");
  if (url) return { kind: "url", url, schema };
  if (branchArn) return { kind: "amplify", branchArn, schema };
  throw new Error("Missing environment variables: DATABASE_URL or AMPLIFY_BACKEND_BRANCH_ARN");
}

export interface PoolOptions {
  /** Connections per process. Default 2 (aws-platform Requirement 2.7). */
  max?: number;
}

export async function createPool(config: DbConfig, opts: PoolOptions = {}): Promise<pg.Pool> {
  const common = { max: opts.max ?? 2, types: pgTypes, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000 };
  if (config.kind === "url") return new pg.Pool({ connectionString: config.url, ...common });
  // The connector mints a token on first use and refreshes it before expiry; `password` is a per-connection callback.
  const amplify = await createDatabaseConnector({ branchArn: config.branchArn }).pgConfig();
  return new pg.Pool({ ...amplify, ...common });
}
