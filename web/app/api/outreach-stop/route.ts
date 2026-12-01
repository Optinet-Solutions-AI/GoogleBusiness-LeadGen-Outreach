/**
 * api/outreach-stop/route.ts — the emergency stop: read it, press Stop, press Resume.
 *
 * Inputs:  GET none · POST { action: "stop", reason? } | { action: "resume" }
 * Outputs: { stop: { on, at, by, reason, resumedAt, history } }; 400 on a bad body; 409 + plain reason when it can't
 *          be saved / read
 * Used by: components/EmergencyStop.tsx (the top bar button and the red strip)
 *
 * Thin: zod → lib/outreach-stop.ts. Stopping halts email, contact forms, AI calls and SMS everywhere
 * (workflows/stop_outreach.md).
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { freshOutreachStop, resumeOutreach, stopOutreach } from "@/lib/outreach-stop";

export const dynamic = "force-dynamic";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("stop"), reason: z.string().max(300).optional() }),
  z.object({ action: z.literal("resume") }),
]);

export const GET = withApi(async () => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  return ok({ stop: await freshOutreachStop() });
});

export const POST = withApi(async (req) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail("Send { action: \"stop\", reason? } or { action: \"resume\" }.", 400);
  const r =
    parsed.data.action === "stop"
      ? await stopOutreach({ by: "operator", reason: parsed.data.reason ?? null })
      : await resumeOutreach({ by: "operator" });
  if (!r.ok) return fail(r.message, 409);
  return ok({ stop: r.stop });
});
