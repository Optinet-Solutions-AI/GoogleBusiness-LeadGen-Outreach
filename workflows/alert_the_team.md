# Alert the team the minute a business says yes

**What it does (1 Dec 2026, competitor review item 3).** When a business shows it wants to talk, the team hears at
once instead of finding it in the Inbox hours later:

| Trigger | Where it comes from |
|---|---|
| A reply the AI labels **Interested** or **Question** | the inbox tick (Cloud Run `MODE=inbox`, `lib/email/reply-ai-run.ts`) |
| An AI call that ends **interested** | the call worker (`MODE=call`, `lib/pipeline/call-scheduler.ts`) |
| The owner presses **Yes, I want it** on their sample site, or opens it | the sample site's bar (`/api/sites/*`) |

Each event alerts **once** (`outreach_events` kind `team_alert`, `meta.key`); sample-site views at most once a day per
lead. A Redraft, an older reply, or a lead that opted out never alerts. A tester's reply in Test mode alerts marked
**[TEST]**. Nothing is ever sent to the business.

**Where it goes.** Each channel is off until it is set up; the event is recorded either way.
- **Telegram:** business, what they said, a link to act.
- **Team email:** the same, plus the drafted answer. Sent through Ongage from a connected mailbox, as "RateUp alerts";
  Test mode does not redirect it (it is addressed to us) and it is not counted as an outreach email.
- **Banner:** a red strip on every page, "N businesses said yes and are waiting for an answer (oldest 2 h)", until the
  reply is answered or closed in the Inbox. It links to **Needs you** (`/today`, workflow `work_the_needs_you_list.md`).

## Set it up (operator)

1. **Telegram bot:** in Telegram open **@BotFather** → `/newbot` → give it a name → copy the token it shows.
2. Add the bot to the team group. Send any message in the group, then open
   `https://api.telegram.org/bot<token>/getUpdates` in a browser and copy `chat.id` (a negative number).
3. Put `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `TEAM_ALERT_EMAIL` in the repo-root `.env` **and** in Vercel
   (Settings → Environment Variables), then redeploy the Cloud Run job (`bash web/scripts/deploy-cloud-run-job.sh`):
   the inbox tick and the call worker send the alerts.
4. Test: in Test mode, reply "yes, interested" from a test inbox to a test email. Within one inbox tick (~15 min) the
   group and the team inbox get the alert marked [TEST], and the red strip shows.

Never paste the bot token into a chat or a ticket. If it leaks, `/revoke` it in @BotFather and set the new one.

## Booking

No calendar link yet (operator, 1 Dec 2026): Interested / Question drafts ask which day and time suits for a
10-minute call and the best number; they never propose a time themselves. Put a booking page in `BOOKING_URL` and the
drafts offer that link instead.

Code: `lib/alerts/{rules,notify,waiting-load}.ts`, `lib/services/telegram.ts`, `components/YesWaitingBanner.tsx`.
