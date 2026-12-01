import { describe, expect, it } from "vitest";
import { FLOW, stepOf, selectAll, allSelected, pickOffer, tickRow, approveSummary, approvePayload, earlyControl, switchChannel, initialPicks, planTotals, progressOf, siteLabel, spendText, statusText, reasonLabels, dayWord, planSteps, liveSteps, type StepRow, type ViewJob, type ViewRow } from "./view";
import type { JobStatus } from "./rules";

const job = (status: JobStatus, over: Partial<ViewJob> = {}): ViewJob => ({ status, notice: null, spent_usd: 3.1, settings: { budgetUsd: 20 }, ...over });
const row = (lead_id: string, over: Partial<ViewRow & { offer: string | null }> = {}): ViewRow & { offer: string | null } => ({
  lead_id, decision: "contact", channels: ["email", "form", "call"], allowed_channels: ["email", "form", "call"], approved: true,
  form_state: null, call_state: null, outcome: null, offer: "website_build", ...over,
});

describe("statusText", () => {
  it("says each status in plain words", () => {
    expect(statusText(job("asking"))).toBe("Setting up");
    expect(statusText(job("searching"))).toBe("Finding businesses");
    expect(statusText(job("planning"))).toBe("Picking the best leads");
    expect(statusText(job("review"))).toBe("Ready for you");
    expect(statusText(job("running"))).toBe("Running");
    expect(statusText(job("done"))).toBe("Done");
    expect(statusText(job("cancelled"))).toBe("Cancelled");
    expect(statusText(job("failed"))).toBe("Stopped");
  });

  it("a pause at the budget says so", () => {
    expect(statusText(job("paused", { notice: "Paused by you." }))).toBe("Paused");
    expect(statusText(job("paused", { notice: "Budget reached ($19.95 of $20.00). Raise the budget to continue." }))).toBe("Paused: budget reached");
    expect(spendText(job("running"))).toBe("$3.10 spent of $20.00");
  });
});

describe("planTotals", () => {
  const rows = [row("A"), row("B"), row("C", { decision: "skip", approved: false, channels: [], allowed_channels: [] })];

  it("counts only ticked rows and their ticked channels", () => {
    const picks = initialPicks(rows);
    expect(planTotals(rows, picks)).toEqual({ leads: 2, emails: 2, forms: 2, calls: 2, skipped: 1 });
    picks.A = { ...picks.A, channels: ["email"] };
    picks.B = { ...picks.B, approved: false };
    expect(planTotals(rows, picks)).toEqual({ leads: 1, emails: 1, forms: 0, calls: 0, skipped: 2 });
  });

  it("a ticked row with no channel left, or a channel the row doesn't allow, starts nothing", () => {
    const picks = initialPicks(rows);
    picks.A = { ...picks.A, channels: [] };
    picks.C = { approved: true, channels: ["email"], offer: "website_build" };
    expect(planTotals(rows, picks)).toEqual({ leads: 1, emails: 1, forms: 1, calls: 1, skipped: 2 });
  });
});

describe("approvePayload", () => {
  it("sends only the ticked rows, with their ticked channels and offer", () => {
    const rows = [row("A"), row("B"), row("C", { decision: "skip", approved: false, channels: [], allowed_channels: [] })];
    const picks = initialPicks(rows);
    picks.B = { ...picks.B, approved: false };
    expect(approvePayload(rows, picks)).toEqual([{ leadId: "A", approved: true, channels: ["email", "form", "call"], offer: "website_build" }]);
  });
});

