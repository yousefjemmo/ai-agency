import { isLoggedIn } from "@/lib/auth";
import { MIME_BY_EXT, readStored } from "@/lib/files";

export const dynamic = "force-dynamic";

/** Serves private files (photos, PDFs, previews) to the logged-in owner only. */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (!(await isLoggedIn())) return new Response("Not logged in", { status: 401 });
  const { path } = await params;
  const rel = path.map(decodeURIComponent).join("/");
  if (!/^projects\/[0-9a-f-]{36}\/[\w./-]+$/i.test(rel) || rel.includes("..")) {
    return new Response("Not found", { status: 404 });
  }
  const ext = rel.split(".").pop()!.toLowerCase();
  const type = MIME_BY_EXT[ext];
  if (!type) return new Response("Not found", { status: 404 });
  try {
    const data = await readStored(rel);
    const download = new URL(req.url).searchParams.has("download");
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        ...(download ? { "Content-Disposition": `attachment; filename="${rel.split("/").pop()}"` } : {}),
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
