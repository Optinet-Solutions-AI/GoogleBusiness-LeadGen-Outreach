/**
 * inbox/thread.ts — one lead's thread: its emails plus the messages we sent through its website contact form, oldest
 * first. Pure.
 *
 * Inputs:  the lead's email_messages rows (oldest first) + its contact_form_runs rows
 * Outputs: ThreadItem[] — emails as they are (channel "email"); each sent / maybe-sent form run as one outbound item
 *          labelled as a contact-form message, with the page it went through
 * Used by: app/api/inbox/[id]/thread/route.ts (→ components/inbox/ReadingPane.tsx), app/(dashboard)/inbox/[id]/page.tsx
 *          (full thread page)
 *
 * 3 Dec 2026 (operator: "Inbox has this lead but upon opening it has no inbox and it's in the Sent category"): a lead
 * reached only through its contact form is listed in Inbox → Sent, so opening it must show that message, not "No email
 * messages yet". "unknown" = we may have sent it but couldn't confirm (lib/contact-form/rules.ts STATUS_TEXT), so it is
 * shown and says so. Blocked / no-form / failed / cancelled / unfinished runs sent nothing and are left out.
 */

export interface ThreadEmail {
  id: string;
  direction: "outbound" | "inbound";
  subject: string | null;
  body_text: string | null;
  to_addr: string | null;
  from_addr: string | null;
  status: string;
  created_at: string;
}

export interface ThreadFormRun {
  id: string;
  status: string;
  subject: string | null;
  message: string | null;
  contact_url: string | null;
  sender_email: string | null;
  sent_at: string | null;
  updated_at: string | null;
  created_at: string;
}

export interface ThreadItem extends ThreadEmail {
  channel: "email" | "contact_form";
  label: string | null;
  contact_url: string | null;
}

export const FORM_SENT_LABEL = "Sent through their contact form";
export const FORM_MAYBE_LABEL = "May have gone through their contact form (not confirmed)";

const FORM_LABELS: Record<string, string> = { sent: FORM_SENT_LABEL, unknown: FORM_MAYBE_LABEL };

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

function formItem(r: ThreadFormRun, label: string): ThreadItem {
  return {
    id: `form-${r.id}`,
    direction: "outbound",
    subject: r.subject,
    body_text: r.message,
    to_addr: null,
    from_addr: r.sender_email,
    status: r.status,
    created_at: r.sent_at ?? r.updated_at ?? r.created_at,
    channel: "contact_form",
    label,
    contact_url: r.contact_url && /^https?:\/\//i.test(r.contact_url) ? r.contact_url : null,
  };
}

export function buildThread(emails: ThreadEmail[], formRuns: ThreadFormRun[]): ThreadItem[] {
  const items: ThreadItem[] = emails.map((e) => ({ ...e, channel: "email", label: null, contact_url: null }));
  for (const r of formRuns) {
    const label = FORM_LABELS[r.status];
    if (label) items.push(formItem(r, label));
  }
  // Stable sort: emails keep their order on equal times.
  return items.sort((a, b) => time(a.created_at) - time(b.created_at));
}