describe("progressOf", () => {
  it("counts what happened so far", () => {
    const p = progressOf([
      row("A", { outcome: "win", form_state: "sent" }),
      row("B", { form_state: "needs_person" }),
      row("C", { call_state: "queued", form_state: "sent" }),
      row("D", { outcome: "stopped" }),
      row("E", { approved: false }),
    ]);
    expect(p).toEqual({ leads: 4, open: 2, wins: 1, stopped: 1, formsSent: 2, needsPerson: 1, callsQueued: 1, samplesBuilding: 0, samplesHeld: 0 });
  });

  it("counts the sample websites being built and the leads held because theirs failed (1 Dec 2026)", () => {
    const p = progressOf([
      row("A", { sample_state: "waiting" }),
      row("B", { sample_state: "building" }),
      row("C", { sample_state: "failed" }),
      row("D", { sample_state: "failed", outcome: "stopped" }),
      row("E", { sample_state: "built" }),
    ]);
    expect(p).toMatchObject({ samplesBuilding: 2, samplesHeld: 1 });
  });
});

describe("reasonLabels (1 Dec 2026)", () => {
  const base = { decision: "contact" as const, reason: "Busy plumber with no site." };
  it("the measured facts, at most three", () => {
    expect(reasonLabels({ ...base, verdict: "no_website", rating: 4.8, review_count: 52 })).toEqual(["No website", "4.8★ · 52 reviews"]);
    expect(reasonLabels({ ...base, verdict: "good_website", rating: 4.5, review_count: 30, has_booking: false })).toEqual(["Good website", "4.5★ · 30 reviews", "No online booking"]);
    expect(reasonLabels({ ...base, segment: "old_website", rating: 3.2, review_count: 40, has_booking: false })).toEqual(["Old website", "Low rating 3.2★", "No online booking"]);
    expect(reasonLabels({ ...base, segment: "no_website", review_count: 0 })).toEqual(["No website", "No Google reviews"]);
  });
  it("a signal lead says what kind it is", () => {
    expect(reasonLabels({ ...base, signal_type: "exhibitor", segment: "exhibitor" })).toEqual(["Had a stand at a show"]);
    expect(reasonLabels({ ...base, signal_type: "closure", segment: "liquidation" })).toEqual(["Closing business"]);
  });
  it("a lead left out shows why", () => {
    expect(reasonLabels({ decision: "skip", reason: "Only 3 Google reviews (looking for 10+)" })).toEqual(["Only 3 Google reviews (looking for 10+)"]);
    expect(reasonLabels({ decision: "skip", reason: "x".repeat(80) })[0]).toHaveLength(56);
  });
  it("nothing measured: Autopilot's own reason", () => {
    expect(reasonLabels({ ...base, signal_type: "closure", segment: "liquidation", rating: null, review_count: null }).length).toBe(1);
  });
});

describe("dayWord", () => {
  const now = new Date("2026-12-01T12:00:00Z"); // a Tuesday
  it("today / tomorrow / weekday / date", () => {
    expect(dayWord("2026-12-01T16:00:00Z", now, "UTC")).toBe("today");
    expect(dayWord("2026-12-02T09:00:00Z", now, "UTC")).toBe("tomorrow");
    expect(dayWord("2026-12-03T09:00:00Z", now, "UTC")).toBe("Thu");
    expect(dayWord("2026-12-09T09:00:00Z", now, "UTC")).toBe("9 Dec");
    expect(dayWord("2026-11-30T09:00:00Z", now, "UTC")).toBe("today");
  });
});

