import { AGENT_STATUS_LABELS } from "@/lib/labels";

const DOT: Record<string, string> = {
  offline: "bg-slate-300",
  not_hired: "bg-slate-200",
  idle: "bg-sky-400",
  working: "bg-emerald-500 animate-pulse",
  waiting_capacity: "bg-amber-400",
  in_meeting: "bg-violet-500",
  error: "bg-red-500",
};

export function AgentStatus({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <span className={`h-2 w-2 rounded-full ${DOT[status] ?? "bg-slate-300"}`} />
      {AGENT_STATUS_LABELS[status] ?? status}
    </span>
  );
}
