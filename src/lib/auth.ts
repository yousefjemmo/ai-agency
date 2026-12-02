import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, type Sql } from "./db";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const SESSION_COOKIE = "agency_session";
const SESSION_DAYS = 14;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(expected, actual);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  return null;
}

export async function ownerExists(sql: Sql = db()) {
  const [r] = await sql`SELECT count(*)::int AS n FROM owner_account`;
  return r.n > 0;
}

/** Starts a session. With `pending`, the authenticator code is still required (10 minutes to enter it). */
export async function createSession(sql: Sql = db(), pending = false) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + (pending ? 10 * 60_000 : SESSION_DAYS * 86400_000));
  await sql`INSERT INTO sessions (token_hash, expires_at, mfa_pending) VALUES (${sha256(token)}, ${expires}, ${pending})`;
  await sql`DELETE FROM sessions WHERE expires_at < now()`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    expires,
  });
}

export async function isLoggedIn(sql: Sql = db()): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return false;
  const rows = await sql`SELECT 1 FROM sessions WHERE token_hash = ${sha256(token)} AND expires_at > now() AND NOT mfa_pending`;
  return rows.length > 0;
}

/** True if the password was correct and only the authenticator code is missing. */
export async function hasPendingMfa(sql: Sql = db()): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return false;
  const rows = await sql`SELECT 1 FROM sessions WHERE token_hash = ${sha256(token)} AND expires_at > now() AND mfa_pending`;
  return rows.length > 0;
}

/** Turns the pending session into a full one (after a correct code). */
export async function completeMfa(sql: Sql = db()) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return;
  await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
  await createSession(sql, false);
}

/** Logs out every device (e.g. after changing the password). */
export async function destroyAllSessions(sql: Sql = db()) {
  await sql`DELETE FROM sessions`;
}

/** Call at the top of every owner-only page and server action. */
export async function requireOwner() {
  if (!(await isLoggedIn())) redirect("/login");
}

export async function destroySession(sql: Sql = db()) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
  jar.delete(SESSION_COOKIE);
}
