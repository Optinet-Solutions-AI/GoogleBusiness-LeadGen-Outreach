/**
 * api/auth/login/route.ts — sign in with email + password (3 Dec 2026).
 *
 * Inputs:  POST { email, password }
 * Outputs: { user: {email, name} } + the signed sign-in cookie; 401 "Wrong email or password." (never says which)
 * Used by: app/login/LoginForm.tsx
 *
 * Thin: zod → lib/auth/accounts.ts signIn → lib/auth/current.ts sessionFor. Public (see lib/auth/public-paths.ts).
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { fail } from "@/lib/response";
import { signIn } from "@/lib/auth/accounts";
import { COOKIE_OPTIONS, sessionFor } from "@/lib/auth/current";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { NextResponse } from "next/server";

const Body = z.object({ email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) });

export const POST = withApi(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Type your email and password.", 400);
  const account = await signIn(parsed.data.email, parsed.data.password);
  if (!account) return fail("Wrong email or password.", 401);
  const res = NextResponse.json({ success: true, data: { user: { email: account.email, name: account.name } } });
  res.cookies.set(SESSION_COOKIE, await sessionFor(account), COOKIE_OPTIONS);
  return res;
});
