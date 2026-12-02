import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { logoutAction } from "../actions";
import { NavLink } from "@/components/NavLink";
import { engineStatus } from "@/lib/engine-status";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  const sql = db();
  const [[counts], engine] = await Promise.all([
    sql`SELECT (SELECT count(*) FROM approval_requests WHERE status = 'pending')::int AS approvals,
               (SELECT count(*) FROM agents WHERE status = 'working')::int AS working`,
    engineStatus(sql),
  ]);

  const nav = [
    { href: "/", label: "Dashboard" },
    { href: "/ceo", label: "CEO Chat" },
    { href: "/board", label: "Project Board" },
    { href: "/team", label: "Team & Logs" },
    { href: "/approvals", label: "Approvals", badge: counts.approvals },
    { href: "/office", label: "Virtual Office" },
    { href: "/settings", label: "Settings" },
  ];

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-line bg-white md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 px-5 py-4">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-sm font-semibold text-white">AI</div>
          <div className="leading-tight">
            <div className="font-semibold">AI Agency</div>
            <div className="text-xs text-muted">Owner console</div>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible">
          {nav.map((n) => (
            <NavLink key={n.href} href={n.href} badge={n.badge}>
              {n.label}
            </NavLink>
          ))}
          <form action={logoutAction} className="shrink-0 md:hidden">
            <button className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600">Log out</button>
          </form>
        </nav>
        <div className="hidden px-5 py-4 text-xs text-muted md:absolute md:bottom-0 md:block md:w-60">
          <div className="mb-3 flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${engine.online ? "bg-emerald-500" : "bg-red-400"}`} />
            {engine.online
              ? counts.working > 0 ? `Engine running · ${counts.working} working` : "Engine running · team idle"
              : "Agent engine not running"}
          </div>
          <form action={logoutAction}>
            <button className="text-muted underline-offset-2 hover:underline">Log out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
