"use client";

/**
 * ProfileForm.tsx — change your name / sign-in email / password (3 Dec 2026). Every change asks for the current
 * password. Dumb: PATCH /api/auth/me does the checking.
 *
 * Inputs:  the current name and email
 * Outputs: the form; "Saved" or a plain refusal
 * Used by: app/(dashboard)/profile/page.tsx
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { fetchJson } from "@/lib/fetch-json";
import { toast } from "@/components/ui/toast-store";

const INPUT =
  "h-10 w-full rounded-lg border border-rule bg-white px-3 text-[14px] text-ink focus:border-action focus:outline-none focus:ring-2 focus:ring-action/20";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-semibold text-ink-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] text-ink-subtle">{hint}</span>}
    </label>
  );
}

export function ProfileForm({ name: name0, email: email0 }: { name: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState(name0);
  const [email, setEmail] = useState(email0);
  const [newPassword, setNewPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed = name.trim() !== name0 || email.trim().toLowerCase() !== email0.toLowerCase() || newPassword.length > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword && newPassword !== repeat) {
      setError("The two new passwords don't match.");
      return;
    }
    setBusy(true);
    const res = await fetchJson<{ user: { name: string; email: string } }>("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentPassword,
        ...(name.trim() !== name0 ? { name } : {}),
        ...(email.trim().toLowerCase() !== email0.toLowerCase() ? { email } : {}),
        ...(newPassword ? { newPassword } : {}),
      }),
    });
    setBusy(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    setNewPassword("");
    setRepeat("");
    setCurrentPassword("");
    toast.success("Saved");
    router.refresh();
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-5">
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={INPUT} />
      </Field>
      <Field label="Email" hint="You sign in with this.">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} autoComplete="username" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="New password" hint="Leave empty to keep it. 10+ characters, letters and a number.">
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={INPUT} autoComplete="new-password" />
        </Field>
        <Field label="New password again">
          <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={INPUT} autoComplete="new-password" />
        </Field>
      </div>
      <div className="border-t border-rule pt-4">
        <Field label="Current password" hint="Needed to save any change.">
          <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={INPUT} autoComplete="current-password" />
        </Field>
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-urgent-soft px-3 py-2 text-[12.5px] text-urgent">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !changed || !currentPassword} className="btn btn-dark h-10 justify-center disabled:opacity-50">
        {busy ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}
