/**
 * calls/lead-hours.ts — our own calling hours for AI calls (29 Nov 2026). Pure.
 *
 * Inputs:  a lead (its address and country), now, the hours (CALL_START_HOUR / CALL_END_HOUR)
 * Outputs: leadTimezone (US leads by state, else the country's zone) · callOpen ({ open } or { open: false, nextAt })
 * Used by: lib/pipeline/call-scheduler.ts (live calls only; Test mode calls any time)
 *
 * Operator decision (29 Nov 2026): Voizo accepts our shadow calls 24/7; the app enforces calling hours itself —
 * Monday to Friday, 9:00–17:00 in the lead's local time when live.
 */
import { addressState } from "@/lib/geo-check";
import { campaignTimezone } from "@/lib/call-hours";

/** US state → its main time zone (a state split across zones takes the zone most people live in). */
const US_STATE_TZ: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: "America/Los_Angeles",
  CO: "America/Denver", CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York",
  GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis",
  IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago",
  MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles", NH: "America/New_York",
  NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago",
  OH: "America/New_York", OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver",
  VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles", WV: "America/New_York", WI: "America/Chicago",
  WY: "America/Denver", PR: "America/Puerto_Rico",
};

/** The zones a lead must be open in: a US lead with no state in its address must be open on both coasts. */
function leadZones(l: { address?: string | null; country_code?: string | null }): string[] {
  const cc = (l.country_code ?? "").toLowerCase();
  if ((cc === "us" || cc === "") && !(addressState(l.address) && US_STATE_TZ[addressState(l.address)!])) {
    if (cc === "us") return ["America/New_York", "America/Los_Angeles"];
  }
  return [leadTimezone(l)];
}

export function leadTimezone(l: { address?: string | null; country_code?: string | null }): string {
  const cc = (l.country_code ?? "").toLowerCase();
  if (cc === "us" || cc === "") {
    const st = addressState(l.address);
    if (st && US_STATE_TZ[st]) return US_STATE_TZ[st];
  }
  return campaignTimezone(cc || "us");
}

const DAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function local(at: Date, tz: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  return { day: DAY[get("weekday")] ?? 0, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

const openAt = (at: Date, tz: string, h: { start: number; end: number }) => {
  const t = local(at, tz);
  return t.day >= 1 && t.day <= 5 && t.minutes >= h.start * 60 && t.minutes < h.end * 60;
};

const QUARTER = 15 * 60_000;

/** Is it calling time for this lead now? When not, the next quarter hour that is (within 8 days). */
export function callOpen(l: { address?: string | null; country_code?: string | null }, now: Date, hours: { start: number; end: number }): { open: true } | { open: false; nextAt: string } {
  const zones = leadZones(l);
  const open = (at: Date) => zones.every((tz) => openAt(at, tz, hours));
  if (open(now)) return { open: true };
  let t = Math.ceil(now.getTime() / QUARTER) * QUARTER;
  for (let i = 0; i < 8 * 96; i++, t += QUARTER) {
    if (open(new Date(t))) return { open: false, nextAt: new Date(t).toISOString() };
  }
  return { open: false, nextAt: new Date(now.getTime() + 86_400_000).toISOString() };
}