describe("planSteps / liveSteps (1 Dec 2026)", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  it("the plan: sample first for a website offer, then each channel, then the follow-ups", () => {
    expect(planSteps(["email", "form", "call"], { offer: "website_build", demoUrl: null, followUps: 2, samples: true }).map((s) => s.label)).toEqual([
      "Sample site first",
      "Email",
      "Contact form",
      "Call 2 days later",
      "2 follow-ups",
    ]);
    expect(planSteps(["email"], { offer: "website_build", demoUrl: null, followUps: 0, samples: false }).map((s) => s.label)).toEqual(["Email"]);
    expect(planSteps(["call"], { offer: "ai_booking", followUps: 2, samples: true }).map((s) => s.label)).toEqual(["Call 2 days later"]);
  });

  const live = (over: Partial<StepRow> = {}): StepRow => ({ channels: ["email", "form", "call"], first_touch_at: null, call_due_at: null, form_state: "pending", call_state: "pending", outcome: null, ...over });
  it("held for its sample: everything waits for the site", () => {
    expect(liveSteps(live({ sample_state: "building" }), now, "UTC").map((s) => s.label)).toEqual(["Sample site building", "Email waits for the site", "Form waits for the site", "Call after first contact"]);
    expect(liveSteps(live({ sample_state: "failed" }), now, "UTC")[0]).toEqual({ label: "Sample site failed — held", tone: "held" });
  });
  it("running: email sent, follow-up day, form and call days", () => {
    const steps = liveSteps(
      live({
        sample_state: "built",
        first_touch_at: "2026-11-30T15:00:00Z",
        call_due_at: "2026-12-03T15:00:00Z",
        form_state: "sent",
        seq_status: "active",
        seq_step: 1,
        seq_max_step: 3,
        seq_next_step_at: "2026-12-07T15:00:00Z",
      }),
      now,
      "UTC",
    );
    expect(steps.map((s) => s.label)).toEqual(["Sample site ready", "Email sent", "Follow-up Mon", "Form sent", "Call Thu"]);
  });
  it("before day 0: the days it goes out", () => {
    const steps = liveSteps(live({ first_touch_at: "2026-12-02T15:00:00Z", call_due_at: "2026-12-04T15:00:00Z", seq_status: "active", seq_step: 0 }), now, "UTC");
    expect(steps.map((s) => s.label)).toEqual(["Email tomorrow", "Form tomorrow", "Call Fri"]);
  });
  it("a closed lead has no steps (its outcome says it)", () => {
    expect(liveSteps(live({ outcome: "win" }), now)).toEqual([]);
  });
});

describe("approveSummary: sample websites", () => {
  it("says how many samples are built first", () => {
    const rows = [row("A"), row("B", { demo_url: "https://b.pages.dev" }), row("C", { offer: "ai_booking" })];
    const picks = initialPicks(rows);
    const s = approveSummary(rows, picks, { followUps: 2, perDay: { emails: 10, forms: 10, calls: 5 }, samples: true }, (k) => k);
    expect(s.lines.some((l) => l.startsWith("1 sample website is built first"))).toBe(true);
    const off = approveSummary(rows, picks, { followUps: 2, perDay: { emails: 10, forms: 10, calls: 5 } }, (k) => k);
    expect(off.lines.some((l) => l.includes("sample website"))).toBe(false);
  });
});

describe("siteLabel (the plan's Website column)", () => {
  it("uses the AI website check when there is one", () => {
    expect(siteLabel("good_website", "has_website")).toBe("Good website");
    expect(siteLabel("old_website", "has_website")).toBe("Old website");
    expect(siteLabel("no_website", "has_website")).toBe("No website");
  });

  it("falls back to what the scrape found when the lead was never checked by AI (QA, 26 Nov 2026: all showed —)", () => {
    expect(siteLabel(null, "has_website")).toBe("Has a website (not checked by AI)");
    expect(siteLabel(null, "old_website")).toBe("Old website (not checked by AI)");
    expect(siteLabel(null, "no_website")).toBe("No website");
    expect(siteLabel(null, "liquidation")).toBe("—");
    expect(siteLabel(null, null)).toBe("—");
  });
});

describe("earlyControl (Pause / Resume while it searches or judges, 27 Nov 2026)", () => {
  it("searching or judging → Pause; paused before approval → Resume; otherwise the running controls (or none)", () => {
    expect(earlyControl({ status: "searching", approved_at: null, email_campaign_id: null })).toBe("pause");
    expect(earlyControl({ status: "planning", approved_at: null, email_campaign_id: null })).toBe("pause");
    expect(earlyControl({ status: "paused", approved_at: null, email_campaign_id: null })).toBe("resume");
    expect(earlyControl({ status: "paused", approved_at: "2026-11-27T10:00:00Z", email_campaign_id: "C1" })).toBeNull();
    for (const s of ["asking", "review", "running", "done", "cancelled", "failed"] as JobStatus[]) expect(earlyControl({ status: s, approved_at: null, email_campaign_id: null }), s).toBeNull();
  });
});

