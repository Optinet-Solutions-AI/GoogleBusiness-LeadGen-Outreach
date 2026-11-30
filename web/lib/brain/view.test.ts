import { describe, expect, it } from "vitest";
import { FLOW, stepOf, selectAll, allSelected, pickOffer, tickRow, approveSummary, approvePayload, earlyControl, switchChannel, inLogs, initialPicks, planTotals, progressOf, siteLabel, spendText, statusText, type ViewJob, type ViewRow } from "./view";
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
    expect(p).toEqual({ leads: 4, open: 2, wins: 1, stopped: 1, formsSent: 2, needsPerson: 1, callsQueued: 1 });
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

describe("inLogs", () => {
  it("a stopped job, or one cancelled before approval, sent nothing: not in the Logs", () => {
    expect(inLogs({ status: "failed", approved_at: null })).toBe(false);
    expect(inLogs({ status: "cancelled", approved_at: null })).toBe(false);
  });
  it("a job cancelled after it started sending stays, and so does every other job", () => {
    expect(inLogs({ status: "cancelled", approved_at: "2026-11-27T10:00:00Z" })).toBe(true);
    for (const s of ["asking", "searching", "planning", "review", "running", "paused", "done"] as JobStatus[]) expect(inLogs({ status: s, approved_at: null }), s).toBe(true);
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
