import { describe, expect, it } from "vitest";
import { dmFromEmail, dmMessage, handoffNote, hasUsableEmail, pickSocialPage, socialHandoff, socialPlatformOf, type SocialHandoffLead } from "./social-handoff";

const BASE: SocialHandoffLead = {
  email: null,
  verification_status: null,
  website_url: null,
  website_kind: "none",
  contact_page_url: null,
  contact_sources: [],
  ai_socials: [],
  lifecycle_stage: null,
  stage: "scraped",
};

describe("socialPlatformOf", () => {
  it("a business's own Facebook / Instagram page", () => {
    expect(socialPlatformOf("https://www.facebook.com/joesplumbing")).toBe("facebook");
    expect(socialPlatformOf("https://m.facebook.com/joesplumbing/")).toBe("facebook");
    expect(socialPlatformOf("facebook.com/joesplumbing")).toBe("facebook");
    expect(socialPlatformOf("https://www.facebook.com/profile.php?id=1000123")).toBe("facebook");
    expect(socialPlatformOf("https://instagram.com/joes.plumbing")).toBe("instagram");
  });
  it("share links, posts, groups, logins and homepages are not a page", () => {
    for (const u of [
      "https://www.facebook.com/",
      "https://www.facebook.com/sharer/sharer.php?u=x",
      "https://www.facebook.com/groups/austinplumbers",
      "https://www.facebook.com/profile.php",
      "https://www.instagram.com/p/C1234/",
      "https://www.instagram.com/reel/C1234/",
      "https://www.instagram.com/",
    ]) {
      expect(socialPlatformOf(u), u).toBeNull();
    }
  });
  it("other sites and junk are not", () => {
    expect(socialPlatformOf("https://joesplumbing.com")).toBeNull();
    expect(socialPlatformOf("https://www.linkedin.com/company/joes")).toBeNull();
    expect(socialPlatformOf("https://notfacebook.com/joes")).toBeNull();
    expect(socialPlatformOf("not a url at all")).toBeNull();
    expect(socialPlatformOf(null)).toBeNull();
  });
});

describe("pickSocialPage", () => {
  it("the lead's own web address first, then AI Lookup, then the sources", () => {
    const lead = {
      ...BASE,
      website_url: "https://facebook.com/joes",
      ai_socials: [{ platform: "Instagram", url: "https://instagram.com/joes" }],
      contact_sources: ["https://facebook.com/joes-other"],
    };
    expect(pickSocialPage(lead)).toEqual({ url: "https://facebook.com/joes", platform: "facebook", label: "Facebook", source: "website" });
    expect(pickSocialPage({ ...lead, website_url: null })).toMatchObject({ url: "https://instagram.com/joes", source: "ai_lookup", label: "Instagram" });
    expect(pickSocialPage({ ...lead, website_url: null, ai_socials: [] })).toMatchObject({ url: "https://facebook.com/joes-other", source: "sources" });
  });
  it("skips AI Lookup's pages the operator removed", () => {
    const lead = { ...BASE, ai_socials: [{ platform: "Facebook", url: "https://facebook.com/joes" }], ai_socials_removed: true };
    expect(pickSocialPage(lead)).toBeNull();
  });
  it("drops tracking from the link but keeps a profile id", () => {
    expect(pickSocialPage({ ...BASE, contact_sources: ["https://www.facebook.com/joes?ref=page_internal#x"] })?.url).toBe("https://www.facebook.com/joes");
    expect(pickSocialPage({ ...BASE, contact_sources: ["http://facebook.com/profile.php?id=42&ref=x"] })?.url).toBe("https://facebook.com/profile.php?id=42");
  });
  it("a Facebook page that isn't a page (a share link) is skipped for the next one", () => {
    const lead = { ...BASE, contact_sources: ["https://facebook.com/sharer.php?u=x", "https://instagram.com/joes"] };
    expect(pickSocialPage(lead)?.label).toBe("Instagram");
  });
});