describe("switchChannel (choose how to contact them on the plan, Meny 27 Nov 2026)", () => {
  const original = {
    A: { approved: true, channels: ["email", "form", "call"] as ("email" | "form" | "call")[], offer: "seo" },
    B: { approved: true, channels: ["email"] as ("email" | "form" | "call")[], offer: "seo" },
  };
  it("off removes the channel from every row; on restores it only where the AI chose it", () => {
    const off = switchChannel(original, original, "call", false);
    expect(off.A.channels).toEqual(["email", "form"]);
    expect(off.B.channels).toEqual(["email"]);
    const back = switchChannel(off, original, "call", true);
    expect(back.A.channels).toEqual(["email", "form", "call"]);
    expect(back.B.channels).toEqual(["email"]);
  });
});

describe("the flow's step (30 Nov 2026)", () => {
  it("names the five steps", () => {
    expect(FLOW).toEqual(["Describe", "Set up", "Find & check", "Review", "Running"]);
  });
  it("puts each status on its step", () => {
    expect(stepOf(null)).toBe(0);
    expect(stepOf("asking")).toBe(1);
    expect(stepOf("searching")).toBe(2);
    expect(stepOf("planning")).toBe(2);
    expect(stepOf("review")).toBe(3);
    for (const s of ["running", "paused", "done"] as const) expect(stepOf(s)).toBe(4);
  });
  it("a mission that stopped early stays on the step it stopped at (QA AP13: Review and Running were ticked)", () => {
    expect(stepOf("failed")).toBe(2);
    expect(stepOf("cancelled")).toBe(2);
    expect(stepOf("cancelled", { planned: true })).toBe(3);
    expect(stepOf("cancelled", { planned: true, approved: true })).toBe(4);
    expect(stepOf("failed", { approved: true })).toBe(2);
  });
});

describe("select all / unselect all (30 Nov 2026)", () => {
  const offers = { allowed_offers: ["website_build", "seo"] };
  const rows = [
    { ...row("A"), ...offers },
    { ...row("B", { decision: "skip", approved: false, channels: [], offer: null }), ...offers },
    { ...row("C", { decision: "skip", approved: false, channels: [], allowed_channels: [], offer: null }), allowed_offers: [] },
  ];
  it("select all ticks every lead that can be contacted, with what it allows", () => {
    const p = selectAll(rows, initialPicks(rows), true);
    expect(p.A).toEqual({ approved: true, channels: ["email", "form", "call"], offer: "website_build" });
    expect(p.B).toEqual({ approved: true, channels: ["email", "form", "call"], offer: "website_build" });
    expect(p.C.approved).toBe(false);
  });
  it("unselect all unticks every lead and keeps its choices", () => {
    const p = selectAll(rows, initialPicks(rows), false);
    expect(p.A).toEqual({ approved: false, channels: ["email", "form", "call"], offer: "website_build" });
    expect(p.B.approved).toBe(false);
  });
  it("knows when everything that can be ticked is ticked", () => {
    expect(allSelected(rows, initialPicks(rows))).toBe(false);
    expect(allSelected(rows, selectAll(rows, initialPicks(rows), true))).toBe(true);
    expect(allSelected([rows[2]], initialPicks([rows[2]]))).toBe(false);
  });
});

