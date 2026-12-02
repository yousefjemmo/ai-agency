"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { OfficeState } from "@/lib/office-state";
import { AGENT_COLORS } from "./layout";

const OfficeCanvas = dynamic(() => import("./OfficeCanvas"), {
  ssr: false,
  loading: () => <div className="office-host grid place-items-center text-sm text-muted">Loading the office…</div>,
});

const POSE_TEXT: Record<string, string> = {
  working: "Working", idle: "Idle (no task)", waiting: "Waiting for Claude usage capacity", error: "Error", offline: "Offline",
};

export default function OfficeView() {
  const [state, setState] = useState<OfficeState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch("/api/office", { cache: "no-store" });
        if (r.status === 401) { window.location.href = "/login"; return; }
        if (!r.ok) throw new Error(String(r.status));
        if (!stop) { setState(await r.json()); setFailed(false); }
      } catch {
        if (!stop) setFailed(true);
      }
    };
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 2000);
    return () => { stop = true; clearInterval(id); };
  }, []);

  const sel = state?.agents.find((a) => a.id === selected) ?? null;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
      <div className="card relative min-w-0 self-start overflow-hidden">
        <OfficeCanvas state={state} selected={selected} onSelect={setSelected} />
        {state && !state.engineOnline ? (
          <div className="pointer-events-none absolute inset-x-3 top-3 rounded-xl bg-white/90 px-4 py-2 text-sm text-amber-900 shadow">
            The agent engine is not running, so nobody is working. Everyone is shown as offline.
          </div>
        ) : null}
        {failed ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-800 shadow">
            Lost connection to the server. Retrying…
          </div>
        ) : null}
        <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-white/80 px-3 py-1.5 text-[11px] text-muted sm:block">
          Drag to pan · scroll or pinch to zoom · right-drag to rotate · click a person
        </div>
      </div>

      <aside className="space-y-4">
        <section className="card p-4 text-sm">
          {sel ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-semibold">
                  <span className="h-3 w-3 rounded-full" style={{ background: AGENT_COLORS[sel.id] }} />{sel.name}
                </h2>
                <button onClick={() => setSelected(null)} className="text-xs text-muted hover:underline">Close</button>
              </div>
              <p className="mt-1 text-xs text-muted">{sel.role}</p>
              <dl className="mt-3 space-y-2">
                <div><dt className="text-xs text-muted">Status</dt><dd>{POSE_TEXT[sel.pose]}</dd></div>
                {sel.taskKind ? <div><dt className="text-xs text-muted">Current task</dt><dd>{sel.taskKind === "inbox" ? "Reading messages" : sel.taskKind}{sel.projectTitle ? ` · ${sel.projectTitle}` : ""}</dd></div> : null}
                {sel.bubble ? <div><dt className="text-xs text-muted">Right now</dt><dd>{sel.bubble}</dd></div> : null}
              </dl>
              <Link href={`/team?agent=${sel.id}`} className="btn-secondary mt-3 w-full">Full log</Link>
            </>
          ) : (
            <>
              <h2 className="font-semibold">Your team</h2>
              <ul className="mt-2 space-y-1.5">
                {(state?.agents ?? []).map((a) => (
                  <li key={a.id}>
                    <button onClick={() => setSelected(a.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-slate-50">
                      <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: AGENT_COLORS[a.id] }} />{a.name}</span>
                      <span className="text-xs text-muted">{POSE_TEXT[a.pose]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card p-4 text-sm">
          <h2 className="mb-2 font-semibold">Live activity</h2>
          {state?.feed.length ? (
            <ul className="space-y-1.5">
              {state.feed.slice(0, 10).map((f) => (
                <li key={f.id} className="leading-snug">
                  <span className="font-medium">{state.agents.find((a) => a.id === f.actor)?.name ?? (f.actor === "system" ? "System" : f.actor)}</span>{" "}
                  <span className="text-slate-600">{f.text}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">No activity yet.</p>}
        </section>

        <p className="px-1 text-xs leading-relaxed text-muted">
          Everything here comes from real records: a character sits and types only while its agent is running, its bubble
          shows the agent&apos;s actual last tool call, and it walks to a colleague only after it really handed over work or
          sent a message. Character model: &ldquo;RobotExpressive&rdquo; by Tomás Laulhé (CC0).
        </p>
      </aside>
    </div>
  );
}
