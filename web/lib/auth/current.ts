/**
 * auth/current.ts — who is signed in, read on the server from the sign-in cookie; and the cookie's settings.
 *
 * Inputs:  the request cookies (next/headers), env AUTH_SECRET / SUPABASE_SERVICE_KEY
 * Outputs: the signed-in user or null; the cookie options; a fresh signed cookie value
 * Used by: app/(dashboard)/layout.tsx (profile menu), app/api/auth/* routes
 */
import "@/lib/server-guard";
import { cookies } from "next/headers";
import { env } from "../config";
import { readSession, sessionSecret, signSession, SESSION_COOKIE, SESSION_DAYS, type SessionUser } from "./session";

export async function secret(): Promise<string | null> {
  return sessionSecret({ AUTH_SECRET: process.env.AUTH_SECRET, SUPABASE_SERVICE_KEY: env.SUPABASE_SERVICE_KEY });
}

export async function currentUser(): Promise<SessionUser | null> {
  return readSession(cookies().get(SESSION_COOKIE)?.value, await secret());
}

export const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_DAYS * 24 * 3600,
};

/** A signed cookie value for this account; throws when sign-in can't be set up (no secret). */
export async function sessionFor(a: { uid: string; email: string; name: string }): Promise<string> {
  const s = await secret();
  if (!s) throw new Error("Sign-in isn't set up (no secret).");
  return signSession(a, s);
}
