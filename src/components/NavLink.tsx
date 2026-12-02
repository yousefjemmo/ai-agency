"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, badge, children }: { href: string; badge?: number; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      className={`flex shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
        active ? "bg-brand-soft text-brand" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      {children}
      {badge ? (
        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">{badge}</span>
      ) : null}
    </Link>
  );
}
