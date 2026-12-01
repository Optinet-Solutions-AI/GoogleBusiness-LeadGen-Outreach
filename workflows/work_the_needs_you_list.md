# Work the "Needs you" list

**What it is (1 Dec 2026, competitor review item 12).** `/today` (side menu **Needs you**) lists everything waiting for
a person, most urgent first. Each line opens where you act. A business appears once, in its most urgent section.

| Section | What it means | The button opens |
|---|---|---|
| **Said yes: answer them** | Replied Interested / Question, pressed "Yes, I want it" on their sample, or ended an AI call interested; still waiting in the Inbox (oldest first) | the Inbox thread (replies) or the lead page (calls, sample) |
| **Looking at their sample site** | A real person opened the sample we made, in the last 3 days | the lead page: call or email while it's fresh |
| **Interested on an AI call: ring back** | `call_status = qualified`, Inbox still needs a reply | the lead page (recording, call-back brief) |
| **Held by Autopilot** | The sample site couldn't be built, so nothing was sent | the mission |
| **Contact forms to send by hand** | The latest contact-form try hit a CAPTCHA (never solved) | the lead page: copy the message, send it, "I sent it myself" |
| **Follow-ups due** | A follow-up date set on the CRM board is today or overdue | the lead page |
| **Mailboxes paused** | The app paused a mailbox (spam complaints / bounces) | Email accounts: check, then Resume |

A line disappears when the thing is done: the reply answered or closed in the Inbox, the form sent, the date moved,
the mailbox resumed. Nothing on this page costs money or sends anything.

Code: `lib/today/today.ts` (pure rules, tests), `lib/today/today-load.ts`, `app/(dashboard)/today/page.tsx`.
