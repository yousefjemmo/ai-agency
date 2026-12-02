import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __agencySql: ReturnType<typeof postgres> | undefined;
}

function create() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  return postgres(url, { max: 10, onnotice: () => {} });
}

/** Shared connection pool (reused across hot reloads in development). */
export function db() {
  if (!globalThis.__agencySql) globalThis.__agencySql = create();
  return globalThis.__agencySql;
}

export type Sql = ReturnType<typeof postgres>;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export type Tx = postgres.TransactionSql<{}>;
