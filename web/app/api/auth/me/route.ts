/**
 * api/auth/me/route.ts — who is signed in, and changing one's own name / email / password (3 Dec 2026).
 *
 * Inputs:  GET · PATCH { currentPassword, name?, email?, newPassword? }
 * Outputs: GET { user: {email, name} } (401 when not signed in) · PATCH the updated user + a fresh sign-in cookie;
 *          409 + plain reason (wrong current password, email taken, password too short…)
 * Used by: components/ProfileForm.tsx
 *
 * Thin: lib/auth/current.ts currentUser → lib/auth/accounts.ts updateOwnAccount. Under /api/auth/ (public path), so it
 * checks the sign-in itself.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { fail, ok } from "@/lib/response";
import { updateOwnAccount } from "@/lib/auth/accounts";
import { COOKIE_OPTIONS, currentUser, sessionFor } from "@/lib/auth/current";
import { SESSION_COOKIE } from "@/lib/auth/session";

const Body = z.object({
  currentPassword: z.string().min(1, "Type your current password."),
  name: z.string().max(80).optional(),
  email: z.string().max(200).optional(),
  newPassword: z.string().max(200).optional(),
});

export const GET = withApi(async () => {
  const me = await currentUser();
  if (!me) return fail("Please sign in first.", 401);
  return ok({ user: { email: me.email, name: me.name } });
});

export const PATCH = withApi(async (req) => {
  const me = await currentUser();
  if (!me) return fail("Please sign in first.", 401);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.", 400);
  const r = await updateOwnAccount(me, parsed.data);
  if (!r.ok) return fail(r.error, 409);
  const res = NextResponse.json({ success: true, data: { user: { email: r.account.email, name: r.account.name } } });
  res.cookies.set(SESSION_COOKIE, await sessionFor(r.account), COOKIE_OPTIONS);
  return res;
});
