import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { logoutAction } from "../actions";
import { NavLink } from "@/components/NavLink";
import { engineStatus } from "@/lib/engine-status";
import { getBranding } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  const sql = db();
  const [[counts], engine, branding] = await Promise.all([
    sql`SELECT (SELECT count(*) FROM approval_requests WHERE status = 'pending')::int AS approvals,
               (SELECT count(*) FROM agents WHERE status = 'working')::int AS working,
               (SELECT count(*) FROM leads WHERE status = 'new')::int AS leads`,
    engineStatus(sql),
    getBranding(sql),
  ]);
  const name = branding.agencyName === "Ihre Agentur" ? "Your agency" : branding.agencyName;

  const nav = [
    { href: "/", label: "Overview" },
    { href: "/ceo", label: "Talk to the CEO" },
    { href: "/leads", label: "Leads", badge: counts.leads },
    { href: "/approvals", label: "Your decisions", badge: counts.approvals },
    { href: "/board", label: "Projects" },
    { href: "/office", label: "Office" },
    { href: "/team", label: "Team & logs" },
    { href: "/settings", label: "Settings" },
  ];

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="bg-brand-deep text-white md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col">
        <div className="flex items-center gap-3 px-5 pb-4 pt-5 md:block md:px-6 md:pb-8 md:pt-8">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-saffron font-display text-base font-bold text-brand-deep md:mb-4 md:h-12 md:w-12 md:text-lg">
            {branding.logoText || "A"}
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-xl font-semibold leading-tight md:text-2xl">{name}</div>
            <div className="text-sm text-white/60">Owner&apos;s office</div>
          </div>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible md:px-4">
          {nav.map((n) => (
            <NavLink key={n.href} href={n.href} badge={n.badge}>
              {n.label}
            </NavLink>
          ))}
          <form action={logoutAction} className="shrink-0 md:hidden">
            <button className="rounded-md px-3 py-2 text-sm text-white/70">Log out</button>
          </form>
        </nav>
        <div className="hidden border-t border-white/10 px-6 py-5 text-sm md:block">
          <div className="flex items-center gap-2 text-white/80">
            <span className={`h-2 w-2 rounded-full ${engine.online ? "bg-emerald-300" : "bg-red-400"}`} />
            {engine.online
              ? counts.working > 0 ? `${counts.working} at work right now` : "Team ready, nobody busy"
              : "Agents are switched off"}
          </div>
          <form action={logoutAction} className="mt-3">
            <button className="text-white/50 underline-offset-2 hover:text-white hover:underline">Log out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-10">{children}</main>
    </div>
  );
}
