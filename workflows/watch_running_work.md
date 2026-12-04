# Watch running work from the sidebar

**Since 1 Dec 2026.** Operator request: "use the side as progress, like Explee".

## What you see

- **Running now** (top of the sidebar, every page). It shows each batch or Autopilot mission that is:
  - working: its steps with ticks, the live line ("checking websites… 12 of 42"), a bar and a clock;
  - paused: until it is resumed, or for one day;
  - Autopilot with a plan ready to approve;
  - finished or stopped in the last 10 minutes.
- **Up to three items.** Any others appear as "N more on Batches". Click an item to open it: a batch opens its page, a mission opens its batch's Autopilot section.
- **One entry per mission.** A mission and the batch it searches with appear once, as the mission.
- **Sending missions are left out.** Missions that are sending run for days. You see them on their batch page and on Needs you.

## One section open at a time

- **On each page:** only the section holding that page is open. Operator, 1 Dec 2026: "expand one section and the others should be collapsed".
- **Opening another:** click its name and the open one closes. Click the open one to close it as well.
- **Moving to another page:** that page's section opens again.
- **Guided tour:** every section is open during it.
- **Unread replies:** a closed Outreach still shows the Inbox unread count.
- **Phone menu:** works the same way.
- **Settings:** the gear next to your name opens the Test mode switch, Test list, User manual, API docs, Support and Take the tour.
- **Test mode or Live:** shown as a word under your name, always visible.

## How it works

- **Where:** `GET /api/running` (read only, nothing paid) → `lib/running/running-load.ts` → `lib/running/running.ts`. That last file is pure and decides what shows and how groups fold.
- **Refresh rate:** the sidebar asks every 4 s while something works and every 20 s otherwise. It doesn't ask while the tab is hidden.
- **Instant start:** starting a batch or handing one to Autopilot pokes the sidebar to look at once (`pokeRunning`).
- **Without migration 079:** no steps are shown, only the item and its state.
- **Without migration 074:** batches only.

## Minimize

The arrow-into-panel button at the top right of "Running now" folds the side to a thin strip (a spinner or tick and the count). Click the strip to open it again. Each browser remembers your choice.

## One-lead jobs and Today (4 Dec 2026, Meny)

"Running now" (every page) and the Today card also list one-lead background jobs, each opening its lead:
- **Building website:** while `leads.rebuild_started_at` is set (up to 40 min).
- **Looking at / Sending contact form:** while the run is fresh (10 min).
- **Checking website:** while `website_review.pending_at` is set (15 min).

A finished contact form stays 10 minutes with what happened: sent, ready, CAPTCHA, failed or not confirmed.

Today only says "Nothing pending" when nothing is working either. Otherwise it says "Nothing needs you yet" and lists
the work. AI Lookup runs inside the button press (seconds), so there is nothing to track.

Code: `lib/running/running.ts` taskItems, `running-load.ts` loadTasks, `components/NeedsYouCard.tsx` WorkingList.
