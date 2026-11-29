/**
 * api/test-mode/route.ts — the Test list: who may receive emails, contact forms and AI calls while Test mode is on.
 *
 * Inputs:  GET  —
 *          POST { action: "add" | "remove", kind: "email" | "phone", value } · { action: "set", on } (the chip's switch)
 * Outputs: GET  { on, emails, phones, hosts } · POST the updated setting; 409 + plain reason when refused (not an email,
 *          no country code, already on the list, setting unreadable)
 * Used by: components/TestListClient.tsx, components/TestModeChip.tsx
 *
 * Thin: zod → lib/test-mode.ts. The switch is the operator's decision of 30 Nov 2026 (a warning window comes first, in
 * the page). The website list (the RateUp test form) is not editable here.
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { editTestList, getTestMode, resetTestModeCache, switchTestMode } from "@/lib/test-mode";

const Body = z.union([
  z.object({
    action: z.enum(["add", "remove"]),
    kind: z.enum(["email", "phone"]),
    value: z.string().trim().min(3, "Type the email or the phone number").max(120),
  }),
  // The switch on the Test mode chip (30 Nov 2026): on = Test mode, off = live.
  z.object({ action: z.literal("set"), on: z.boolean() }),
]);

export const GET = withApi(async () => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  resetTestModeCache();
  return ok(await getTestMode());
});

export const POST = withApi(async (req) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body", 400);
  const b = parsed.data;
  const r = b.action === "set" ? await switchTestMode(b.on) : await editTestList(b.action, b.kind, b.value);
  return r.ok ? ok(r.mode) : fail(r.message, 409);
});