describe("socialHandoff", () => {
  const ai = { ai_socials: [{ platform: "Facebook", url: "https://facebook.com/joes" }] };

  it("no email, no own website, a Facebook page from AI Lookup → shown", () => {
    expect(socialHandoff({ ...BASE, ...ai })).toEqual({
      page: { url: "https://facebook.com/joes", platform: "facebook", label: "Facebook", source: "ai_lookup" },
      why: "no_other_way",
    });
  });
  it("a bad email counts as no email", () => {
    expect(socialHandoff({ ...BASE, ...ai, email: "x@joes.com", verification_status: "invalid" })?.why).toBe("no_other_way");
  });
  it("a usable email (even unchecked) → not shown: Send email instead", () => {
    expect(socialHandoff({ ...BASE, ...ai, email: "x@joes.com", verification_status: "likely" })).toBeNull();
    expect(socialHandoff({ ...BASE, ...ai, email: "x@joes.com", verification_status: null })).toBeNull();
  });
  it("their own website or contact page (a contact form) → not shown", () => {
    expect(socialHandoff({ ...BASE, ...ai, website_url: "https://joes.com", website_kind: "real" })).toBeNull();
    expect(socialHandoff({ ...BASE, ...ai, contact_page_url: "https://joes.com/contact" })).toBeNull();
  });
  it("a contact page that is itself the Facebook page is used, not a reason to hide it", () => {
    expect(socialHandoff({ ...BASE, contact_page_url: "https://facebook.com/joes" })).toMatchObject({ page: { source: "contact_page" }, why: "no_other_way" });
  });
  it("no Facebook / Instagram page known → not shown", () => {
    expect(socialHandoff(BASE)).toBeNull();
    expect(socialHandoff({ ...BASE, contact_sources: ["https://www.linkedin.com/company/joes"] })).toBeNull();
  });
  it("a social-page lead keeps the helper, even with an email", () => {
    const lead = { ...BASE, website_url: "https://instagram.com/joes", website_kind: "instagram", email: "x@joes.com", verification_status: "valid" };
    expect(socialHandoff(lead)).toMatchObject({ page: { label: "Instagram", source: "website" }, why: "social_only" });
  });
  it("an older TikTok-page lead still gets its page", () => {
    expect(socialHandoff({ ...BASE, website_url: "https://www.tiktok.com/@joes", website_kind: "tiktok" })).toMatchObject({
      page: { url: "https://www.tiktok.com/@joes", label: "TikTok" },
      why: "social_only",
    });
  });
  it("never for an opted-out or closed lead", () => {
    expect(socialHandoff({ ...BASE, ...ai, lifecycle_stage: "unsubscribed" })).toBeNull();
    expect(socialHandoff({ ...BASE, ...ai, lifecycle_stage: "dnc" })).toBeNull();
    expect(socialHandoff({ ...BASE, ...ai, stage: "closed_lost" })).toBeNull();
  });
});

describe("handoffNote", () => {
  it("says why and what the message offers", () => {
    expect(handoffNote({ why: "no_other_way", page: { label: "Facebook" } }, "New website")).toBe(
      "No email and no website of their own, but we found their Facebook page. The message offers: New website.",
    );
    expect(handoffNote({ why: "social_only", page: { label: "Instagram" } }, "New website")).toMatch(/^Their Instagram page is their only web presence\./);
  });
});

describe("hasUsableEmail", () => {
  it("none or bad = no", () => {
    expect(hasUsableEmail({ email: null, verification_status: null })).toBe(false);
    expect(hasUsableEmail({ email: "a@b.com", verification_status: "invalid" })).toBe(false);
    expect(hasUsableEmail({ email: "a@b.com", verification_status: "catch-all" })).toBe(true);
  });
});

describe("the message", () => {
  it("drops the sign-off and the email-only lines", () => {
    const body = "Hi there,\n\nWe buy stock.\n\nIs there inventory?\n\nBest regards,\nGrace\n\nNot the right person, or not interested? Just reply \"no\" and I won't email again.";
    expect(dmFromEmail(body)).toBe("Hi there,\n\nWe buy stock.\n\nIs there inventory?");
  });
  it("is the Send email window's ready-made email for the offer, never signed by a mailbox", () => {
    const m = dmMessage("website_build", { businessName: "Joe's Plumbing", city: "Austin, TX", senderName: "Grace Lee" });
    expect(m.startsWith("Hi there,")).toBe(true);
    expect(m).toContain("I came across Joe's Plumbing on Google in Austin");
    expect(m).toContain("Would you like me to put one together?");
    expect(m).not.toMatch(/Best regards|Grace/);
  });
  it("keeps our demo link when there is one", () => {
    expect(dmMessage("website_build", { businessName: "Joe's", demoUrl: "https://joes.pages.dev" })).toContain("https://joes.pages.dev");
  });
  it("'Write my own' → the short generic note", () => {
    expect(dmMessage("custom", { businessName: "Joe's" })).toMatch(/^Hi! I came across Joe's/);
  });
});
