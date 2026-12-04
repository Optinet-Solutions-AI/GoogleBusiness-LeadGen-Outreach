/**
 * leads/lead-tags.test.ts — the three labels on a lead row: the gap, how to reach them, and why this lead.
 *
 * Inputs:  sample leads
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { gapTag, leadTags, nextStep, reachTag, whyLine, type NextLead, type TagLead } from "./lead-tags";

const lead = (over: Partial<TagLead> = {}): TagLead => ({
  rating: 4.8,
  review_count: 52,
  email: null,
  verification_status: null,
  phone: "+1 512 555 0100",
  website_url: null,
  website_kind: null,
  has_website: false,
  contact_page_url: null,
  social_page: null,
  signal_type: null,
  verdict: null,
  has_booking: null,
  site_reason: null,
  ...over,
});

describe("gapTag", () => {
  it("no website: from the AI check, or with no real website when it hasn't run", () => {
    expect(gapTag(lead({ verdict: "no_website" }))).toEqual({ key: "no_website", label: "No website" });
    expect(gapTag(lead({ has_website: false }))).toEqual({ key: "no_website", label: "No website" });
    // A Facebook page is not a website.
    expect(gapTag(lead({ has_website: true, website_url: "https://facebook.com/joes", website_kind: "facebook" }))).toEqual({ key: "no_website", label: "No website" });
  });
  it("old website, and a good website with no online booking", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "old_website" }))).toEqual({ key: "old_website", label: "Old website" });
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: false }))).toEqual({ key: "no_booking", label: "No online booking" });
  });
  it("a good website with booking: the rating gap if there is one, else none", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: true, rating: 3.6, review_count: 25 }))).toEqual({ key: "low_rating", label: "Low rating" });
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: true }))).toBeNull();
  });
  it("a website not checked yet: nothing claimed", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com" }))).toBeNull();
  });
  it("low rating needs 10+ reviews (3 bad reviews say little)", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://x.com", verdict: "good_website", has_booking: true, rating: 3.2, review_count: 4 }))).toBeNull();
  });
  it("leads from other sources say what they are", () => {
    expect(gapTag(lead({ signal_type: "review_site" }))).toEqual({ key: "low_rating", label: "Low rating" });
    expect(gapTag(lead({ signal_type: "closure" }))).toEqual({ key: "closing", label: "Closing down" });
    expect(gapTag(lead({ signal_type: "bankruptcy" }))).toEqual({ key: "closing", label: "Closing down" });
    expect(gapTag(lead({ signal_type: "exhibitor" }))).toEqual({ key: "exhibitor", label: "Exhibitor" });
  });
});

describe("reachTag", () => {
  it("an email that passed the checks is ready; one not checked yet says so", () => {
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: "valid" }))).toEqual({ key: "email", label: "Email ready" });
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: "likely" }))).toEqual({ key: "email", label: "Email ready" });
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: "catch-all" }))).toEqual({ key: "email", label: "Email ready" });
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: null }))).toEqual({ key: "email_unchecked", label: "Email not checked" });
  });
  it("no usable email: their own contact form, then phone, then Facebook / Instagram", () => {
    expect(reachTag(lead({ email: "bad@x", verification_status: "invalid", has_website: true, website_url: "https://joes.com" }))).toEqual({ key: "form", label: "Contact form" });
    expect(reachTag(lead({ contact_page_url: "https://joes.com/contact" }))).toEqual({ key: "form", label: "Contact form" });
    expect(reachTag(lead())).toEqual({ key: "phone", label: "Phone only" });
    expect(reachTag(lead({ phone: null, social_page: "Facebook" }))).toEqual({ key: "social", label: "Facebook only" });
    expect(reachTag(lead({ phone: null }))).toEqual({ key: "none", label: "No way to reach" });
  });
  it("a social page as the website is not a contact form", () => {
    expect(reachTag(lead({ phone: null, has_website: true, website_url: "https://instagram.com/joes", website_kind: "instagram", social_page: "Instagram" }))).toEqual({ key: "social", label: "Instagram only" });
  });
});

describe("whyLine", () => {
  it("no website: their reviews", () => {
    expect(whyLine(lead({ verdict: "no_website" }))).toBe("No website · 52 reviews at 4.8★");
    expect(whyLine(lead({ verdict: "no_website", review_count: 1, rating: 5 }))).toBe("No website · 1 review at 5.0★");
    expect(whyLine(lead({ verdict: "no_website", review_count: 0, rating: null }))).toBe("No website · no Google reviews yet");
  });
  it("old website: the check's first finding, then reviews", () => {
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "old_website", site_reason: "No mobile layout" }))).toBe("No mobile layout · 52 reviews at 4.8★");
  });
  it("a long finding is shortened", () => {
    const w = whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "old_website", site_reason: "The site still uses a 2014 template with tables for layout and no phone version at all" }));
    expect(w.length).toBeLessThanOrEqual(90);
    expect(w).toContain("…");
  });
  it("good website without booking, and low rating", () => {
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: false }))).toBe("Good website, no online booking · 52 reviews at 4.8★");
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: true, rating: 3.6, review_count: 25 }))).toBe("Rated 3.6★ over 25 reviews");
  });
  it("nothing to say: empty", () => {
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", rating: null, review_count: null }))).toBe("");
  });
});

describe("leadTags", () => {
  it("all three at once", () => {
    expect(leadTags(lead({ verdict: "no_website", email: "joe@joes.com", verification_status: "valid" }))).toEqual({
      gap: { key: "no_website", label: "No website" },
      reach: { key: "email", label: "Email ready" },
      why: "No website · 52 reviews at 4.8★",
    });
  });
});

describe("nextStep (what happens next)", () => {
  const NOW = new Date("2026-12-01T12:00:00Z");
  const base = {
    stage: "enriched", lifecycle_stage: null, inbox_status: null, reply_category: null, call_status: null,
    seq_status: null, seq_next_step_at: null, next_follow_up_at: null, emails: 0, last_email_at: null, form: null,
  } as NextLead;
  const n = (over: Partial<NextLead>) => nextStep({ ...base, ...over }, NOW);

  it("nobody contacted them yet", () => {
    expect(n({})).toEqual({ key: "not_contacted", label: "Not contacted" });
  });
  it("emailed, a form sent, or called: says what and when", () => {
    expect(n({ emails: 1, last_email_at: "2026-11-28T10:00:00Z" })).toEqual({ key: "contacted", label: "Emailed 28 Nov" });
    expect(n({ form: { status: "sent", at: "2026-11-29T10:00:00Z" } })).toEqual({ key: "contacted", label: "Form sent 29 Nov" });
    expect(n({ call_status: "no_answer" })).toEqual({ key: "contacted", label: "Called, no answer" });
    expect(n({ call_status: "completed" })).toEqual({ key: "contacted", label: "Called" });
  });
  it("a follow-up planned: its day; due or overdue: Follow-up due", () => {
    expect(n({ emails: 1, last_email_at: "2026-11-28T10:00:00Z", seq_status: "active", seq_next_step_at: "2026-12-03T09:00:00Z" })).toEqual({ key: "follow_up", label: "Follow-up 3 Dec" });
    expect(n({ emails: 1, last_email_at: "2026-11-28T10:00:00Z", seq_status: "active", seq_next_step_at: "2026-12-01T09:00:00Z" })).toEqual({ key: "due", label: "Follow-up due" });
    // A date set by hand on the CRM board.
    expect(n({ emails: 1, last_email_at: "2026-11-28T10:00:00Z", next_follow_up_at: "2026-11-30T09:00:00Z" })).toEqual({ key: "due", label: "Follow-up due" });
  });
  it("they answered: replied, or interested, comes before any follow-up", () => {
    expect(n({ emails: 2, inbox_status: "needs_reply", seq_status: "active", seq_next_step_at: "2026-11-30T09:00:00Z" })).toEqual({ key: "replied", label: "Replied: answer them" });
    expect(n({ stage: "replied", reply_category: "interested" })).toEqual({ key: "replied", label: "Interested: answer them" });
    expect(n({ stage: "replied", reply_category: "question" })).toEqual({ key: "replied", label: "Asked a question" });
    expect(n({ call_status: "qualified" })).toEqual({ key: "replied", label: "Interested on the call: call back" });
  });
  it("a declined call closes the lead; a voicemail, a wrong number or a message sent by hand still count as contacted", () => {
    expect(n({ stage: "outreached", call_status: "not_interested" })).toEqual({ key: "closed", label: "Said no on the call" });
    expect(n({ stage: "outreached", call_status: "voicemail" })).toEqual({ key: "contacted", label: "Called, voicemail" });
    expect(n({ stage: "outreached", call_status: "bad_number" })).toEqual({ key: "contacted", label: "Called, wrong number" });
    expect(n({ stage: "outreached" })).toEqual({ key: "contacted", label: "Contacted" });
  });
  it("a later yes beats an old no on the call", () => {
    expect(n({ stage: "meeting_booked", call_status: "not_interested" })).toEqual({ key: "meeting", label: "Meeting booked" });
    expect(n({ stage: "closed_won", call_status: "not_interested" })).toEqual({ key: "won", label: "Won" });
    expect(n({ stage: "replied", inbox_status: "needs_reply", reply_category: "interested", call_status: "not_interested" })).toEqual({ key: "replied", label: "Interested: answer them" });
    expect(n({ stage: "outreached", call_status: "not_interested" })).toEqual({ key: "closed", label: "Said no on the call" });
  });
  it("an answered reply that isn't waiting any more is not shouted about", () => {
    expect(n({ stage: "replied", inbox_status: "done", reply_category: "interested" })).toEqual({ key: "replied", label: "Replied" });
  });
  it("meetings and the end of the road", () => {
    expect(n({ stage: "meeting_booked" })).toEqual({ key: "meeting", label: "Meeting booked" });
    expect(n({ stage: "meeting_done" })).toEqual({ key: "meeting", label: "Meeting done" });
    expect(n({ stage: "closed_won" })).toEqual({ key: "won", label: "Won" });
    expect(n({ stage: "closed_lost" })).toEqual({ key: "closed", label: "Lost" });
    expect(n({ stage: "dead" })).toEqual({ key: "closed", label: "Closed" });
  });
  it("opted out or not interested wins over everything else: never contacted again", () => {
    expect(n({ lifecycle_stage: "unsubscribed", seq_status: "active", seq_next_step_at: "2026-11-30T09:00:00Z" })).toEqual({ key: "closed", label: "Opted out" });
    expect(n({ lifecycle_stage: "dnc" })).toEqual({ key: "closed", label: "Opted out" });
    expect(n({ reply_category: "not_interested", stage: "replied" })).toEqual({ key: "closed", label: "Not interested" });
    expect(n({ reply_category: "stop", stage: "replied" })).toEqual({ key: "closed", label: "Opted out" });
    expect(n({ reply_category: "not_now", stage: "replied" })).toEqual({ key: "replied", label: "Not now: try later" });
  });
});
