"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, badge, children }: { href: string; badge?: number; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex shrink-0 items-center justify-between gap-3 rounded-md px-3 py-2 text-[15px] transition-colors ${
        active ? "bg-white text-brand-deep font-semibold" : "text-white/75 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
      {badge ? (
        <span className="min-w-6 rounded-full bg-saffron px-1.5 py-0.5 text-center text-xs font-bold text-brand-deep">{badge}</span>
      ) : null}
    </Link>
  );
}
