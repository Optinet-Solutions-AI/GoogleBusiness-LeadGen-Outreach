/**
 * auth/session.ts — the signed sign-in cookie (3 Dec 2026, operator: real accounts, starting with a temporary one for
 * Ramona). The cookie holds who is signed in and until when, signed with HMAC-SHA256 so it can't be forged or edited.
 * Web Crypto only, so the same code runs in the middleware (edge) and on the server. Pure apart from the crypto.
 *
 * Inputs:  the user ({uid, email, name}), the secret, the clock
 * Outputs: a cookie value; or the user read back from one (null when missing, edited, or expired)
 * Used by: middleware.ts, lib/auth/current.ts, app/api/auth/* routes
 */

export const SESSION_COOKIE = "lg_session";
/** How long a sign-in lasts before asking again. */
export const SESSION_DAYS = 14;

export interface SessionUser {
  uid: string;
  email: string;
  name: string;
  /** Expiry, ms since epoch. */
  exp: number;
}

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data))));
}

/** Compare without stopping at the first difference (no timing hint). */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function signSession(user: Omit<SessionUser, "exp">, secret: string, now = Date.now()): Promise<string> {
  const body: SessionUser = { ...user, exp: now + SESSION_DAYS * 24 * 3600 * 1000 };
  const payload = b64url(enc.encode(JSON.stringify(body)));
  return `${payload}.${await hmac(secret, payload)}`;
}

export async function readSession(token: string | null | undefined, secret: string | null, now = Date.now()): Promise<SessionUser | null> {
  if (!token || !secret) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  if (!sameText(sig, await hmac(secret, payload))) return null;
  try {
    const u = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as SessionUser;
    if (typeof u.uid !== "string" || typeof u.email !== "string" || typeof u.exp !== "number") return null;
    return u.exp > now ? { uid: u.uid, email: u.email, name: typeof u.name === "string" ? u.name : "", exp: u.exp } : null;
  } catch {
    return null;
  }
}

/**
 * The signing secret: AUTH_SECRET when set, else derived from the Supabase service key (so it works without new setup;
 * changing either signs everyone out). Null when neither exists: then nobody can be signed in.
 */
export async function sessionSecret(e: { AUTH_SECRET?: string; SUPABASE_SERVICE_KEY?: string }): Promise<string | null> {
  if (e.AUTH_SECRET?.trim()) return e.AUTH_SECRET.trim();
  if (!e.SUPABASE_SERVICE_KEY?.trim()) return null;
  const d = await crypto.subtle.digest("SHA-256", enc.encode(`leadgen-auth:${e.SUPABASE_SERVICE_KEY.trim()}`));
  return b64url(new Uint8Array(d));
}
