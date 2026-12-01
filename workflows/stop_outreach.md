# Stop all outreach (emergency stop) and the watchdog

**Since 1 Dec 2026.** Operator: "we need an emergency stop in email, contact form and voice … and an AI that detects
if there is an anomaly or mistake in our outreach and can stop the campaign anytime".

## The Stop button

- **Where:** the Stop icon (a circle with an X) in Lead Finder's toolbar, beside the calendar. It asks you to confirm and takes an optional reason.
- **Greyed out:** while nothing is set to go out (no email series, campaign members, Autopilot mission sending, search emailing itself, or Daily search switched on). Its tooltip says what is going out when it isn't.
- **While stopped:** the icon becomes Resume (light red) and is never greyed out.
- **What it stops, at once:** every email (sequences, batch emails, Autopilot, Send email, Inbox answers), every contact form (also one being filled: it is checked again right before the Send click), every AI call not yet dialled, and SMS.
- **What it can't recall:** an email already handed to Ongage, a form already submitted, a call already ringing.
- **What keeps working:** searches, AI checks, sample sites, reading replies, and alerts to us.
- **While stopped:** a red strip on every page says who stopped it, when and why. Emails and calls wait (held, never marked failed). Nothing is lost.
- **Resume:** the same button (it says **Resume**), with a confirm. Sending picks up on the next tick.
- **If the switch can't be read** (database problem): nothing is sent. Fail closed, like Test mode.

Stored in `app_settings` key `outreach_stop` (`on`, `at`, `by`, `reason`, `resumedAt`, last 20 changes). No migration.

## The watchdog

Runs on the worker before each email, automation and call tick, at most every 10 minutes. It looks at what went out in
the last 24 hours, or since the last Resume.

**It stops everything when it finds:**

| Finding | Rule |
|---|---|
| Leftover template text | `{{…}}`, `{name}`, "undefined", "[object Object]" or an almost empty body in an email or form message |
| Same business emailed twice | 2+ emails to one lead within 12 hours |
| Emailed after opting out | an email sent after that lead unsubscribed or complained |
| Bounce storm | 10+ emails and 20%+ hard bounces (at least 3) |
| Spam complaints | 2 or more |
| Sending is failing | 5+ failed sends in an hour, at least as many as went out |
| Too many emails | more than 125% of all mailboxes' daily caps together |
| Same business called repeatedly | 3+ calls in an hour, or more than the retry limit in a day |
| Same business got two forms | 2+ contact forms sent to one lead |
| AI found a clear mistake | see below |

**It only warns** (bell, no stop) for: one spam complaint, 10%+ unsubscribes over 20+ emails, half of contact forms failing.

**The AI part:** up to 8 new emails / form messages per run are read by OpenAI (`OPENAI_WATCHDOG_MODEL`, about 1¢ a
run, only when something new went out). It reports clear mistakes only: wrong business named, garbled or cut-off text,
a sample site promised that doesn't exist, internal notes, insulting or false-guarantee wording. It must quote the
exact words; a finding whose quote isn't in the message is downgraded to a warning (the code checks).

**In Test mode** the watchdog never stops anything: it records "would have stopped" in the bell, so QA isn't blocked.

**When it stops:** the Stop is switched on with the reason, the bell shows it, and Telegram / the team email get it when
they are set up. A person reads the reason, fixes it, and presses Resume. After a Resume it only looks at what went out
since, so the same evidence never stops it twice.

State: `app_settings` key `outreach_watchdog`. Code: `lib/outreach-stop{,-rules}.ts`, `lib/watchdog/{rules,ai-review,run}.ts`.

## The bell

The bell in the top bar lists, newest first: businesses that said yes or opened their sample, stops and resumes,
watchdog findings, mailboxes paused, and set-up still missing (for example our postal address). The number is what's
new since you last opened it (remembered per browser). `GET /api/notifications`.
