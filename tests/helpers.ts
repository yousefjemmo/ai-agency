import postgres from "postgres";
import { migrate } from "../scripts/migrate";

/** Creates a fresh, migrated test database. Requires TEST_DATABASE_ADMIN_URL (a server URL with createdb rights). */
export async function freshDb() {
  const admin = process.env.TEST_DATABASE_ADMIN_URL;
  if (!admin) throw new Error("Set TEST_DATABASE_ADMIN_URL, e.g. postgres://agency@localhost:5432/postgres");
  const name = `agency_test_${process.pid}_${Date.now()}`;
  const a = postgres(admin, { max: 1, onnotice: () => {} });
  await a.unsafe(`CREATE DATABASE ${name}`);
  await a.end();
  const url = admin.replace(/\/[^/?]+(\?|$)/, `/${name}$1`);
  await migrate(url, () => {});
  const sql = postgres(url, { max: 5, onnotice: () => {} });
  return {
    sql,
    url,
    async drop() {
      await sql.end();
      const b = postgres(admin, { max: 1, onnotice: () => {} });
      await b.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await b.end();
    },
  };
}
