/**
 * approve.test.ts — approving a Brain plan: once only, never wider than the plan allowed, re-checked against today's
 * facts, and nothing left half-started when it fails.
 *
 * Inputs:  fake deps (no db, no email campaign)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import { approvePlan, type ApproveDeps, type Pick as PlanPick } from "./approve";
import type { JudgeLead } from "./judge";
import type { BrainJob } from "./jobs";
import type { SavedRow } from "./plan";
import { DEFAULT_SETTINGS } from "./rules";

const NOW = Date.parse("2026-11-26T15:00:00Z");
const lead = (id: string, over: Partial<JudgeLead> = {}): JudgeLead => ({
  id, business_name: `Biz ${id}`, email: `${id}@biz.com`, verification_status: "valid", qualified: true, lifecycle_stage: "prospect",
  stage: "scraped", seq_status: "none", country_code: "us", call_segment: "no_website", website_kind: null, has_website: false, needs_improvement: null,
  signal_type: null, signal_meta: null, contact_owner_name: null, category: "Plumber", demo_url: null,
  phone: "+15125550123", call_status: null, primary_offer: "build_website", website_url: "https://biz.com", contact_page_url: null,
  rating: 4.5, review_count: 10, address: null, website_review: null, ...over,
});
const row = (lead_id: string, over: Partial<SavedRow> = {}): SavedRow => ({
  job_id: "J1", lead_id, decision: "contact", offer: "website_build", channels: ["email", "form", "call"],
  allowed_offers: ["website_build", "ai_receptionist", "ai_booking"], allowed_channels: ["email", "form", "call"], reason: "r", source: "ai", approved: true, ...over,
});
const job = (over: Partial<BrainJob> = {}): BrainJob => ({
  id: "J1", command: "Get me 100 plumbers in Texas and work them", intent: "find_and_work", status: "review",
  ask: { intent: "find_and_work", niche: "plumbers", place: "Texas", countryCode: "us", count: 3, batchHint: null, missing: null },
  settings: DEFAULT_SETTINGS, batch_id: "B1", email_campaign_id: null, spent_usd: 1, notice: null, approved_at: null, created_at: "", updated_at: "", ...over,
});
const pick = (leadId: string, over: Partial<PlanPick> = {}): PlanPick => ({ leadId, approved: true, channels: ["email", "form", "call"], offer: "website_build", ...over });

function deps(leads: JudgeLead[], rows: SavedRow[], over: Partial<ApproveDeps> = {}) {
  const saved = new Map<string, Record<string, unknown>>();
  const d: ApproveDeps = {
    now: () => NOW,
    getJob: vi.fn(async () => job()),
    updateJob: vi.fn(async () => true),
    rows: vi.fn(async () => rows),
    loadLeads: vi.fn(async () => leads),
    context: vi.fn(async () => ({ emailed: new Set<string>(), triedForm: new Set<string>(), inOtherJob: new Set<string>(), callOffers: ["website_build", "ai_receptionist"] })),
    window: vi.fn(async () => ({ tz: "America/Chicago", days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 })),
    startEmails: vi.fn(async (_b, o) => ({ campaignId: "C1", slots: Object.fromEntries(Object.keys(o.only).map((id) => [id, "2026-11-27T16:10:00.000Z"])) })),
    stopCampaign: vi.fn(async () => {}),
    saveRow: vi.fn(async (_job, leadId, patch) => void saved.set(leadId, patch)),
    testMode: async () => ({ on: false, emails: [], phones: [], hosts: [] }),
    formsReady: () => true,
    templateOffers: vi.fn(async () => ({ "saved:11111111-2222-3333-4444-555555555555": null }) as Record<string, string | null>),
    ...over,
  };
  return { d, saved };
}

describe("approvePlan", () => {
  it("starts the emails for the ticked leads and gives each its day 0 and its call day", async () => {
    const { d, saved } = deps([lead("A"), lead("B")], [row("A"), row("B")]);
    const r = await approvePlan("J1", [pick("A"), pick("B", { approved: false })], d);
    expect(r).toMatchObject({ ok: true, emails: 1, forms: 1, calls: 1 });
    expect(d.startEmails).toHaveBeenCalledWith("B1", expect.objectContaining({ only: { A: "website_build" }, dailyLimit: 10, followUps: 2, includeEu: false, name: "Autopilot · Get me 100 plumbers in Texas and work them" }));
    expect(saved.get("A")).toMatchObject({ approved: true, offer: "website_build", channels: ["email", "form", "call"], first_touch_at: "2026-11-27T16:10:00.000Z", call_due_at: "2026-11-29T16:10:00.000Z", form_state: "pending", call_state: "pending" });
    expect(saved.get("B")).toMatchObject({ approved: false });
    expect(d.updateJob).toHaveBeenLastCalledWith("J1", expect.objectContaining({ email_campaign_id: "C1", approved_at: expect.any(String) }), ["running"]);
  });

  it("the plan's settings win: a channel switched off there is dropped from every row, and the settings are saved", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    const off = { channels: { email: true, form: true, call: false }, perDay: { emails: 7, forms: 3, calls: 2 }, followUps: 1 as const };
    const r = await approvePlan("J1", [pick("A")], d, off);
    expect(r).toMatchObject({ ok: true, calls: 0 });
    expect(saved.get("A")).toMatchObject({ channels: ["email", "form"], call_state: null });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ settings: expect.objectContaining({ channels: { email: true, form: true, call: false }, perDay: { emails: 7, forms: 3, calls: 2 }, followUps: 1 }) }), ["running"]);
    expect(d.startEmails).toHaveBeenCalledWith("B1", expect.objectContaining({ dailyLimit: 7, followUps: 1 }));
  });

  it("no 'how many a day' sent (30 Nov 2026): the job keeps its own pace", async () => {
    const { d } = deps([lead("A")], [row("A")], { getJob: vi.fn(async () => job({ settings: { ...DEFAULT_SETTINGS, perDay: { emails: 4, forms: 3, calls: 2 } } })) });
    const r = await approvePlan("J1", [pick("A")], d, { channels: { email: true, form: true, call: true }, followUps: 2 });
    expect(r).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ settings: expect.objectContaining({ perDay: { emails: 4, forms: 3, calls: 2 }, followUps: 2 }) }), ["running"]);
    expect(d.startEmails).toHaveBeenCalledWith("B1", expect.objectContaining({ dailyLimit: 4, followUps: 2 }));
  });

  it("leads without an email get their contact-form day highest score first (final review)", async () => {
    const noEmail = { email: null, verification_status: null };
    const leads = [lead("A", { ...noEmail, lead_score: 30 }), lead("B", { ...noEmail, lead_score: 90 }), lead("C", { ...noEmail, lead_score: null })];
    const rows = ["A", "B", "C"].map((id) => row(id, { channels: ["form"], allowed_channels: ["form"] }));
    const { d, saved } = deps(leads, rows, { getJob: vi.fn(async () => job({ settings: { ...DEFAULT_SETTINGS, perDay: { ...DEFAULT_SETTINGS.perDay, forms: 1 } } })) });
    await approvePlan("J1", ["A", "B", "C"].map((id) => pick(id, { channels: ["form"] })), d);
    const at = (id: string) => Date.parse(String(saved.get(id)!.first_touch_at));
    expect(at("B")).toBeLessThan(at("A"));
    expect(at("A")).toBeLessThan(at("C"));
  });

  it("can only be approved once (a second click, a second tab)", async () => {
    const { d } = deps([lead("A")], [row("A")], { updateJob: vi.fn(async () => false) });
    const r = await approvePlan("J1", [pick("A")], d);
    expect(r).toEqual({ ok: false, message: "This plan was already approved or cancelled." });
    expect(d.startEmails).not.toHaveBeenCalled();
    expect(d.saveRow).not.toHaveBeenCalled();
  });

  it("never widens the plan: a channel the row didn't allow, or an offer that isn't for this kind of lead, is dropped", async () => {
    const { d, saved } = deps([lead("A")], [row("A", { allowed_channels: ["email"], channels: ["email"] })]);
    // Since 30 Nov 2026 a person may pick another GENERAL offer (see the tests below); an exhibition stand for a plumber is not one.
    await approvePlan("J1", [pick("A", { channels: ["email", "call"], offer: "booth_build" })], d);
    expect(saved.get("A")).toMatchObject({ channels: ["email"], offer: "website_build", call_due_at: null, call_state: null, form_state: null });
    const again = deps([lead("A")], [row("A")]);
    await approvePlan("J1", [pick("A", { offer: "free_pizza" })], again.d);
    expect(again.saved.get("A")).toMatchObject({ offer: "website_build" });
  });

  it("a lead that unsubscribed or replied since the plan is not contacted", async () => {
    const { d, saved } = deps([lead("A", { lifecycle_stage: "unsubscribed" }), lead("B", { stage: "replied" }), lead("C")], [row("A"), row("B"), row("C")]);
    const r = await approvePlan("J1", [pick("A"), pick("B"), pick("C")], d);
    expect(r).toMatchObject({ ok: true, emails: 1 });
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].only).toEqual({ C: "website_build" });
    expect(saved.get("A")).toMatchObject({ approved: false, outcome: "stopped" });
    expect(saved.get("B")).toMatchObject({ approved: false, outcome: "stopped" });
  });

  it("a ticked call needs a Voizo script for the offer picked", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    await approvePlan("J1", [pick("A", { offer: "ai_booking" })], d);
    expect(saved.get("A")).toMatchObject({ offer: "ai_booking", channels: ["email", "form"], call_state: null });
  });

  it("a lead the email campaign couldn't take keeps its other channels", async () => {
    const { d, saved } = deps([lead("A")], [row("A")], { startEmails: vi.fn(async () => ({ campaignId: "C1", slots: {} })) });
    await approvePlan("J1", [pick("A")], d);
    expect(saved.get("A")).toMatchObject({ approved: true, channels: ["form", "call"] });
    expect(typeof saved.get("A")!.first_touch_at).toBe("string");
  });

  it("with no email ticked it starts no email campaign", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    const r = await approvePlan("J1", [pick("A", { channels: ["form"] })], d);
    expect(d.startEmails).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, emails: 0, forms: 1, calls: 0 });
    expect(saved.get("A")).toMatchObject({ channels: ["form"], form_state: "pending" });
  });

  it("saves the campaign on the job as soon as it exists (so a Cancel during the set-up can stop its emails)", async () => {
    const { d } = deps([lead("A")], [row("A")]);
    await approvePlan("J1", [pick("A")], d);
    const calls = (d.updateJob as ReturnType<typeof vi.fn>).mock.calls;
    const i = calls.findIndex((c) => c[1].email_campaign_id === "C1");
    expect(calls[i][2]).toEqual(["running"]);
    expect((d.saveRow as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]).toBeGreaterThan((d.updateJob as ReturnType<typeof vi.fn>).mock.invocationCallOrder[i]);
  });

  it("a job cancelled while it was being approved stays cancelled: its emails are stopped and nothing is scheduled", async () => {
    // The claim (review → running) works; every later conditional write finds the job no longer running.
    let n = 0;
    const { d } = deps([lead("A")], [row("A")], { updateJob: vi.fn(async (_id, _patch, onlyIf) => (onlyIf ? n++ === 0 : true)) });
    const r = await approvePlan("J1", [pick("A")], d);
    expect(r).toMatchObject({ ok: false });
    expect(d.stopCampaign).toHaveBeenCalledWith("C1");
    expect(d.saveRow).not.toHaveBeenCalled();
    // Never written back to "review" unconditionally.
    for (const c of (d.updateJob as ReturnType<typeof vi.fn>).mock.calls) if (c[1].status === "review") expect(c[2]).toEqual(["running"]);
  });

  it("Test mode (redirect, 28 Nov 2026): real leads are approved (their sends go to the test list)", async () => {
    const tm = { on: true, emails: ["qa@t.com"], phones: ["+15125550100"], hosts: [] };
    const { d } = deps([lead("A"), lead("B")], [row("A"), row("B")], { testMode: async () => tm });
    expect(await approvePlan("J1", [pick("A"), pick("B")], d)).toMatchObject({ ok: true });
  });

  it("review fix: Test mode with contact forms ticked but no app address: refused up front", async () => {
    const tm = { on: true, emails: ["qa@t.com"], phones: ["+15125550100"], hosts: [] };
    const { d } = deps([lead("A")], [row("A")], { testMode: async () => tm, formsReady: () => false });
    const r = await approvePlan("J1", [pick("A")], d);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/PUBLIC_BASE_URL/) });
    expect(d.startEmails).not.toHaveBeenCalled();
  });

  it("Test mode with no test email on the list: refused with a plain reason, nothing starts", async () => {
    const tm = { on: true, emails: [], phones: ["+15125550100"], hosts: [] };
    const { d } = deps([lead("A")], [row("A")], { testMode: async () => tm });
    const r = await approvePlan("J1", [pick("A")], d);
    expect(r).toMatchObject({ ok: false, message: "Test mode is on and the Test list has no test email, so nothing would be sent. Add one on the Test list page." });
    expect(d.startEmails).not.toHaveBeenCalled();
  });

  it("refuses when nothing is ticked, and leaves the plan in review", async () => {
    const { d } = deps([lead("A")], [row("A")]);
    const r = await approvePlan("J1", [pick("A", { approved: false })], d);
    expect(r).toMatchObject({ ok: false });
    expect(d.updateJob).toHaveBeenLastCalledWith("J1", expect.objectContaining({ status: "review" }), ["running"]);
  });

  it("if starting fails, nothing is left running: the plan goes back to review with the reason", async () => {
    const { d } = deps([lead("A")], [row("A")], { saveRow: vi.fn(async () => { throw new Error("db down"); }) });
    const r = await approvePlan("J1", [pick("A")], d);
    expect(r).toMatchObject({ ok: false });
    expect(d.stopCampaign).toHaveBeenCalledWith("C1");
    expect(d.updateJob).toHaveBeenLastCalledWith("J1", expect.objectContaining({ status: "review", notice: expect.stringMatching(/Couldn't start/) }), ["running"]);
  });
});

describe("the operator's own offer and email on a row (30 Nov 2026)", () => {
  it("an offer outside the usual ones is kept for a normal lead", async () => {
    const { d, saved } = deps([lead("A", { call_segment: "has_website", has_website: true, website_kind: "real" })], [row("A", { offer: "ai_receptionist", allowed_offers: ["ai_receptionist", "ai_booking", "seo"] })]);
    const r = await approvePlan("J1", [pick("A", { offer: "website_redesign", channels: ["email"] })], d);
    expect(r).toMatchObject({ ok: true });
    expect(saved.get("A")).toMatchObject({ offer: "website_redesign", channels: ["email"] });
    expect(d.startEmails).toHaveBeenCalledWith("B1", expect.objectContaining({ only: { A: "website_redesign" } }));
  });
  it("an exhibitor never gets a website: the row's own offer is used", async () => {
    const { d, saved } = deps([lead("A", { signal_type: "exhibitor", call_segment: "exhibitor" })], [row("A", { offer: "booth_build", allowed_offers: ["booth_build"] })]);
    const r = await approvePlan("J1", [pick("A", { offer: "website_build", channels: ["email"] })], d);
    expect(r).toMatchObject({ ok: true });
    expect(saved.get("A")).toMatchObject({ offer: "booth_build" });
  });
  it("an edited email goes to the email set-up and is saved on the row", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    const email = { subject: "Hello Biz A", body: "My own words." };
    const r = await approvePlan("J1", [pick("A", { channels: ["email", "form"], email })], d);
    expect(r).toMatchObject({ ok: true });
    expect(d.startEmails).toHaveBeenCalledWith("B1", expect.objectContaining({ overrides: { A: { subject: "Hello Biz A", body: "My own words." } } }));
    expect(saved.get("A")).toMatchObject({ email: { subject: "Hello Biz A", body: "My own words." } });
  });
  it("a saved template: its key goes along, and that lead is never called", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    const key = "saved:11111111-2222-3333-4444-555555555555";
    const r = await approvePlan("J1", [pick("A", { emailKey: key })], d);
    expect(r).toMatchObject({ ok: true, calls: 0 });
    expect(d.startEmails).toHaveBeenCalledWith("B1", expect.objectContaining({ overrides: { A: { key } } }));
    expect(saved.get("A")).toMatchObject({ channels: ["email", "form"], email: { key } });
  });
  it("a row with nothing of its own sends no overrides and saves no email", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    await approvePlan("J1", [pick("A")], d);
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].overrides).toEqual({});
    expect("email" in (saved.get("A") ?? {})).toBe(false);
  });
});

describe("sample websites at Approve (1 Dec 2026)", () => {
  const on = { samplesOn: async () => true, startSamples: vi.fn(async () => {}) };

  it("a website lead with an email or form is held: no email yet, no day 0, sample waiting; the build starts", async () => {
    const startSamples = vi.fn(async () => {});
    const { d, saved } = deps([lead("A"), lead("B", { call_segment: "has_website", has_website: true, website_kind: "real" })], [row("A"), row("B", { offer: "ai_receptionist", allowed_offers: ["ai_receptionist", "ai_booking", "seo"] })], { ...on, startSamples });
    const r = await approvePlan("J1", [pick("A"), pick("B", { offer: "ai_receptionist" })], d, undefined, "tok");
    expect(r).toMatchObject({ ok: true, samples: 1 });
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].only).toEqual({ B: "ai_receptionist" });
    expect(saved.get("A")).toMatchObject({ approved: true, channels: ["email", "form", "call"], first_touch_at: null, call_due_at: null, form_state: "pending", call_state: "pending", sample_state: "waiting" });
    expect(saved.get("B")).toMatchObject({ sample_state: null, first_touch_at: "2026-11-27T16:10:00.000Z" });
    expect(startSamples).toHaveBeenCalledWith("J1", "tok");
  });

  it("every emailed lead held: no campaign yet (the first release starts it)", async () => {
    const { d } = deps([lead("A")], [row("A")], on);
    const r = await approvePlan("J1", [pick("A")], d);
    expect(r).toMatchObject({ ok: true, samples: 1 });
    expect(d.startEmails).not.toHaveBeenCalled();
  });

  it("not held: a lead that already has a demo, a call-only lead, or without migration 084", async () => {
    const withDemo = deps([lead("A", { demo_url: "https://a.pages.dev" })], [row("A")], on);
    expect(await approvePlan("J1", [pick("A")], withDemo.d)).toMatchObject({ ok: true, samples: 0 });
    const callOnly = deps([lead("A")], [row("A")], on);
    expect(await approvePlan("J1", [pick("A", { channels: ["call"] })], callOnly.d)).toMatchObject({ ok: true, samples: 0 });
    const off = deps([lead("A")], [row("A")]);
    expect(await approvePlan("J1", [pick("A")], off.d)).toMatchObject({ ok: true, samples: 0 });
    expect("sample_state" in (off.saved.get("A") ?? {})).toBe(false);
  });
});

describe("gap missions (1 Dec 2026)", () => {
  it("a lead that no longer has the mission's gap is not contacted", async () => {
    const settings = { ...DEFAULT_SETTINGS, gap: "no_site_good_reviews" as const };
    const { d, saved } = deps([lead("A", { review_count: 3 }), lead("B", { review_count: 30 })], [row("A"), row("B")], { getJob: vi.fn(async () => job({ settings })) });
    const r = await approvePlan("J1", [pick("A"), pick("B")], d);
    expect(r).toMatchObject({ ok: true });
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].only).toEqual({ B: "website_build" });
    expect(saved.get("A")).toMatchObject({ approved: false, outcome: "stopped" });
  });
});

describe("review fixes (30 Nov 2026)", () => {
  const general = "saved:11111111-2222-3333-4444-555555555555";
  const booth = "saved:99999999-2222-3333-4444-555555555555";
  const templateOffers = vi.fn(async () => ({ [general]: null, [booth]: "booth_build" }) as Record<string, string | null>);
  const exhibitor = () => deps([lead("A", { signal_type: "exhibitor", call_segment: "exhibitor" })], [row("A", { offer: "booth_build", allowed_offers: ["booth_build"] })], { templateOffers });

  it("an exhibitor is never sent a template that isn't written for its own offer", async () => {
    const { d, saved } = exhibitor();
    const r = await approvePlan("J1", [pick("A", { offer: "booth_build", channels: ["email"], emailKey: general })], d);
    expect(r).toMatchObject({ ok: true });
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].overrides).toEqual({});
    expect("email" in (saved.get("A") ?? {})).toBe(false);
  });
  it("an exhibitor may get a template written for exhibition stands", async () => {
    const { d } = exhibitor();
    await approvePlan("J1", [pick("A", { offer: "booth_build", channels: ["email"], emailKey: booth })], d);
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].overrides).toEqual({ A: { key: booth } });
  });
  it("a template that no longer exists is ignored (the offer's usual email goes)", async () => {
    const { d } = deps([lead("A")], [row("A")], { templateOffers: vi.fn(async () => ({})) });
    await approvePlan("J1", [pick("A", { channels: ["email"], emailKey: general })], d);
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].overrides).toEqual({});
  });
  it("an edited email carries the version and the mailbox it was written from", async () => {
    const { d, saved } = deps([lead("A")], [row("A")]);
    const email = { subject: "Hello", body: "Words. Best regards, Ethan", key: "service:website_build", sender: "ethan@rp.optiratessolutions.com" };
    await approvePlan("J1", [pick("A", { channels: ["email", "form"], email })], d);
    expect((d.startEmails as ReturnType<typeof vi.fn>).mock.calls[0][1].overrides).toEqual({ A: email });
    expect(saved.get("A")).toMatchObject({ email });
  });
});
