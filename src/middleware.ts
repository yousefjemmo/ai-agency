import { NextResponse, type NextRequest } from "next/server";

// Cheap first check: no session cookie → go to login. The real session check
// (against the database) happens in requireOwner() on every page and action.
export function middleware(req: NextRequest) {
  if (!req.cookies.get("agency_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|api/health).*)"],
};
