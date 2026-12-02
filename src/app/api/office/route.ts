import { isLoggedIn } from "@/lib/auth";
import { db } from "@/lib/db";
import { officeState } from "@/lib/office-state";

export const dynamic = "force-dynamic";

/** Live data for the virtual office (polled every 2 seconds by the office page). */
export async function GET() {
  if (!(await isLoggedIn())) return new Response("Not logged in", { status: 401 });
  return Response.json(await officeState(db()), { headers: { "Cache-Control": "no-store" } });
}
