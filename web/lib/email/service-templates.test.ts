/**
 * service-templates.test.ts — the ready-made emails behind the Send email window's service list.
 *
 * Inputs:  sample leads
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { SERVICES, serviceEmail, defaultService, replySubject, isServiceKey, greetingLine, swapGreeting, followUpSubject, askFirstKey, readServiceKey, serviceKeyLabel, startingFollowUps, type ServiceKey, defaultServiceFor } from "./service-templates";
import { spamCheck } from "./spam-check";
import { textToHtml } from "./plain-text";

const LEAD = {
  businessName: "Joe's Plumbing",
  ownerName: "Dana Smith",
  city: "Austin, TX",
  category: "Plumber",
  senderName: "Sam Cole",
};

describe("Google Maps optimization (1 Dec 2026)", () => {
  it("is an offer with its own email about their Google Maps listing", () => {
    expect(isServiceKey("google_maps")).toBe(true);
    expect(SERVICES.some((s) => s.key === "google_maps")).toBe(true);
    const e = serviceEmail("google_maps", LEAD);
    expect(e.subject).toContain("Joe's Plumbing");
    expect(e.body).toContain("Google Maps");
    expect(e.body).toContain("a plumber in Austin");
    expect(e.followUps.length).toBe(3);
    expect(spamCheck(e.subject, textToHtml(e.body)).level).toBe("low");
  });
  it("names their Google reviews only when we know them", () => {
    const opening = { kind: "google_reviews" as const, text: "12 reviews on Google (4.6★)", label: "12 Google reviews (4.6★)", checkedAt: null };
    expect(serviceEmail("google_maps", { ...LEAD, opening }).body).toContain("You have 12 reviews on Google (4.6★)");
    expect(serviceEmail("google_maps", LEAD).body).not.toMatch(/reviews on Google/);
  });
});

describe("Direct booking website (2 Dec 2026)", () => {
  it("is an offer with its own email for a place found on Booking.com", () => {
    expect(isServiceKey("direct_booking")).toBe(true);
    const e = serviceEmail("direct_booking", { ...LEAD, businessName: "Maple Leaf B&B", category: "bed and breakfast" });
    expect(e.subject).toBe("Direct bookings for Maple Leaf B&B");
    expect(e.body).toContain("Booking.com");
    expect(e.body).toContain("book you directly");
    expect(e.followUps.length).toBe(3);
    expect(spamCheck(e.subject, textToHtml(e.body)).level).toBe("low");
  });
  it("is the default offer for a Booking.com place, never for other leads or special segments", () => {
    expect(defaultServiceFor("no_website", "booking:3371308")).toBe("direct_booking");
    expect(defaultServiceFor("has_website", "booking:3371308")).toBe("direct_booking");
    expect(defaultServiceFor("no_website", "yelp:/biz/x")).toBe("website_build");
    expect(defaultServiceFor("has_website", null)).toBe("ai_receptionist");
    expect(defaultServiceFor("reputation", "booking:1")).toBe("reputation_mgmt");
  });
});

describe("serviceEmail", () => {
  it("fills every service with the lead's details, signed by the sender", () => {
    for (const { key } of SERVICES.filter((s) => s.key !== "custom")) {
      const e = serviceEmail(key, LEAD);
      expect(e.subject, key).not.toBe("");
      // No name by default, even when we know the owner (Meny, 25 Nov 2026).
      expect(e.body, key).toMatch(/^Hi there,/);
      expect(e.body, key).toMatch(/Best regards,\nSam$|won't email again\.$/);
      // Every follow-up closes the same way.
      expect(e.followUps.every((f) => /Best regards,\nSam$/.test(f)), key).toBe(true);
      expect(e.followUps.every((f) => f.startsWith("Hi there,")), key).toBe(true);
      // No leftover placeholders or spintax.
      expect(`${e.subject}${e.body}${e.followUps.join("")}`, key).not.toMatch(/[{}]|undefined|null/);
    }
  });

  it("greets the business's team, or the contact by first name, when picked in the window", () => {
    const team = serviceEmail("seo", { ...LEAD, greeting: "business" });
    expect(team.body.startsWith("Hey Joe's Plumbing team,")).toBe(true);
    expect(team.followUps.every((f) => f.startsWith("Hey Joe's Plumbing team,"))).toBe(true);
    expect(serviceEmail("seo", { ...LEAD, greeting: "contact" }).body.startsWith("Hi Dana,")).toBe(true);
    // Contact picked but no name known → no name.
    expect(serviceEmail("seo", { businessName: "Acme", greeting: "contact" }).body.startsWith("Hi there,")).toBe(true);
  });

  it("greets 'there' and signs plainly when we know no names", () => {
    const e = serviceEmail("seo", { businessName: "Acme" });
    expect(e.body.startsWith("Hi there,")).toBe(true);
    expect(e.body.endsWith("Best regards")).toBe(true);
  });

  it("links the demo when there is one, and offers a free sample when there isn't", () => {
    const withDemo = serviceEmail("website_build", { ...LEAD, demoUrl: "https://joes.pages.dev" });
    expect(withDemo.body).toContain("https://joes.pages.dev");
    expect(withDemo.followUps[0]).toContain("https://joes.pages.dev");
    const noDemo = serviceEmail("website_build", LEAD);
    expect(noDemo.body).not.toContain("http");
    expect(noDemo.body).toContain("make you a sample first, on us");
  });

  it("names the trade show and stand for exhibitors", () => {
    const e = serviceEmail("booth_build", { businessName: "Acme", eventName: "ICE London", booth: "N4-210" });
    expect(e.subject).toBe("Your stand at ICE London");
    expect(e.body).toContain("at ICE London (stand N4-210)");
  });

  it("uses the city before the comma and the niche in lower case", () => {
    expect(serviceEmail("seo", LEAD).body).toContain("a plumber in Austin.");
  });

  it("keeps every ready-made email and follow-up low on spam-filter risk, with or without a demo", () => {
    for (const demoUrl of ["https://joes.pages.dev", null]) {
      for (const { key } of SERVICES) {
        const e = serviceEmail(key, { ...LEAD, demoUrl });
        expect(spamCheck(e.subject || "Hello", textToHtml(e.body)).level, key).toBe("low");
        for (const f of e.followUps) expect(spamCheck(replySubject(e.subject || "Hello"), textToHtml(f)).level, `${key} follow-up`).toBe("low");
      }
    }
  });

  it("gives 'Write my own' an empty subject and a body to type into", () => {
    const e = serviceEmail("custom", LEAD);
    expect(e.subject).toBe("");
    expect(e.body).toBe("Hi there,\n\n\n\nBest regards,\nSam");
  });
});

describe("defaultService", () => {
  it.each([
    ["no_website", "website_build"],
    ["old_website", "website_redesign"],
    ["has_website", "ai_receptionist"],
    ["liquidation", "buy_inventory"],
    ["exhibitor", "booth_build"],
    [null, "custom"],
  ] as [string | null, ServiceKey][])("%s → %s", (segment, key) => {
    expect(defaultService(segment)).toBe(key);
  });
});

describe("helpers", () => {
  it("threads follow-ups as replies without stacking Re:", () => {
    expect(replySubject("A website for Joe's")).toBe("Re: A website for Joe's");
    expect(replySubject("RE: hello")).toBe("RE: hello");
  });
  it("recognises service keys", () => {
    expect(isServiceKey("seo")).toBe(true);
    expect(isServiceKey("voice_agent")).toBe(false);
  });
});

describe("reputation management (review-site leads)", () => {
  const lead = { businessName: "Acme Diner", platform: "TripAdvisor", rating: 2.4, reviewCount: 38, senderName: "Ethan Cole" };
  it("is offered and is the default for the reputation segment", () => {
    expect(SERVICES.some((s) => s.key === "reputation_mgmt")).toBe(true);
    expect(defaultService("reputation")).toBe("reputation_mgmt");
  });
  it("names the site, the rating and the review count, with no spam words", () => {
    const e = serviceEmail("reputation_mgmt", lead);
    expect(e.subject).toBe("Acme Diner's TripAdvisor rating");
    expect(e.body).toContain("2.4");
    expect(e.body).toContain("38 reviews");
    expect(e.body).toContain("OptiRate");
    expect(e.body).toMatch(/Just reply "no"/);
    expect(e.body.toLowerCase()).not.toContain("free");
    expect(spamCheck(e.subject, textToHtml(e.body)).level).toBe("low");
    expect(e.followUps.every((f) => f.length > 0)).toBe(true);
  });
  it("still reads well when the rating is unknown", () => {
    const e = serviceEmail("reputation_mgmt", { businessName: "Acme", platform: "Trustpilot" });
    expect(e.subject).toBe("Acme's Trustpilot rating");
    expect(e.body).not.toMatch(/undefined|null|NaN/);
  });
});

describe("switching the greeting in the window", () => {
  const lead = { businessName: "Joe's Plumbing", ownerName: "Dana Smith" };
  it("names each greeting line", () => {
    expect(greetingLine({ ...lead, greeting: "none" })).toBe("Hi there,");
    expect(greetingLine({ ...lead, greeting: "business" })).toBe("Hey Joe's Plumbing team,");
    expect(greetingLine({ ...lead, greeting: "contact" })).toBe("Hi Dana,");
  });
  it("replaces the first line when it is the old greeting, and leaves other text alone", () => {
    expect(swapGreeting("Hi there,\n\nBody", "Hi there,", "Hey Joe's Plumbing team,")).toBe("Hey Joe's Plumbing team,\n\nBody");
    expect(swapGreeting("Dear Joe,\n\nBody", "Hi there,", "Hi Dana,")).toBe("Dear Joe,\n\nBody");
    expect(swapGreeting("", "Hi there,", "Hi Dana,")).toBe("");
  });
});

describe("three follow-ups (Meny, 25 Nov 2026)", () => {
  it("every offer has three: a nudge, one more thought, then the goodbye", () => {
    for (const { key } of SERVICES) {
      const e = serviceEmail(key, LEAD);
      expect(e.followUps, key).toHaveLength(3);
      expect(e.followUps.every((f) => f.trim().length > 20), key).toBe(true);
      expect(new Set(e.followUps).size, key).toBe(3);
      expect(e.followUps[2], key).toMatch(/leave it here|stop here/i);
    }
  });
  it("a follow-up's subject is its own when written, else a reply to the first email", () => {
    expect(followUpSubject("", "A website for Joe's")).toBe("Re: A website for Joe's");
    expect(followUpSubject("  Quick idea for Joe's ", "A website for Joe's")).toBe("Quick idea for Joe's");
  });
});

describe("the compare page link (1 Dec 2026)", () => {
  const demoUrl = "https://joes.pages.dev";
  const compareUrl = "https://joes.pages.dev/compare";
  it("the redesign follow-up links their site beside our sample instead of asking", () => {
    const e = serviceEmail("website_redesign", { ...LEAD, demoUrl, compareUrl });
    expect(e.followUps[0]).toContain(`I also put it side by side with your current site, so you can compare:\n${compareUrl}`);
    expect(e.followUps[0]).not.toContain("Would it be useful");
    expect(spamCheck(replySubject(e.subject), textToHtml(e.followUps[0])).level).toBe("low");
  });
  it("without a compare page the email is exactly as before", () => {
    expect(serviceEmail("website_redesign", { ...LEAD, demoUrl, compareUrl: null })).toEqual(serviceEmail("website_redesign", { ...LEAD, demoUrl }));
    expect(serviceEmail("website_redesign", { ...LEAD, demoUrl }).followUps[0]).toContain("Would it be useful to see it side by side with your current site?");
  });
  it("never without the demo link (the link switch is off, or no demo)", () => {
    expect(serviceEmail("website_redesign", { ...LEAD, demoUrl: null, compareUrl })).toEqual(serviceEmail("website_redesign", LEAD));
  });
  it("only the redesign email uses it", () => {
    for (const { key } of SERVICES.filter((s) => s.key !== "website_redesign")) {
      expect(serviceEmail(key, { ...LEAD, demoUrl, compareUrl }), key).toEqual(serviceEmail(key, { ...LEAD, demoUrl }));
    }
  });
});

describe("the opening fact (1 Dec 2026)", () => {
  const at = "2026-11-28T10:00:00.000Z";
  it("new website: the Google reviews go into the first sentence", () => {
    const e = serviceEmail("website_build", { ...LEAD, opening: { kind: "google_reviews", text: "52 reviews on Google (4.8★)", label: "", checkedAt: null } });
    expect(e.body).toContain("I came across Joe's Plumbing on Google in Austin: 52 reviews on Google (4.8★), but I couldn't find a website for you.");
  });
  it("redesign: the measured problem replaces the line that fits any business", () => {
    const e = serviceEmail("website_redesign", { ...LEAD, opening: { kind: "slow", text: "it took about 7 seconds to load when I opened it", label: "", checkedAt: at } });
    expect(e.body).toContain("I had a look at the Joe's Plumbing website and it took about 7 seconds to load when I opened it.");
    expect(e.body).not.toContain("working harder");
  });
  it("AI booking: opens with the missing booking", () => {
    const e = serviceEmail("ai_booking", { ...LEAD, opening: { kind: "no_booking", text: "couldn't see a way to book online on your homepage", label: "", checkedAt: at } });
    expect(e.body).toContain("I had a look at the Joe's Plumbing website and couldn't see a way to book online on your homepage, so someone who wants to book");
  });
  it("without a fact every email is exactly as before", () => {
    for (const { key } of SERVICES) expect(serviceEmail(key, { ...LEAD, opening: null }), key).toEqual(serviceEmail(key, LEAD));
  });
  it("a fact on an offer that doesn't use one changes nothing", () => {
    const op = { kind: "no_booking" as const, text: "couldn't see a way to book online on your homepage", label: "", checkedAt: at };
    expect(serviceEmail("seo", { ...LEAD, opening: op })).toEqual(serviceEmail("seo", LEAD));
  });
  it("the follow-ups never repeat the fact", () => {
    const op = { kind: "slow" as const, text: "it took about 7 seconds to load when I opened it", label: "", checkedAt: at };
    expect(serviceEmail("website_redesign", { ...LEAD, opening: op }).followUps).toEqual(serviceEmail("website_redesign", LEAD).followUps);
  });
  it("passes the spam check with a fact in", () => {
    const op = { kind: "not_secure" as const, text: `noticed browsers mark it as "Not secure"`, label: "", checkedAt: at };
    const e = serviceEmail("website_redesign", { ...LEAD, opening: op });
    expect(spamCheck(e.subject, textToHtml(e.body)).level).toBe("low");
  });
});

describe("ask first (1 Dec 2026, competitor review item 6)", () => {
  const demo = "https://joes.pages.dev";
  it("with a sample made: no link, it asks whether to send it; the fact stays", () => {
    const op = { kind: "google_reviews" as const, text: "52 reviews on Google (4.8★)", label: "", checkedAt: null };
    const e = serviceEmail("website_build", { ...LEAD, demoUrl: demo, opening: op, askFirst: true });
    expect(e.body).toContain("52 reviews on Google (4.8★), but I couldn't find a website for you.");
    expect(e.body).toContain("Want me to send it over?");
    expect([e.body, ...e.followUps].join("\n")).not.toContain(demo);
  });
  it("redesign asks too, and its follow-up offers the link instead of sending it", () => {
    const e = serviceEmail("website_redesign", { ...LEAD, demoUrl: demo, askFirst: true });
    expect(e.body).toContain("Want me to send it over so you can compare?");
    expect([e.body, ...e.followUps].join("\n")).not.toContain(demo);
    expect(e.followUps[0]).toContain("Shall I send you the link");
  });
  it("without a sample, or for other offers, ask first changes nothing", () => {
    expect(serviceEmail("website_build", { ...LEAD, askFirst: true })).toEqual(serviceEmail("website_build", LEAD));
    expect(serviceEmail("seo", { ...LEAD, demoUrl: demo, askFirst: true })).toEqual(serviceEmail("seo", { ...LEAD, demoUrl: demo }));
  });
  it("keys and labels", () => {
    expect(askFirstKey("website_build")).toBe("service:website_build:ask");
    expect(readServiceKey("service:website_build:ask")).toEqual({ offer: "website_build", askFirst: true });
    expect(readServiceKey("service:seo")).toEqual({ offer: "seo", askFirst: false });
    expect(readServiceKey("service:seo:ask")).toBeNull();
    expect(readServiceKey("saved:x")).toBeNull();
    expect(serviceKeyLabel("service:website_redesign:ask")).toBe("Website redesign (ask first)");
    expect(serviceKeyLabel("service:website_build")).toBe("New website");
  });
  it("passes the spam check", () => {
    const e = serviceEmail("website_build", { ...LEAD, demoUrl: demo, askFirst: true });
    expect(spamCheck(e.subject, textToHtml(e.body)).level).toBe("low");
  });
});

describe("ask first: later follow-ups fit a sample that exists", () => {
  it("never says a sample still has to be made", () => {
    const e = serviceEmail("website_build", { ...LEAD, demoUrl: "https://joes.pages.dev", askFirst: true });
    expect(e.followUps.join("\n")).not.toMatch(/takes me a day or two|happy to make you a sample/);
  });
});

describe("startingFollowUps (review fix, 1 Dec 2026)", () => {
  it("two by default, fewer when the template has fewer", () => {
    expect(startingFollowUps({ allowed: true, available: 3, running: false })).toBe(2);
    expect(startingFollowUps({ allowed: true, available: 1, running: false })).toBe(1);
  });
  it("none where follow-ups aren't offered, or while the lead already has a plan running (it would replace it)", () => {
    expect(startingFollowUps({ allowed: false, available: 3, running: false })).toBe(0);
    expect(startingFollowUps({ allowed: true, available: 3, running: true })).toBe(0);
  });
});

describe("the business name without Google keywords (4 Dec 2026)", () => {
  it("emails say 'Clearly Dirty', never the keyword tail", () => {
    const l = { ...LEAD, businessName: "Clearly Dirty | Window Cleaning Brisbane" };
    for (const key of ["website_redesign", "seo", "google_maps", "ai_receptionist"] as const) {
      const e = serviceEmail(key, l);
      expect(`${e.subject}\n${e.body}`).toContain("Clearly Dirty");
      expect(`${e.subject}\n${e.body}`).not.toContain("Window Cleaning Brisbane");
    }
    expect(greetingLine({ ...l, greeting: "business" })).toBe("Hey Clearly Dirty team,");
  });
});
