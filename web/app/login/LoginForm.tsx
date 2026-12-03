"use client";

/**
 * login/LoginForm.tsx — email + password → POST /api/auth/login, then on to the page asked for. Dumb.
 *
 * Inputs:  next (a path inside the app)
 * Outputs: the form; a plain error line when refused
 * Used by: app/login/page.tsx
 */
import { useState } from "react";
import { fetchJson } from "@/lib/fetch-json";

const INPUT =
  "h-10 w-full rounded-lg border border-rule bg-white px-3 text-[14px] text-ink focus:border-action focus:outline-none focus:ring-2 focus:ring-action/20";

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetchJson<{ user: { email: string } }>("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.success) {
      setBusy(false);
      setError(res.error);
      return;
    }
    // A full load, so every page reads the new sign-in.
    window.location.assign(next);
  }

  return (
    <form onSubmit={submit} className="space-y-3.5">
      <label className="block">
        <span className="mb-1 block text-[12px] font-semibold text-ink-muted">Email</span>
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} autoFocus />
      </label>
      <label className="block">
        <span className="mb-1 block text-[12px] font-semibold text-ink-muted">Password</span>
        <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />
      </label>
      {error && (
        <p role="alert" className="rounded-md bg-urgent-soft px-3 py-2 text-[12.5px] text-urgent">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="btn btn-dark h-10 w-full justify-center disabled:opacity-60">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
