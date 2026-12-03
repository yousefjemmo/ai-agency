import { STATUS_LABELS, type ProjectStatus } from "@/lib/labels";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-3xl font-semibold text-ink md:text-[40px] md:leading-[1.05]">{title}</h1>
        {subtitle ? <p className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</p> : null}
      </div>
      {children}
    </header>
  );
}

// Status colours: pine family for work in progress, saffron only for the owner's turn.
const STATUS_STYLE: Record<ProjectStatus, string> = {
  pending: "bg-white text-muted ring-1 ring-line",
  assigned: "bg-brand-soft text-brand",
  in_progress: "bg-brand-soft text-brand",
  under_review: "bg-[#e4ecf1] text-[#2c5266]",
  completed: "bg-[#e4ecf1] text-[#2c5266]",
  awaiting_owner_approval: "bg-saffron text-brand-deep font-semibold",
  approved: "bg-brand text-white",
  rejected: "bg-[#f6e3de] text-danger",
};

export function StatusPill({ status }: { status: ProjectStatus }) {
  return (
    <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[10px] border border-dashed border-line px-6 py-8 text-center text-sm text-muted">{children}</div>;
}

export function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-xl font-semibold">{children}</h2>
      {aside ? <span className="text-sm text-muted">{aside}</span> : null}
    </div>
  );
}
