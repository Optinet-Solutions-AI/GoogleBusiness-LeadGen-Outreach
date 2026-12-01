/**
 * api/notifications/route.ts — what the bell in the top bar lists.
 *
 * Inputs:  none
 * Outputs: { notices: Notice[] } (set-up reminders first, then newest first; who said yes, stops, watchdog findings,
 *          paused mailboxes); { notices: [] } when the database isn't set up
 * Used by: components/NotificationsBell.tsx (polled every minute and on focus)
 *
 * Thin: read only → lib/notifications/notifications-load.ts.
 */
import { withApi } from "@/lib/api-wrap";
import { ok } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { loadNotices } from "@/lib/notifications/notifications-load";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  if (!isDbConfigured()) return ok({ notices: [] });
  return ok({ notices: await loadNotices() });
});
