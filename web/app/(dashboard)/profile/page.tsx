/**
 * (dashboard)/profile/page.tsx — your own account: name, email, password (3 Dec 2026).
 *
 * Inputs:  the signed-in user (lib/auth/current.ts)
 * Outputs: the Profile page with ProfileForm
 * Used by: the profile menu's "Profile"
 */
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/current";
import { ProfileForm } from "@/components/ProfileForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Profile · LeadGen Ops" };

export default async function ProfilePage() {
  const me = await currentUser();
  if (!me) redirect("/login?next=/profile");
  return (
    <div className="mx-auto max-w-[560px] px-6 py-10 lg:px-10">
      <p className="eyebrow mb-1">Account</p>
      <h1 className="font-display text-[28px] font-semibold text-ink">Profile</h1>
      <p className="mb-6 mt-1 text-[13px] text-ink-muted">Change your name, the email you sign in with, or your password.</p>
      <ProfileForm name={me.name} email={me.email} />
    </div>
  );
}
