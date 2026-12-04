/**
 * running/running.test.ts — what the sidebar's "Running now" panel lists, and which nav groups fold.
 *
 * Inputs:  sample batch / mission rows
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { foldedGroups, runningItems, type RunningBatchRow, type RunningMissionRow } from "./running";
import { progressAt, BATCH_STEPS } from "@/lib/progress";

const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

const batch = (over: Partial<RunningBatchRow>): RunningBatchRow => ({
  id: "B1",
  niche: "plumber",
  city: "Austin, TX",
  status: "running",
  progress: null,
  created_at: ago(5),
  updated_at: ago(1),
  brain_job_id: null,
  ...over,
});
const mission = (over: Partial<RunningMissionRow>): RunningMissionRow => ({
  id: "J1",
  command: "Find 50 plumber in Austin, TX and work them",
  status: "searching",
  progress: null,
  batch_id: "B1",
  created_at: ago(5),
  updated_at: ago(1),
  ...over,
});

describe("runningItems", () => {
  it("a running batch shows with its steps, a link to its page and when it started", () => {
    const p = progressAt(BATCH_STEPS, "check", "checking websites… 12 of 42", NOW, { done: 12, total: 42 });
    const [item, ...rest] = runningItems([batch({ progress: p })], [], NOW);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ key: "batch:B1", kind: "batch", title: "plumber · Austin, TX", href: "/batches/B1", state: "working", label: "Running", since: ago(5) });
    expect(item.progress?.line).toBe("checking websites… 12 of 42");
  });

  it("queued shows as starting; a queued batch older than 30 minutes is stale and left out", () => {
    const items = runningItems([batch({ id: "B1", status: "queued", created_at: ago(2) }), batch({ id: "B2", status: "queued", created_at: ago(45) })], [], NOW);
    expect(items.map((i) => [i.key, i.label])).toEqual([["batch:B1", "Starting"]]);
  });

  it("a paused batch shows as paused; a batch that finished or stopped stays 10 minutes, then goes", () => {
    const items = runningItems(
      [
        batch({ id: "B1", status: "paused" }),
        batch({ id: "B2", status: "done", updated_at: ago(3) }),
        batch({ id: "B3", status: "failed", updated_at: ago(4) }),
        batch({ id: "B4", status: "done", updated_at: ago(11) }),
        batch({ id: "B5", status: "cancelled", updated_at: ago(2) }),
      ],
      [],
      NOW,
    );
    expect(items.map((i) => [i.key, i.state, i.label])).toEqual([
      ["batch:B1", "paused", "Paused"],
      ["batch:B5", "stopped", "Cancelled"],
      ["batch:B2", "done", "Done"],
      ["batch:B3", "stopped", "Stopped"],
    ]);
  });

  it("a batch paused over a day ago is left out (it isn't running; the batch page still has it)", () => {
    expect(runningItems([batch({ status: "paused", updated_at: ago(25 * 60) })], [], NOW)).toEqual([]);
  });

  it("a batch a mission is searching with shows once, as the mission, following the batch's steps", () => {
    const p = progressAt(BATCH_STEPS, "check", "checking websites… 3 of 20", NOW, { done: 3, total: 20 });
    const items = runningItems([batch({ id: "B1", brain_job_id: "J1", progress: p })], [mission({ id: "J1", batch_id: "B1" })], NOW);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "mission:J1", kind: "mission", title: "Find 50 plumber in Austin, TX and work them", href: "/batches/B1?tab=autopilot", state: "working", label: "Finding businesses" });
    expect(items[0].progress?.current).toBe("check");
    expect(items[0].progress?.line).toBe("checking websites… 3 of 20");
  });

  it("a mission judging shows its own steps; a mission whose plan is ready asks for the person; sending missions are left out", () => {
    const own = progressAt([{ key: "judge", label: "Pick the best leads" }], "judge", "judging Joe's… 5 of 30", NOW);
    const items = runningItems(
      [batch({ id: "B1", status: "done", updated_at: ago(30) })],
      [
        mission({ id: "J1", status: "planning", progress: own }),
        mission({ id: "J2", status: "review", batch_id: "B9" }),
        mission({ id: "J3", status: "running" }),
        mission({ id: "J4", status: "paused" }),
      ],
      NOW,
    );
    expect(items.map((i) => [i.key, i.state, i.label])).toEqual([
      ["mission:J1", "working", "Picking the best leads"],
      ["mission:J2", "ready", "Ready for you"],
    ]);
    expect(items[0].progress?.line).toBe("judging Joe's… 5 of 30");
    expect(items[1].progress).toBeNull();
  });

  it("a mission picking leads right after its search shows once: its just-finished batch isn't listed again", () => {
    const items = runningItems([batch({ id: "B1", status: "done", updated_at: ago(2), brain_job_id: "J1" })], [mission({ id: "J1", status: "planning" })], NOW);
    expect(items.map((i) => i.key)).toEqual(["mission:J1"]);
  });

  it("a plan waiting over a day is left out (Needs you and its batch page still have it)", () => {
    expect(runningItems([], [mission({ status: "review", updated_at: ago(25 * 60) })], NOW)).toEqual([]);
    expect(runningItems([], [mission({ status: "review", updated_at: ago(23 * 60) })], NOW)).toHaveLength(1);
  });

  it("a mission with no batch yet links to the Autopilot missions on Batches; a long command is shortened", () => {
    const long = "Find 300 plumbers in Austin, Dallas, Houston and San Antonio with an old website and plenty of customers and work them";
    const [item] = runningItems([], [mission({ batch_id: null, command: long })], NOW);
    expect(item.href).toBe("/batches?mode=autopilot");
    expect(item.title.length).toBeLessThanOrEqual(60);
    expect(item.title.endsWith("…")).toBe(true);
  });

  it("a batch with no city (an imported list) or no niche still gets a title", () => {
    const [a, b] = runningItems([batch({ id: "B1", city: null }), batch({ id: "B2", niche: "", city: "" })], [], NOW);
    expect(a.title).toBe("plumber");
    expect(b.title).toBe("Batch");
  });

  it("order: working first (oldest first), then paused / ready, then finished (newest first)", () => {
    const items = runningItems(
      [
        batch({ id: "B1", status: "done", updated_at: ago(8) }),
        batch({ id: "B2", status: "running", created_at: ago(2) }),
        batch({ id: "B3", status: "running", created_at: ago(9) }),
        batch({ id: "B4", status: "done", updated_at: ago(1) }),
        batch({ id: "B5", status: "paused" }),
      ],
      [mission({ id: "J1", status: "review", batch_id: "B7" })],
      NOW,
    );
    expect(items.map((i) => i.key)).toEqual(["batch:B3", "batch:B2", "batch:B5", "mission:J1", "batch:B4", "batch:B1"]);
  });
});

describe("foldedGroups", () => {
  const groups = [
    { label: "Overview", hrefs: ["/", "/today"] },
    { label: "Pipeline", hrefs: ["/batches", "/leads"] },
    { label: "Outreach", hrefs: ["/inbox"] },
  ];

  // One section open at a time (operator, 1 Dec 2026: "expand one section and the others should be collapsed").
  it("by default only the section of the page you're on is open", () => {
    expect(foldedGroups(groups, "/leads/abc", null, { touring: false })).toEqual({ Overview: true, Pipeline: false, Outreach: true });
    // Today ("/") is only the active page on "/" itself.
    expect(foldedGroups(groups, "/", null, { touring: false })).toEqual({ Overview: false, Pipeline: true, Outreach: true });
  });

  it("a page outside every section (e.g. the manual): all collapsed", () => {
    expect(foldedGroups(groups, "/manual", null, { touring: false })).toEqual({ Overview: true, Pipeline: true, Outreach: true });
  });

  it("opening another section closes the rest; closing the open one leaves all collapsed", () => {
    expect(foldedGroups(groups, "/leads", { open: "Outreach", path: "/leads" }, { touring: false })).toEqual({ Overview: true, Pipeline: true, Outreach: false });
    expect(foldedGroups(groups, "/leads", { open: null, path: "/leads" }, { touring: false })).toEqual({ Overview: true, Pipeline: true, Outreach: true });
  });

  it("going to another page opens that page's section again (a pick lasts until you move)", () => {
    expect(foldedGroups(groups, "/inbox", { open: "Overview", path: "/leads" }, { touring: false })).toEqual({ Overview: true, Pipeline: true, Outreach: false });
  });

  it("during the guided tour every section is open (the tour points at Batches, Leads and Campaigns)", () => {
    expect(foldedGroups(groups, "/leads", { open: null, path: "/leads" }, { touring: true })).toEqual({ Overview: false, Pipeline: false, Outreach: false });
  });
});

import { taskItems, type RunningTaskRow } from "./running";

describe("taskItems: one-lead background jobs (4 Dec 2026, Meny)", () => {
  const NOW = new Date("2026-12-04T10:00:00Z");
  const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
  const row = (o: Partial<RunningTaskRow>): RunningTaskRow => ({ id: "x", kind: "build", leadId: "L1", business: "Green Duck Roofing", startedAt: ago(2), ...o });

  it("a website being built shows as working, linked to its lead", () => {
    expect(taskItems([row({})], NOW)).toEqual([
      expect.objectContaining({ kind: "task", state: "working", label: "Building website", title: "Green Duck Roofing", href: "/leads/L1" }),
    ]);
  });
  it("a build older than 40 minutes has died and isn't shown", () => {
    expect(taskItems([row({ startedAt: ago(41) })], NOW)).toEqual([]);
  });
  it("contact form looking / sending while fresh; finished ones for 10 minutes with what happened", () => {
    const items = taskItems(
      [
        row({ id: "f1", kind: "form", status: "sending", startedAt: ago(3), updatedAt: ago(1) }),
        row({ id: "f2", kind: "form", status: "blocked", startedAt: ago(8), updatedAt: ago(5) }),
        row({ id: "f3", kind: "form", status: "sent", startedAt: ago(30), updatedAt: ago(20) }),
        row({ id: "f4", kind: "form", status: "looking", startedAt: ago(30), updatedAt: ago(25) }),
      ],
      NOW,
    );
    expect(items.map((i) => [i.key, i.state, i.label])).toEqual([
      ["task:f1", "working", "Sending contact form"],
      ["task:f2", "stopped", "Contact form needs you (CAPTCHA)"],
    ]);
  });
  it("a website re-check shows while fresh", () => {
    expect(taskItems([row({ kind: "site_check" })], NOW)[0]).toMatchObject({ state: "working", label: "Checking website" });
    expect(taskItems([row({ kind: "site_check", startedAt: ago(16) })], NOW)).toEqual([]);
  });
  it("runningItems lists them with the searches, working first", () => {
    const items = runningItems([], [], NOW, [row({ id: "b1" }), row({ id: "f9", kind: "form", status: "sent", updatedAt: ago(1) })]);
    expect(items.map((i) => i.state)).toEqual(["working", "done"]);
  });
});
