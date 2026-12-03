import { AGENT_STATUS_LABELS } from "@/lib/labels";

const STYLE: Record<string, string> = {
  offline: "text-muted",
  not_hired: "text-muted/60",
  idle: "text-muted",
  working: "text-brand font-semibold",
  waiting_capacity: "text-saffron-ink",
  in_meeting: "text-brand",
  error: "text-danger font-semibold",
};
const DOT: Record<string, string> = {
  offline: "bg-line",
  not_hired: "bg-line",
  idle: "bg-[#9fb3a9]",
  working: "bg-brand animate-pulse",
  waiting_capacity: "bg-saffron",
  in_meeting: "bg-brand",
  error: "bg-danger",
};

export function AgentStatus({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sm ${STYLE[status] ?? "text-muted"}`}>
      <span className={`h-2 w-2 rounded-full ${DOT[status] ?? "bg-line"}`} />
      {AGENT_STATUS_LABELS[status] ?? status}
    </span>
  );
}
