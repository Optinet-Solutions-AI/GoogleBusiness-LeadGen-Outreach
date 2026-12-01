/**
 * outreach-stop.ts — the emergency stop: read it at every send point, switch it from the app or the watchdog.
 *
 * Inputs:  app_settings row 'outreach_stop' (lib/outreach-stop-rules.ts); EMAIL_SENDING_PAUSED_UNTIL (the older env
 *          kill switch, still honoured)
 * Outputs: getOutreachStop() (remembered 5 s per process; a read error = stopped, fail closed; no row yet = running) ·
 *          outreachPaused() = stopped OR the env kill switch · stopOutreach / resumeOutreach
 * Used by: every send point — lib/services/{email-sender,voizo,mobivate}.ts, lib/contact-form/runs.ts,
 *          lib/email/send-simple.ts, lib/brain/runner.ts, lib/automation/auto-contact-forms.ts,
 *          lib/pipeline/{sequence-scheduler,call-scheduler}.ts, lib/calls/quick-call.ts, the Inbox / test-send routes;
 *          app/api/outreach-stop (the button), lib/watchdog/run.ts (the automatic stop), the top bar and the red strip
 *
 * Workflow: workflows/stop_outreach.md. No migration: app_settings exists since 075.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { RUNNING, UNREADABLE, applyResume, applyStop, parseStop, type OutreachStop, type StopBy } from "./outreach-stop-rules";

export { STOP_TEXT, stopLine, type OutreachStop } from "./outreach-stop-rules";

const log = getLogger("outreach-stop");
const KEY = "outreach_stop";
// Short: after someone presses Stop, a long-running tick must notice within seconds.
const TTL_MS = 5_000;
let cache: { at: number; stop: OutreachStop } | null = null;

async function read(): Promise<{ ok: true; stop: OutreachStop } | { ok: false; message: string }> {
  try {
    const { data, error } = await getDb().from("app_settings").select("value").eq("key", KEY).maybeSingle();
    if (error) return { ok: false, message: error.message };
    return { ok: true, stop: data ? parseStop((data as { value: unknown }).value) : RUNNING };
  } catch (err) {
    return { ok: false, message: String(err) };
  }
}

export async function getOutreachStop(): Promise<OutreachStop> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.stop;
  const r = await read();
  if (!r.ok) log.warn({ err: r.message.slice(0, 200) }, "outreach_stop.read_failed (closed: nothing is sent)");
  const stop = r.ok ? r.stop : UNREADABLE;
  cache = { at: Date.now(), stop };
  return stop;
}

/** Read again now (the top bar and the strip must never show a remembered answer after a press). */
export async function freshOutreachStop(): Promise<OutreachStop> {
  cache = null;
  return getOutreachStop();
}

/** True while the emergency stop is on (or can't be read). */
export async function outreachStopped(): Promise<boolean> {
  return (await getOutreachStop()).on;
}

/** The env kill switch (deliverability incidents): halts sends while its time is in the future. */
export function envPaused(now: number = Date.now()): boolean {
  const until = process.env.EMAIL_SENDING_PAUSED_UNTIL;
  return Boolean(until && Date.parse(until) > now);
}

/** Nothing may go out: the emergency stop or the env kill switch. */
export async function outreachPaused(now: number = Date.now()): Promise<boolean> {
  return envPaused(now) || (await outreachStopped());
}

async function save(next: OutreachStop): Promise<void> {
  const { error } = await getDb().from("app_settings").upsert({ key: KEY, value: next, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = null;
}

/**
 * Stop everything. A stop must work even when the current value can't be read: then it is saved over whatever is
 * there (losing the history is better than not stopping).
 */
export async function stopOutreach(o: { by: StopBy; reason?: string | null }): Promise<{ ok: true; stop: OutreachStop; already: boolean } | { ok: false; message: string }> {
  const r = await read();
  const cur = r.ok ? r.stop : RUNNING;
  if (cur.on) return { ok: true, stop: cur, already: true };
  const next = applyStop(cur, { by: o.by, reason: o.reason, now: new Date() });
  try {
    await save(next);
  } catch (err) {
    log.error({ err: String(err), by: o.by }, "outreach_stop.stop_failed");
    return { ok: false, message: "The stop couldn't be saved. Try again; if it keeps failing, pause the mailboxes on the Email page." };
  }
  log.warn({ by: o.by, reason: next.reason }, "outreach_stop.stopped");
  return { ok: true, stop: next, already: false };
}

/** Resume. Refused when the current value can't be read (a failed read must never be saved as "running"). */
export async function resumeOutreach(o: { by: StopBy }): Promise<{ ok: true; stop: OutreachStop } | { ok: false; message: string }> {
  const r = await read();
  if (!r.ok) return { ok: false, message: "The stop switch can't be read right now. Nothing was changed." };
  const next = applyResume(r.stop, { by: o.by, now: new Date() });
  if (next === r.stop) return { ok: true, stop: r.stop };
  try {
    await save(next);
  } catch (err) {
    log.error({ err: String(err) }, "outreach_stop.resume_failed");
    return { ok: false, message: "Resume couldn't be saved. Nothing was changed." };
  }
  log.warn({ by: o.by }, "outreach_stop.resumed");
  return { ok: true, stop: next };
}

/** Tests only: forget the remembered value. */
export function resetOutreachStopCache(): void {
  cache = null;
}
