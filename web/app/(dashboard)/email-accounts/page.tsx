/**
 * (dashboard)/email-accounts/page.tsx — Connected sending mailboxes.
 *
 * Lists rows from `email_accounts`. CTA opens ConnectMailboxModal which
 * POSTs /api/email-accounts/bluehost.
 */

import { Mail, ShieldAlert, ShieldCheck, Pause } from "lucide-react";
import { safeDb } from "@/lib/safe-db";
import { relativeTime } from "@/lib/format";
import { checkDomainsAuth, type DomainAuth } from "@/lib/services/email-auth";
import { EmailAccountsActions } from "@/components/EmailAccountsActions";
import { MailboxTestButton } from "@/components/MailboxTestButton";
import { MailboxRemoveButton } from "@/components/MailboxRemoveButton";
import { MailboxCapEditor } from "@/components/MailboxCapEditor";
import { MailboxPauseButton } from "@/components/MailboxPauseButton";
import { isOngageConfigured } from "@/lib/services/ongage";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";

export const dynamic = "force-dynamic";

interface EmailAccount {
  id: string;
  email: string;
  from_name: string | null;
  status: "active" | "paused" | "error";
  daily_cap: number | null;
  hourly_cap: number | null;
  warmup_enabled: boolean;
  warmup_target_cap: number;
  created_at: string;
  /** Auto-pause (migration 077): why, when, and by whom; absent before 077. */
  paused_reason?: string | null;
  paused_at?: string | null;
  paused_by?: "auto" | "operator" | null;
}

