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

## Folding

- **Groups:** click a group name to fold it. The browser remembers your choice.
- **While something works, pauses or waits for you:** groups without the page you're on fold to make room. Groups you set yourself stay as you set them.
- **Guided tour:** every group is open during it.
- **Unread replies:** a folded Outreach still shows the Inbox unread count.

## How it works

- **Where:** `GET /api/running` (read only, nothing paid) → `lib/running/running-load.ts` → `lib/running/running.ts`. That last file is pure and decides what shows and how groups fold.
- **Refresh rate:** the sidebar asks every 4 s while something works and every 20 s otherwise. It doesn't ask while the tab is hidden.
- **Instant start:** starting a batch or handing one to Autopilot pokes the sidebar to look at once (`pokeRunning`).
- **Without migration 079:** no steps are shown, only the item and its state.
- **Without migration 074:** batches only.
