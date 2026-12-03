/**
 * login/page.tsx — the sign-in page (3 Dec 2026). Shown to anyone opening the dashboard without a sign-in; after
 * signing in it returns to the page they asked for (?next=…, kept inside the app by safeNext).
 *
 * Inputs:  ?next= (where to go after)
 * Outputs: the sign-in card
 * Used by: middleware.ts (redirects here)
 */
import { safeNext } from "@/lib/auth/public-paths";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · LeadGen Ops" };

export default function LoginPage({ searchParams }: { searchParams: { next?: string } }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-[380px]">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-ink font-display text-[15px] font-bold text-canvas">L</span>
          <span className="font-display text-[17px] font-semibold text-ink">LeadGen Ops</span>
        </div>
        <div className="rounded-xl border border-rule bg-surface p-6 shadow-sm">
          <h1 className="font-display text-[22px] font-semibold text-ink">Sign in</h1>
          <p className="mb-5 mt-1 text-[13px] text-ink-muted">Use the email and password Chris gave you.</p>
          <LoginForm next={safeNext(searchParams.next ?? null)} />
        </div>
        <p className="mt-4 text-center text-[11.5px] text-ink-subtle">Forgot your password? Ask Chris to reset it.</p>
      </div>
    </div>
  );
}
