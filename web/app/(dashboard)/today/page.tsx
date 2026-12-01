/**
 * (dashboard)/today/page.tsx — "Needs you": every thing waiting for a person, on one page, each line opening its
 * action (1 Dec 2026, competitor review item 12; workflow workflows/work_the_needs_you_list.md).
 *
 * Inputs:  lib/today/today-load.ts (said yes, sample-site opens, interested calls, forms to send by hand, follow-ups
 *          due, paused mailboxes, Autopilot holds)
 * Outputs: one section per kind, most urgent first; an all-clear line when nothing waits
 * Used by: route "/today" (sidebar "Needs you", the red "said yes" banner)
 */
import Link from "next/link";
import { unstable_noStore as noStore } from "next/cache";
import { PageHeader } from "@/components/ui/PageHeader";
import { loadToday } from "@/lib/today/today-load";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  noStore();
  const { sections, count } = await loadToday();
  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Needs you"
        subtitle={
          count
            ? `${count} thing${count === 1 ? "" : "s"} waiting for a person, most urgent first. Each line opens where you act.`
            : "Nothing is waiting for you right now."
        }
      />
      <div className="space-y-6">
        {sections.map((s) => (
          <section key={s.kind} aria-labelledby={`today-${s.kind}`} className="rounded-lg border border-rule bg-white">
            <header className="border-b border-rule px-4 py-3">
              <h2 id={`today-${s.kind}`} className="text-[14px] font-semibold text-ink">
                {s.heading} <span className="font-normal text-ink-muted">({s.items.length})</span>
              </h2>
              <p className="text-[12px] text-ink-muted">{s.hint}</p>
            </header>
            <ul className="divide-y divide-rule">
              {s.items.map((it) => (
                <li key={it.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-ink">{it.title}</p>
                    <p className="text-[12px] text-ink-muted">{it.detail}</p>
                  </div>
                  <Link
                    href={it.href}
                    className="inline-flex h-8 items-center rounded-md border border-rule-strong px-3 text-[12px] font-semibold text-ink hover:bg-surface-alt focus:outline-none focus:ring-2 focus:ring-action/30"
                  >
                    {it.action}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
