import { describe, expect, it } from "vitest";
import { SCORE_INSTRUCTIONS, SCORE_NOT_READY_TEXT, noVerdictReview, websiteCheckFailed, WAIT_TEXT, scoreReady, bandLabel, bandOf, byScoreDesc, factsFromLead, parseScore, scoreInput, scoreWait, scrubContacts, type ScoreLead } from "./lead-score";

const LEAD: ScoreLead = {
  id: "L1", business_name: "A", category: "Plumber", address: "1 Main St, Austin, TX", country_code: "us", rating: 4.6, review_count: 30,
  email: "joe@joes.com", verification_status: "valid", phone: "+1 512 555 0100", contact_page_url: null, contact_owner_name: "Joe",
  website_url: "https://joes.com", website_review: null, ai_profile: { summary: "Family business", emails: ["joe@joes.com"], email_scope: { "joe@joes.com": "own" } },
  signal_type: null, signal_meta: null, call_segment: "has_website", has_website: true, website_kind: null, needs_improvement: false, primary_offer: null,
};
const BASE: ScoreLead = {
  id: "L", business_name: "B", category: null, address: null, country_code: null, rating: null, review_count: null, phone: null,
  email: null, verification_status: null, contact_page_url: null, contact_owner_name: null, website_url: null, website_review: null, ai_profile: null,
  signal_type: null, signal_meta: null, call_segment: null, has_website: false, website_kind: null, needs_improvement: null, primary_offer: null,
};

describe("bandOf", () => {
  it("70+ hot, 40–69 warm, under 40 cold", () => {
    expect([bandOf(100), bandOf(70), bandOf(69), bandOf(40), bandOf(39), bandOf(0)]).toEqual(["hot", "hot", "warm", "warm", "cold", "cold"]);
  });
});

describe("parseScore", () => {
  const meta = { model: "m", usd: 0.004, scored_at: "2026-11-27T10:00:00Z" };
  it("keeps a good answer, rounds and adds the band", () => {
    expect(parseScore({ score: 82.4, reasons: ["No website", "4.8★ from 120 reviews"], holding_back: "No email found" }, meta)).toEqual({
      score: 82, band: "hot", reasons: ["No website", "4.8★ from 120 reviews"], holding_back: "No email found", ...meta,
    });
  });
  it("clamps to 0–100 and keeps at most 3 non-empty reasons", () => {
    const s = parseScore({ score: 140, reasons: ["a", "", "b", "c", "d"], holding_back: "" }, meta)!;
    expect(s.score).toBe(100);
    expect(s.reasons).toEqual(["a", "b", "c"]);
  });
  it("rejects junk", () => {
    expect(parseScore(null, meta)).toBeNull();
    expect(parseScore({ score: "high", reasons: [], holding_back: "" }, meta)).toBeNull();
    expect(parseScore({ score: NaN, reasons: ["a"], holding_back: "" }, meta)).toBeNull();
    expect(parseScore({ score: 50, reasons: [], holding_back: "x" }, meta)).toBeNull(); // no reason = not evidence-based
  });
});

describe("scoreInput", () => {
  it("never contains an email address or phone number, says unknown facts plainly", () => {
    const text = scoreInput({
      business_name: "Joe's Plumbing", category: null, place: null, rating: null, review_count: null, segment: "no_website",
      offer_label: "Build a website", website: "not checked", research: null, signal: null, email: "none", has_phone: true, has_contact_page: false, owner_known: false,
    });
    expect(text).toContain("Joe's Plumbing");
    expect(text).toMatch(/Google rating: unknown/);
    expect(text).toMatch(/Offer we would pitch: Build a website/);
    expect(text).not.toMatch(/@|\+?\d[\d\s-]{7,}/);
  });
  it("the whole lead goes in without its email or phone", () => {
    const text = scoreInput(factsFromLead(LEAD));
    expect(text).not.toContain("joe@joes.com");
    expect(text).not.toContain("555");
  });
});

describe("factsFromLead", () => {
  it("turns contact data into yes/no facts only", () => {
    const f = factsFromLead(LEAD);
    expect(f.email).toBe("own_verified");
    expect(f.has_phone).toBe(true);
    expect(f.owner_known).toBe(true);
    expect(JSON.stringify(f)).not.toContain("joe@joes.com");
    expect(JSON.stringify(f)).not.toContain("555");
  });
  it("head-office inbox and bad address are told apart", () => {
    expect(factsFromLead({ ...BASE, email: "info@hq.com", verification_status: "likely", ai_profile: { emails: ["info@hq.com"], email_scope: { "info@hq.com": "head_office" } } }).email).toBe("head_office");
    expect(factsFromLead({ ...BASE, email: "x@y.com", verification_status: "invalid" }).email).toBe("bad");
    expect(factsFromLead({ ...BASE, email: "x@y.com", verification_status: null }).email).toBe("own_unchecked");
    expect(factsFromLead(BASE).email).toBe("none");
  });
});

