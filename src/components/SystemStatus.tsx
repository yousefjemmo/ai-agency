import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import { timeAgo } from "@/lib/labels";

type Check = { ok: boolean; detail: string };

async function latestBackup(): Promise<{ name: string; at: Date } | null> {
  const dir = process.env.BACKUPS_DIR;
  if (!dir) return null;
  try {
    const files = (await readdir(dir)).filter((f) => f.endsWith(".dump"));
    let best: { name: string; at: Date } | null = null;
    for (const f of files) {
      const s = await stat(path.join(dir, f));
      if (!best || s.mtime > best.at) best = { name: f, at: s.mtime };
    }
    return best;
  } catch {
    return null;
  }
}

/** Health overview for the owner: is everything set up and running? */
export async function SystemStatus() {
  const sql = db();
  const [[engine], backup] = await Promise.all([
    sql`SELECT heartbeat_at, started_at, checks, (heartbeat_at > now() - interval '60 seconds') AS online FROM engine_status WHERE id = 1`,
    latestBackup(),
  ]);
  const checks = (engine?.checks ?? {}) as Record<string, Check>;
  const LABELS: Record<string, string> = {
    claude: "Claude Code", sign_in: "Claude sign-in", storage: "File storage", browser: "PDF browser", scraper: "Google Maps search",
  };
  const backupAgeH = backup ? (Date.now() - backup.at.getTime()) / 3_600_000 : null;
  const rows: { label: string; ok: boolean | null; detail: string }[] = [
    { label: "Database", ok: true, detail: "Connected" },
    {
      label: "Agent engine", ok: Boolean(engine?.online),
      detail: engine?.online ? `Running since ${timeAgo(engine.started_at)}` : engine ? `Not running (last seen ${timeAgo(engine.heartbeat_at)})` : "Never started",
    },
    ...Object.entries(checks).map(([k, c]) => ({ label: LABELS[k] ?? k, ok: c.ok, detail: c.detail })),
    {
      label: "Backups",
      ok: backup ? backupAgeH! < 30 : process.env.BACKUPS_DIR ? false : null,
      detail: backup ? `Last backup ${timeAgo(backup.at)} (${backup.name})` : process.env.BACKUPS_DIR ? "No backup found yet" : "Backups folder not connected (only in Docker)",
    },
  ];
  return (
    <section id="system" className="card mb-6 p-5">
      <h2 className="font-semibold">System status</h2>
      <p className="mt-1 text-sm text-muted">Checked when the agent engine starts. If something shows a problem, the text says what to fix.</p>
      <ul className="mt-3 divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.label} className="flex items-start justify-between gap-4 py-2">
            <span className="font-medium">{r.label}</span>
            <span className={`text-right ${r.ok === false ? "text-red-700" : r.ok ? "text-emerald-700" : "text-muted"}`}>
              {r.ok === false ? "⚠ " : r.ok ? "✓ " : ""}{r.detail}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
