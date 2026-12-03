// Shows agent messages with light formatting: **bold**, "- " bullet lists and paragraphs.
// Everything is rendered as React text, so no HTML from agents is ever injected.
import { Fragment } from "react";

function inline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>,
  );
}

export function RichText({ text, className = "" }: { text: string; className?: string }) {
  const blocks: { type: "p" | "ul"; lines: string[] }[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+/.test(line);
    if (!line.trim()) { blocks.push({ type: "p", lines: [] }); continue; }
    const last = blocks[blocks.length - 1];
    if (bullet) {
      const item = line.replace(/^\s*[-*•]\s+/, "");
      if (last?.type === "ul") last.lines.push(item); else blocks.push({ type: "ul", lines: [item] });
    } else if (last?.type === "p" && last.lines.length) last.lines.push(line.replace(/^#+\s*/, ""));
    else blocks.push({ type: "p", lines: [line.replace(/^#+\s*/, "")] });
  }
  return (
    <div className={`space-y-2 ${className}`}>
      {blocks.filter((b) => b.lines.length).map((b, i) =>
        b.type === "ul" ? (
          <ul key={i} className="list-disc space-y-1 pl-5">{b.lines.map((l, j) => <li key={j}>{inline(l)}</li>)}</ul>
        ) : (
          <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 ? <br /> : null}{inline(l)}</Fragment>)}</p>
        ),
      )}
    </div>
  );
}
