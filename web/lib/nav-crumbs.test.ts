/**
 * nav-crumbs.test.ts — breadcrumbs for every page (2 Dec 2026, Meny: navigation faster, not only through the top menu).
 *
 * Inputs:  pathnames
 * Outputs: assertions only
 * Used by: vitest
 */
import { describe, expect, it } from "vitest";
import { crumbsFor, pageTitle } from "./nav";

describe("crumbsFor", () => {
  it("a menu page: its group, then the page (not a link: you're on it)", () => {
    expect(crumbsFor("/batches")).toEqual([{ label: "Pipeline" }, { label: "Lead Finder" }]);
    expect(crumbsFor("/inbox")).toEqual([{ label: "Outreach" }, { label: "Inbox" }]);
  });
  it("a page inside one: the menu page becomes a link, then what you're looking at", () => {
    expect(crumbsFor("/batches/abc")).toEqual([{ label: "Pipeline" }, { label: "Lead Finder", href: "/batches" }, { label: "Search" }]);
    expect(crumbsFor("/leads/abc")).toEqual([{ label: "Pipeline" }, { label: "Leads", href: "/leads" }, { label: "Lead" }]);
  });
  it("Today and pages outside the menu", () => {
    expect(crumbsFor("/")).toEqual([{ label: "Today" }]);
    expect(crumbsFor("/test-list")).toEqual([{ label: "Test list" }]);
    expect(crumbsFor("/nowhere")).toEqual([]);
  });
  it("hidden pages still have a title and a breadcrumb", () => {
    expect(pageTitle("/voice-agents")).toBe("Voice agents");
    expect(crumbsFor("/voice-agents")).toEqual([{ label: "Voice agents" }]);
    expect(pageTitle("/test-form-received")).toBe("Test form: received");
    expect(crumbsFor("/test-form-received")).toEqual([{ label: "Test form: received" }]);
  });
});
