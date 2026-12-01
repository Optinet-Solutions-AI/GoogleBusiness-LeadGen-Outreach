/**
 * leads/LeadTags.tsx — under a lead's name: how to reach them, the gap (when the website badge doesn't already say it)
 * and one line on why this lead (1 Dec 2026).
 *
 * Inputs:  the lead's fields (lib/leads/lead-tags.ts TagLead) and its contact history (NextLead), when the list has it
 * Outputs: what happens next (Not contacted / Emailed 28 Nov / Follow-up due / Replied: answer them …), a reach chip,
 *          a gap chip for "No online booking" / "Low rating" / other sources, and a short muted line
 * Used by: components/LeadsTable.tsx, components/BatchLeadsTables.tsx
 *
 * Dumb: lib/leads/lead-tags.ts decides every word. The "No website" / "Old website" gap is already the website badge
 * (LeadBadges), so it isn't shown twice.
 */
import { cx } from "@/lib/cx";
import { leadTags, nextStep, type GapKey, type NextKey, type NextLead, type ReachKey, type TagLead } from "@/lib/leads/lead-tags";

const REACH_TONE: Record<ReachKey, string> = {
  email: "border-positive/30 bg-positive-soft text-positive",
  email_unchecked: "border-rule bg-surface-alt text-ink-muted",
  form: "border-action/30 bg-action/10 text-action",
  phone: "border-rule bg-surface-alt text-ink-muted",
  social: "border-rule bg-surface-alt text-ink-muted",
  none: "border-urgent/30 bg-urgent-soft text-urgent",
};

const REACH_HINT: Record<ReachKey, string> = {
  email: "Has an email that passed the checks: Send email works.",
  email_unchecked: "Has an email that hasn't been checked yet: it is checked before the first send.",
  form: "No usable email, but they have their own website: the contact form can reach them.",
  phone: "Only a phone number: an AI call or a call by hand.",
  social: "Only a Facebook / Instagram page: use the copy-and-send helper on the lead page.",
  none: "No email, website, phone or social page found.",
};

const NEXT_TONE: Record<NextKey, string> = {
  not_contacted: "border-rule bg-surface text-ink-subtle",
  contacted: "border-rule bg-surface-alt text-ink",
  follow_up: "border-rule bg-surface-alt text-ink",
  due: "border-warning/40 bg-warning-soft text-warning",
  replied: "border-positive/40 bg-positive-soft text-positive",
  meeting: "border-positive/40 bg-positive-soft text-positive",
  won: "border-positive bg-positive text-white",
  closed: "border-rule bg-surface-alt text-ink-subtle line-through decoration-ink-subtle/40",
};

/** The website badge already says these. */
const SHOWN_BY_BADGE: readonly GapKey[] = ["no_website", "old_website"];

export function LeadTags({ lead, next }: { lead: TagLead; next?: NextLead | null }) {
  const t = leadTags(lead);
  const step = next ? nextStep(next) : null;
  const gap = t.gap && !SHOWN_BY_BADGE.includes(t.gap.key) ? t.gap : null;
  return (
    <div className="mt-1 space-y-0.5">
      <div className="flex flex-wrap items-center gap-1">
        {step && (
          <span title="What happens next with this lead" className={cx("inline-flex items-center rounded border px-1.5 py-px text-[10.5px] font-semibold", NEXT_TONE[step.key])}>
            {step.label}
          </span>
        )}
        <span title={REACH_HINT[t.reach.key]} className={cx("inline-flex items-center rounded border px-1.5 py-px text-[10.5px] font-semibold", REACH_TONE[t.reach.key])}>
          {t.reach.label}
        </span>
        {gap && (
          <span className="inline-flex items-center rounded border border-warning/30 bg-warning-soft px-1.5 py-px text-[10.5px] font-semibold text-warning">{gap.label}</span>
        )}
      </div>
      {t.why && (
        <p className="max-w-[300px] truncate text-[11px] text-ink-muted" title={t.why}>
          {t.why}
        </p>
      )}
    </div>
  );
}