describe("scoreWait + byScoreDesc", () => {
  it("2-minute cooldown", () => {
    const now = new Date("2026-11-27T10:02:00Z");
    expect(scoreWait("2026-11-27T10:01:00Z", now)).toBe(60);
    expect(scoreWait("2026-11-27T09:59:00Z", now)).toBe(0);
    expect(scoreWait(null, now)).toBe(0);
  });
  it("high scores first, unscored last", () => {
    const rows: { lead_score?: number | null }[] = [{ lead_score: null }, { lead_score: 40 }, { lead_score: 90 }, {}];
    expect(rows.sort(byScoreDesc).map((r) => r.lead_score ?? null)).toEqual([90, 40, null, null]);
  });
});

describe("bandLabel", () => {
  it("says the band in words", () => {
    expect([bandLabel("hot"), bandLabel("warm"), bandLabel("cold")]).toEqual(["Hot", "Warm", "Cold"]);
  });
});

describe("byScoreDesc stability", () => {
  it("keeps the original order for ties and unscored", () => {
    const rows = [{ id: "a", lead_score: null }, { id: "b", lead_score: 50 }, { id: "c", lead_score: null }, { id: "d", lead_score: 50 }];
    expect([...rows].sort(byScoreDesc).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("free text never carries contact data (final review)", () => {
  it("scrubs emails and phone numbers from research, website and signal text", () => {
    const f = factsFromLead({
      ...LEAD,
      ai_profile: { summary: "Call (512) 555-0199 or write info@joes.com; owner Joe. Open since 1998, 24/7.", emails: [] },
      website_review: { verdict: "old_website", score: 40, summary: "Footer shows +1 512 555 0100 and sales@joes.com", reasons: ["Phone 512.555.0100 only"] },
    });
    const text = scoreInput(f);
    expect(text).not.toMatch(/555|@/);
    expect(text).toContain("owner Joe");
    expect(text).toContain("1998");
  });
});

describe("scrubContacts keeps dates and years", () => {
  it("dates and year ranges are not phone numbers", () => {
    expect(scrubContacts("Notice dated 2026-11-27, open 1998-2024, call 512-555-0199")).toBe("Notice dated 2026-11-27, open 1998-2024, call [phone]");
  });
});

describe("small fixes (27 Nov 2026)", () => {
  it("the AI gets the town and country, not the street address", () => {
    const f = factsFromLead({ ...BASE, address: "123 Main St, Austin, TX 78701, USA" });
    expect(f.place).toBe("Austin, TX 78701, USA");
    expect(factsFromLead({ ...BASE, address: "Austin, TX" }).place).toBe("Austin, TX");
  });
});

describe("address trimming (review fix)", () => {
  it("keeps a 3-part address whole and the last three parts of a longer one", () => {
    expect(factsFromLead({ ...BASE, address: "Austin, TX 78701, USA" }).place).toBe("Austin, TX 78701, USA");
    expect(factsFromLead({ ...BASE, address: "Suite 4, 123 Main St, Austin, TX, USA" }).place).toBe("Austin, TX, USA");
  });
});

describe("scoreReady (no score for a website the AI hasn't checked, Meny 27 Nov 2026)", () => {
  it("a lead with no real website is ready; a real website needs the AI check's verdict", () => {
    expect(scoreReady({ website_kind: "facebook", website_url: "https://facebook.com/x", website_review: null })).toEqual({ ready: true });
    expect(scoreReady({ website_kind: "real", website_url: null, website_review: null })).toEqual({ ready: true });
    expect(scoreReady({ website_kind: "real", website_url: "https://joes.com", website_review: { verdict: "old_website" } })).toEqual({ ready: true });
    expect(scoreReady({ website_kind: "real", website_url: "https://joes.com", website_review: { error: "Their website didn't load" } })).toEqual({ ready: false, why: "failed" });
    expect(scoreReady({ website_kind: "real", website_url: "https://joes.com", website_review: null })).toEqual({ ready: false, why: "check" });
  });
  it("what the lists say instead of a number", () => {
    expect(WAIT_TEXT).toEqual({ check: "Waiting for the website check", failed: "Website check failed — Check website again", off: "Website not checked" });
  });
});

describe("Score again before the website check (29 Nov 2026)", () => {
  it("is refused with a plain reason", () => {
    expect(SCORE_NOT_READY_TEXT).toBe("Check the website first: the score needs the website check.");
  });
});

describe("factual reasons (Meny 27 Nov 2026: 'what call volume?')", () => {
  it("the score's instructions forbid guesses", () => {
    expect(SCORE_INSTRUCTIONS).toContain("Never guess what isn't in the facts (call volume, missed calls, revenue, staff, how busy they are).");
  });
});

describe("review fixes (29 Nov 2026)", () => {
  it("closing / exhibitor / review-site leads never get a website check, so they're always ready to score", () => {
    expect(scoreReady({ website_kind: "real", website_url: "https://acme.com", website_review: null, signal_type: "closure" })).toEqual({ ready: true });
    expect(scoreReady({ website_kind: "real", website_url: "https://acme.com", website_review: null, signal_type: "exhibitor" })).toEqual({ ready: true });
  });
  it("a check that never got a verdict is saved as failed, so the lead says so instead of waiting forever", () => {
    const r = websiteCheckFailed("didnt_load", "2026-11-29T10:00:00Z");
    expect(r).toEqual({ error: "Their website didn't load (or the AI check failed), so it couldn't be checked. Check website again.", checked_at: "2026-11-29T10:00:00Z" });
    expect(scoreReady({ website_kind: "real", website_url: "https://joes.com", website_review: r })).toEqual({ ready: false, why: "failed" });
    expect(websiteCheckFailed("not_run", "2026-11-29T10:00:00Z").error).toBe("The AI website check didn't run this time (its limit was reached or the AI was unavailable). Check website again.");
  });
});

describe("English only (29 Nov 2026)", () => {
  it("the score writes in English", () => expect(SCORE_INSTRUCTIONS).toContain("Write everything in English."));
});

describe("a website check the batch didn't choose (review fix, 30 Nov 2026)", () => {
  const at = "2026-11-30T10:00:00.000Z";
  it("is saved as 'not checked', never as a failure", () => {
    expect(noVerdictReview({ off: true, dead: false, tried: false }, at)).toEqual({ skipped: "not_chosen", checked_at: at });
    expect("error" in noVerdictReview({ off: true, dead: false, tried: false }, at)).toBe(false);
  });
  it("a check that was chosen and didn't finish is still a failed check", () => {
    expect(noVerdictReview({ off: false, dead: false, tried: false }, at)).toEqual(websiteCheckFailed("not_run", at));
    expect(noVerdictReview({ off: false, dead: true, tried: false }, at)).toEqual(websiteCheckFailed("didnt_load", at));
    expect(noVerdictReview({ off: false, dead: false, tried: true }, at)).toEqual(websiteCheckFailed("didnt_load", at));
  });
  it("the lists then say the website wasn't checked", () => {
    const l = { website_kind: "real", website_url: "https://a.com", website_review: { skipped: "not_chosen" } };
    expect(scoreReady(l)).toEqual({ ready: false, why: "off" });
    expect(WAIT_TEXT.off).toBe("Website not checked");
    expect(scoreReady({ ...l, website_review: { error: "x" } })).toEqual({ ready: false, why: "failed" });
    expect(scoreReady({ ...l, website_review: null })).toEqual({ ready: false, why: "check" });
  });
});

describe("what the score is told about the website (30 Nov 2026)", () => {
  const noCheck = { ...LEAD, website_review: null };
  it("a business with only a Facebook page has no website of its own", () => {
    const f = factsFromLead({ ...noCheck, website_kind: "facebook", website_url: "https://facebook.com/joes", has_website: false });
    expect(f.website).toBe("no website of its own (only a Facebook page)");
    expect(f.website).not.toMatch(/not checked/);
  });
  it("another kind of page that isn't its own site reads the same way", () => {
    expect(factsFromLead({ ...noCheck, website_kind: "instagram", website_url: "https://instagram.com/joes", has_website: false }).website).toBe("no website of its own (only an Instagram page)");
    expect(factsFromLead({ ...noCheck, website_kind: "directory", website_url: "https://yelp.com/joes", has_website: false }).website).toBe("no website of its own (only a listing page)");
  });
  it("no website at all, and a real website the AI hasn't looked at", () => {
    expect(factsFromLead({ ...noCheck, website_kind: "none", website_url: null, has_website: false }).website).toBe("no website");
    expect(factsFromLead({ ...noCheck, website_kind: "real", website_url: "https://joes.com", has_website: true }).website).toBe("has its own website (not looked at by the AI)");
  });
  it("the AI is given the situation in plain words, never our word 'segment'", () => {
    const text = scoreInput(factsFromLead({ ...noCheck, website_kind: "none", website_url: null, has_website: false, call_segment: "no_website" }));
    expect(text).not.toMatch(/segment/i);
    expect(text).toContain("Their situation: has no website");
  });
  it("the instructions ask for plain words and forbid our internal ones", () => {
    expect(SCORE_INSTRUCTIONS).toMatch(/plain words/);
    expect(SCORE_INSTRUCTIONS).toMatch(/segment/);
    expect(SCORE_INSTRUCTIONS).toMatch(/Never give "wasn't checked"/);
  });
});
