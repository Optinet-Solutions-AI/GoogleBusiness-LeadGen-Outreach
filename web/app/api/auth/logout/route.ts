/**
 * api/auth/logout/route.ts — sign out: removes the sign-in cookie (3 Dec 2026).
 *
 * Inputs:  POST
 * Outputs: { signedOut: true }, cookie cleared
 * Used by: components/ProfileMenu.tsx
 */
import { NextResponse } from "next/server";
import { withApi } from "@/lib/api-wrap";
import { COOKIE_OPTIONS } from "@/lib/auth/current";
import { SESSION_COOKIE } from "@/lib/auth/session";

export const POST = withApi(async () => {
  const res = NextResponse.json({ success: true, data: { signedOut: true } });
  res.cookies.set(SESSION_COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 });
  return res;
});