export default async function EmailAccountsPage() {
  const list = await safeDb<EmailAccount[]>(
    async (db) => {
      const base = "id,email,from_name,status,daily_cap,hourly_cap,warmup_enabled,warmup_target_cap,created_at";
      const withPause = await db
        .from("email_accounts")
        .select(`${base},paused_reason,paused_at,paused_by`)
        .order("created_at", { ascending: false });
      if (!withPause.error) return (withPause.data ?? []) as EmailAccount[];
      // Before migration 077: the list without the pause details.
      const { data } = await db.from("email_accounts").select(base).order("created_at", { ascending: false });
      return (data ?? []) as EmailAccount[];
    },
    [],
  );

  // Authentication posture (SPF/DKIM/DMARC) per sending domain — deduped, so
  // the 9 mailboxes across 3 domains cost only 3 DNS sweeps.
  const authMap = await checkDomainsAuth(list.map((a) => a.email.split("@")[1] ?? ""));
  const ongageReady = isOngageConfigured();

  return (
    <div>
      <PageHeader
        eyebrow="Sender mailboxes"
        title="Email accounts"
        subtitle={
          <>
            <span className="mono-num text-ink font-semibold">{list.length}</span>{" "}
            {list.length === 1 ? "mailbox" : "mailboxes"} connected for outbound
          </>
        }
        actions={<EmailAccountsActions />}
      />

      {list.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="No mailboxes connected yet"
          description="Connect a sending mailbox (our GoDaddy cPanel mailboxes, e.g. grace@rp.rateupdigital.com). Ongage sends every email from it; replies arrive in it and show in the Inbox. We test the login before saving."
        />
      ) : (
        <ul className="bg-surface border border-rule rounded-lg divide-y divide-rule overflow-hidden">
          {list.map((acc) => (
            <li key={acc.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 p-4 hover:bg-surface-alt transition-colors">
              <StatusIcon status={acc.status} />
              <div className="flex-1 min-w-0 basis-[calc(100%-3.25rem)] sm:basis-0">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-semibold text-ink truncate">{acc.email}</span>
                  <span className="mono-num text-[11px] text-ink-subtle flex-none">
                    added {relativeTime(acc.created_at)}
                  </span>
                </div>
                <p className="text-[13px] text-ink-muted truncate mt-0.5">
                  {ongageReady ? "Sends via Ongage" : "Sending paused: Ongage isn't set up on this server"}
                  {acc.from_name && acc.from_name !== acc.email ? ` · "${acc.from_name}"` : ""}
                </p>
                {acc.status === "paused" && (
                  <p className="mt-1 text-[12px] text-warning">
                    <span className="font-semibold">{acc.paused_by === "auto" ? "Paused by the app" : "Paused"}</span>
                    {acc.paused_reason ? `: ${acc.paused_reason}` : ""}
                    {acc.paused_at ? ` · ${relativeTime(acc.paused_at)}` : ""}. Its emails wait until you press Resume.
                  </p>
                )}
                <AuthBadges auth={authMap.get(acc.email.split("@")[1] ?? "")} />
                <MailboxCapEditor
                  id={acc.id}
                  email={acc.email}
                  dailyCap={acc.daily_cap}
                  warmupEnabled={acc.warmup_enabled}
                  warmupTarget={acc.warmup_target_cap}
                />
              </div>
              {acc.status === "active" && <MailboxTestButton sender={acc.email} />}
              <StatusPill status={acc.status} />
              {acc.status !== "error" && <MailboxPauseButton id={acc.id} paused={acc.status === "paused"} />}
              <MailboxRemoveButton id={acc.id} email={acc.email} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * AuthBadges — SPF / DKIM / DMARC chips reflecting the sending domain's DNS
 * auth posture. Green = present, amber = present-but-weak (DMARC p=none),
 * red = missing. Auth ≠ guaranteed inbox, but missing auth ≈ guaranteed spam.
 */
function AuthBadges({ auth }: { auth?: DomainAuth }) {
  if (!auth) return null;
  const chip = (ok: boolean, label: string, title: string, warn = false) => {
    const cls = !ok
      ? "bg-urgent-soft text-urgent border-urgent/30"
      : warn
        ? "bg-warning-soft text-warning border-warning/30"
        : "bg-positive-soft text-positive border-positive/30";
    return (
      <span
        title={title}
        className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-[0.1em] font-mono ${cls}`}
      >
        {label} {ok ? (warn ? "!" : "✓") : "✕"}
      </span>
    );
  };
  const dmarcWarn = auth.dmarc && auth.dmarcPolicy === "none";
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1.5">
      {chip(auth.spf, "SPF", auth.spf ? "SPF record published" : "No SPF record — mail may be rejected/spam-foldered")}
      {chip(auth.dkim, "DKIM", auth.dkim ? "DKIM key published" : "No DKIM key found — signing not verifiable")}
      {chip(
        auth.dmarc,
        "DMARC",
        !auth.dmarc
          ? "No DMARC record"
          : dmarcWarn
            ? "DMARC present but p=none (monitor only) — consider p=quarantine"
            : `DMARC enforcing (p=${auth.dmarcPolicy})`,
        dmarcWarn,
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: EmailAccount["status"] }) {
  const cls = "h-9 w-9 rounded flex items-center justify-center flex-none";
  if (status === "active")
    return (
      <div className={`${cls} bg-positive-soft`}>
        <ShieldCheck className="h-4 w-4 text-positive" strokeWidth={1.75} />
      </div>
    );
  if (status === "paused")
    return (
      <div className={`${cls} bg-warning-soft`}>
        <Pause className="h-4 w-4 text-warning" strokeWidth={1.75} />
      </div>
    );
  return (
    <div className={`${cls} bg-urgent-soft`}>
      <ShieldAlert className="h-4 w-4 text-urgent" strokeWidth={1.75} />
    </div>
  );
}

function StatusPill({ status }: { status: EmailAccount["status"] }) {
  const styles: Record<EmailAccount["status"], string> = {
    active: "bg-positive-soft text-positive border-positive/30",
    paused: "bg-warning-soft text-warning border-warning/30",
    error:  "bg-urgent-soft text-urgent border-urgent/30",
  };
  return (
    <span
      className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-[0.14em] font-mono ${styles[status]}`}
    >
      {status}
    </span>
  );
}
