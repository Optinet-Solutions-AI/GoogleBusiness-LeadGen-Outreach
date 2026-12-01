/**
 * brain/request.ts — the bodies the Brain's API routes accept (zod). Pure.
 *
 * Inputs:  the request JSON
 * Outputs: createBody (+ the gap mission) · patchBody · approveBody · controlBody (+ sample_retry / sample_skip)
 * Used by: app/api/brain/jobs/** (route files may only export handlers, so the schemas live here)
 */
import { z } from "zod";

export const createBody = z.object({
  command: z.string().trim().min(3, "Type what you want me to do").max(500, "Keep it under 500 characters"),
  // A gap mission's button (1 Dec 2026, lib/brain/gaps.ts): only leads with that gap are kept.
  gap: z.enum(["no_site_good_reviews", "old_site_busy", "good_site_no_booking", "low_rating"]).nullable().optional(),
});

/** The Find leads form's search (merged Batches + Autopilot, 1 Dec 2026): lib/brain/merge.ts FormMission. */
export const formMission = z.object({
  niche: z.string().trim().min(1, "Pick or type the kind of business").max(80),
  place: z.string().trim().min(1, "Type the city or state").max(120),
  countryCode: z.string().trim().length(2),
  count: z.number().int().min(1).max(300),
});

/** POST /api/brain/jobs with the form (no words to read): create the mission and start it at once. */
export const formCreateBody = z.object({
  form: formMission,
  settings: z.unknown(),
  gap: z.enum(["no_site_good_reviews", "old_site_busy", "good_site_no_booking", "low_rating"]).nullable().optional(),
});

/** POST /api/batches/:id/autopilot: "Let Autopilot work this batch". */
export const handOverBody = z.object({ settings: z.unknown() });

export const patchBody = z.discriminatedUnion("action", [
  // The Find leads form submitted over a "Describe it instead" draft (form null for a list).
  z.object({ action: z.literal("form"), form: formMission.nullable(), settings: z.unknown() }),
  // The form closed without starting the draft.
  z.object({ action: z.literal("cancel_draft") }),
  // The operator answered the missing question, or picked the batch from the list.
  z.object({ action: z.literal("refine"), missing: z.string().trim().max(200).optional(), batchId: z.string().uuid().optional() }),
  // The settings (cleaned and clamped in lib/brain/rules.ts): start the search / the planning.
  z.object({ action: z.literal("start"), settings: z.unknown() }),
]);

const channel = z.enum(["email", "form", "call"]);

export const approveBody = z.object({
  rows: z
    .array(
      z.object({
        leadId: z.string().uuid(),
        approved: z.boolean(),
        channels: z.array(channel).max(3),
        offer: z.string().max(40).nullable(),
        // 30 Nov 2026: a saved template picked for this lead, and / or the email as the operator edited it.
        emailKey: z.string().regex(/^saved:[0-9a-f-]{8,40}$/i).nullable().optional(),
        // `key` / `sender`: the version and the mailbox the Email window showed (the send then uses the same ones).
        email: z
          .object({
            subject: z.string().trim().min(1).max(200),
            body: z.string().trim().min(1).max(5000),
            key: z.string().regex(/^(service:[a-z_]{2,40}|saved:[0-9a-f-]{8,40})$/i).optional(),
            sender: z.string().trim().email().max(200).optional(),
          })
          .optional(),
      }),
    )
    .min(1)
    // Only the ticked rows are sent (lib/brain/view.ts approvePayload); a big existing batch can have more than 300.
    .max(1000),
  // How to contact them, chosen on the plan (Meny, 27 Nov 2026); checked again by cleanSettings.
  settings: z
    .object({
      channels: z.object({ email: z.boolean(), form: z.boolean(), call: z.boolean() }),
      // Not sent since 30 Nov 2026 (Autopilot paces itself: the job's own numbers stay); accepted from an open old tab.
      perDay: z.object({ emails: z.number(), forms: z.number(), calls: z.number() }).optional(),
      followUps: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    })
    .optional(),
});

export const controlBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("raise_budget"), budgetUsd: z.number().positive().max(500) }),
  z.object({ action: z.literal("send_now") }),
  // A lead held for its sample website (1 Dec 2026): build it again, or send without a sample.
  z.object({ action: z.literal("sample_retry"), leadId: z.string().uuid() }),
  z.object({ action: z.literal("sample_skip"), leadId: z.string().uuid() }),
]);