describe("a row's offer and its email (30 Nov 2026)", () => {
  const base = { approved: true, channels: ["email", "form", "call"] as ("email" | "form" | "call")[], offer: "website_build" };
  it("picking a saved template keeps the offer, drops the call and forgets an edit", () => {
    const p = pickOffer({ ...base, email: { subject: "s", body: "b" } }, "saved:11111111-2222-3333-4444-555555555555");
    expect(p).toEqual({ approved: true, channels: ["email", "form"], offer: "website_build", emailKey: "saved:11111111-2222-3333-4444-555555555555", email: null });
  });
  it("picking a ready-made offer sets it and clears the template and the edit", () => {
    const p = pickOffer({ ...base, emailKey: "saved:x", email: { subject: "s", body: "b" } }, "seo");
    expect(p).toEqual({ approved: true, channels: ["email", "form", "call"], offer: "seo", emailKey: null, email: null });
  });
  it("Approve sends the template and the edited email only when there is one", () => {
    const rows = [row("A"), row("B"), row("C")];
    const picks = {
      A: { ...base },
      B: { ...base, emailKey: "saved:x" },
      C: { ...base, email: { subject: "Hello", body: "Text" } },
    };
    const out = approvePayload(rows, picks);
    expect(out[0]).toEqual({ leadId: "A", approved: true, channels: ["email", "form", "call"], offer: "website_build" });
    expect(out[1]).toMatchObject({ leadId: "B", emailKey: "saved:x" });
    expect(out[2]).toMatchObject({ leadId: "C", email: { subject: "Hello", body: "Text" } });
    expect("email" in out[1]).toBe(false);
  });
});

describe("ticking a row keeps what was chosen for it (review fix, 30 Nov 2026)", () => {
  const r = { ...row("A"), allowed_offers: ["website_build", "seo"] };
  const mine = { approved: true, channels: ["email"] as ("email" | "form" | "call")[], offer: "seo", emailKey: "saved:x", email: { subject: "S", body: "B" } };
  it("unticking and ticking again keeps the edited email, the template, the offer and the channels", () => {
    const off = tickRow(mine, r, false);
    expect(off).toEqual({ ...mine, approved: false });
    expect(tickRow(off, r, true)).toEqual(mine);
  });
  it("a skipped lead ticked in starts with everything it allows", () => {
    expect(tickRow({ approved: false, channels: [], offer: null }, r, true)).toEqual({ approved: true, channels: ["email", "form", "call"], offer: "website_build" });
  });
});

describe("the summary shown before Approve (30 Nov 2026)", () => {
  const rows = [
    { ...row("A"), business_name: "A" },
    { ...row("B", { offer: "seo" }), business_name: "B" },
    { ...row("C", { decision: "skip", approved: false, channels: [], offer: null }), business_name: "C" },
  ];
  const picks = {
    A: { approved: true, channels: ["email", "form", "call"] as ("email" | "form" | "call")[], offer: "website_build", email: { subject: "s", body: "b" } },
    B: { approved: true, channels: ["email"] as ("email" | "form" | "call")[], offer: "seo" },
    C: { approved: false, channels: [] as ("email" | "form" | "call")[], offer: null },
  };
  const label = (k: string) => ({ website_build: "New website", seo: "SEO" })[k] ?? k;
  it("says who is contacted, how, with which offers, and what was left out", () => {
    const s = approveSummary(rows, picks, { followUps: 2, perDay: { emails: 10, forms: 10, calls: 5 } }, label);
    expect(s.title).toBe("Contact 2 leads?");
    expect(s.lines).toEqual([
      "2 emails, 1 contact form, 1 AI call (2 days after the first contact).",
      "Offers: New website (1), SEO (1).",
      "1 email was edited by you and is sent as you left it.",
      "2 follow-up emails if they don't reply (day 4 and 8).",
      "Up to 10 emails, 10 contact forms and 5 calls a day; everything stops for a lead as soon as they reply.",
      "1 lead is left out.",
    ]);
  });
  it("leaves out the lines that don't apply", () => {
    const s = approveSummary([rows[1]], { B: picks.B }, { followUps: 0, perDay: { emails: 10, forms: 10, calls: 5 } }, label);
    expect(s.title).toBe("Contact 1 lead?");
    expect(s.lines).toEqual([
      "1 email.",
      "Offers: SEO (1).",
      "No follow-up emails.",
      "Up to 10 emails, 10 contact forms and 5 calls a day; everything stops for a lead as soon as they reply.",
    ]);
  });
});
