/**
 * middleware.ts — the sign-in lock (3 Dec 2026, operator). Every dashboard page and API call needs a valid sign-in
 * cookie; the public addresses (lib/auth/public-paths.ts: sign-in, sample-site calls, forms, provider callbacks) stay
 * open. A page without a sign-in goes to /login?next=…; an API call gets 401 { success: false, error }.
 *
 * The lock is on only when env AUTH_REQUIRED = "on" (Vercel): until every team member has an account, sign-in,
 * Profile and Sign out work but nobody is locked out (operator, 3 Dec 2026: first account = Ramona's).
 *
 * Inputs:  the request path + the lg_session cookie; env AUTH_REQUIRED, AUTH_SECRET or SUPABASE_SERVICE_KEY
 * Outputs: lets the request through, redirects to /login, or answers 401
 * Used by: Next.js (runs before every matched request)
 */
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, lockOn } from "@/lib/auth/public-paths";
import { readSession, sessionSecret, SESSION_COOKIE } from "@/lib/auth/session";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();
  if (!lockOn(process.env.AUTH_REQUIRED)) return NextResponse.next();

  const secret = await sessionSecret({ AUTH_SECRET: process.env.AUTH_SECRET, SUPABASE_SERVICE_KEY: process.env.SUPABASE_SERVICE_KEY });
  const user = await readSession(req.cookies.get(SESSION_COOKIE)?.value, secret);
  if (user) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ success: false, error: "Please sign in first." }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except Next.js' own build files and images (checked again in isPublicPath).
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
