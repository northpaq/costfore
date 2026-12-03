// Connects with DATABASE_URL from .env and prints the server version, the database, and whether the
// rankings schema exists, with its tables. Never prints the URL or credentials.
// Run: npm run db:check -w @haunting/store   (for Amplify, use `aws amplifygen3 db connect` instead)
import pg from "pg";

const url = process.env.DATABASE_URL;
const schema = process.env.DB_SCHEMA || "haunting";
if (!url) {
  console.error("Missing in .env: DATABASE_URL");
  process.exit(1);
}
const started = Date.now();
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
try {
  await client.connect();
  const { rows: [info] } = await client.query("select version() as version, current_database() as db, has_database_privilege(current_database(), 'CREATE') as can_create");
  const { rows: tables } = await client.query("select table_name from information_schema.tables where table_schema = $1 order by 1", [schema]);
  console.log(`Connected in ${Date.now() - started} ms`);
  console.log(`Server: ${info.version}`);
  console.log(`Database: ${info.db} (CREATE allowed: ${info.can_create})`);
  console.log(tables.length > 0 ? `Schema "${schema}": ${tables.map((t) => t.table_name).join(", ")}` : `Schema "${schema}": missing or empty`);
} catch (err) {
  const e = err as { code?: string; message?: string };
  console.error(`Connection failed after ${Date.now() - started} ms: ${e.code ?? ""} ${e.message ?? String(err)}`.replace(url, "***"));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
