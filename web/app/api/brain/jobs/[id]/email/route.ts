/**
 * api/brain/jobs/[id]/email/route.ts — the Autopilot plan's Email window: one lead's exact email (30 Nov 2026).
 *
 * Inputs:  GET params.id; ?leadId=&offer=<ready-made offer>&key=<saved:<id>, optional>
 * Outputs: { subject, body, label, key, sender } filled in for that lead (the same composer the email and the contact
 *          form use; key + sender = the version and the mailbox shown, kept with an edit so the send matches);
 *          400 for a bad offer, 404 for a lead that isn't in the plan, 409 + plain reason when it can't be made
 * Used by: components/brain/EmailWindow.tsx
 *
 * Thin: zod → lib/brain/compose-load.ts. Free: reads only, no AI call, nothing sent.
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { previewRowEmail } from "@/lib/brain/compose-load";

const Query = z.object({
  leadId: z.string().uuid(),
  offer: z.string().min(1).max(40),
  key: z
    .string()
    .regex(/^saved:[0-9a-f-]{8,40}$/i)
    .optional(),
});

export const GET = withApi(async (req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const q = Object.fromEntries(new URL(req.url).searchParams);
  const parsed = Query.safeParse(q);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid query", 400);
  const r = await previewRowEmail(params.id, parsed.data.leadId, parsed.data.offer, parsed.data.key ?? null);
  return r.ok ? ok({ subject: r.subject, body: r.body, label: r.label, key: r.key, sender: r.sender }) : fail(r.message, r.status);
});
