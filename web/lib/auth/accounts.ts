/**
 * auth/accounts.ts — team accounts on Supabase Auth (3 Dec 2026): check a sign-in, change one's own name / email /
 * password, add an account. Passwords live only in Supabase (hashed); nothing here stores or logs one.
 *
 * Inputs:  email + password; profile changes (the current password is always checked first); env SUPABASE_URL /
 *          SUPABASE_SERVICE_KEY
 * Outputs: the signed-in user ({uid, email, name}) or a plain-words refusal
 * Used by: app/api/auth/{login,me}/route.ts, scripts/add-user.ts
 */
import "@/lib/server-guard";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { env } from "../config";
import { getLogger } from "../logger";

const log = getLogger("auth");

export interface Account {
  uid: string;
  email: string;
  name: string;
}

/** A fresh client per call: signing in must never leave a session on the shared database client. */
function client(): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) throw new Error("Sign-in isn't set up (no Supabase settings).");
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

const toAccount = (u: User): Account => ({
  uid: u.id,
  email: u.email ?? "",
  name: (typeof u.user_metadata?.name === "string" && u.user_metadata.name.trim()) || (u.email ?? "").split("@")[0],
});

/** The account for this email + password, or null when either is wrong (never says which). */
export async function signIn(email: string, password: string): Promise<Account | null> {
  const { data, error } = await client().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) {
    log.info({ email: email.trim().toLowerCase(), reason: error?.message?.slice(0, 80) }, "auth.sign_in_refused");
    return null;
  }
  log.info({ uid: data.user.id }, "auth.signed_in");
  return toAccount(data.user);
}

export const MIN_PASSWORD = 10;

/** Why a new password can't be used, or null. Pure. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Use letters and at least one number.";
  return null;
}

/**
 * Change one's own details. The current password is checked first, whatever changes. Returns the updated account, or
 * a refusal in plain words.
 */
export async function updateOwnAccount(
  me: { uid: string; email: string },
  change: { currentPassword: string; name?: string; email?: string; newPassword?: string },
): Promise<{ ok: true; account: Account } | { ok: false; error: string }> {
  const checked = await signIn(me.email, change.currentPassword);
  if (!checked || checked.uid !== me.uid) return { ok: false, error: "Your current password isn't right." };
  const attrs: { email?: string; password?: string; user_metadata?: Record<string, unknown>; email_confirm?: boolean } = {};
  if (change.name !== undefined) {
    const name = change.name.trim();
    if (!name) return { ok: false, error: "Your name can't be empty." };
    attrs.user_metadata = { name };
  }
  if (change.email !== undefined && change.email.trim().toLowerCase() !== me.email.toLowerCase()) {
    const email = change.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "That email doesn't look right." };
    attrs.email = email;
    attrs.email_confirm = true;
  }
  if (change.newPassword) {
    const why = passwordProblem(change.newPassword);
    if (why) return { ok: false, error: why };
    attrs.password = change.newPassword;
  }
  if (!Object.keys(attrs).length) return { ok: true, account: checked };
  const { data, error } = await client().auth.admin.updateUserById(me.uid, attrs);
  if (error || !data.user) {
    const msg = /already|registered|exists/i.test(error?.message ?? "") ? "Another account already uses that email." : "Couldn't save your changes. Try again.";
    log.warn({ uid: me.uid, err: error?.message?.slice(0, 120) }, "auth.update_failed");
    return { ok: false, error: msg };
  }
  log.info({ uid: me.uid, name: !!attrs.user_metadata, email: !!attrs.email, password: !!attrs.password }, "auth.account_updated");
  return { ok: true, account: toAccount(data.user) };
}

/**
 * Add a team account (confirmed, can sign in at once). Used by scripts/add-user.ts. `role` is recorded on the account
 * ("super_admin" for the operator, 4 Dec 2026); no screen checks roles yet: every account can do everything.
 */
export async function createAccount(a: { email: string; password: string; name: string; role?: string }): Promise<Account> {
  const { data, error } = await client().auth.admin.createUser({
    email: a.email.trim().toLowerCase(),
    password: a.password,
    email_confirm: true,
    user_metadata: { name: a.name.trim(), ...(a.role ? { role: a.role } : {}) },
  });
  if (error || !data.user) throw new Error(error?.message ?? "account not created");
  return toAccount(data.user);
}
