/**
 * control.test.ts — Pause / Resume / Cancel / Raise budget on a Brain job.
 *
 * Inputs:  fake deps (no db)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import { callMemberAction, controlJob, type ControlDeps } from "./control";
import type { BrainJob } from "./jobs";
import { DEFAULT_SETTINGS, type JobStatus } from "./rules";

const job = (over: Partial<BrainJob> = {}): BrainJob => ({
  id: "J1", command: "x", intent: "find_and_work", status: "running", ask: { intent: "find_and_work", niche: "plumbers", place: "Texas", countryCode: "us", count: 3, batchHint: null, missing: null },
  settings: DEFAULT_SETTINGS, batch_id: "B1", email_campaign_id: "C1", spent_usd: 5, notice: null, approved_at: "", created_at: "", updated_at: "", ...over,
});

function deps(j: BrainJob, over: Partial<ControlDeps> = {}): ControlDeps {
  return {
    getJob: vi.fn(async () => j),
    updateJob: vi.fn(async (_id, _patch, onlyIf?: JobStatus[]) => !onlyIf || onlyIf.includes(j.status)),
    setEmails: vi.fn(async () => {}),
    closeOpenRows: vi.fn(async () => ["A", "B"]),
    dropCall: vi.fn(async () => {}),
    pauseBatch: vi.fn(async () => {}),
    cancelBatch: vi.fn(async () => {}),
    batchStatus: vi.fn(async () => "done"),
    resumeBatch: vi.fn(async () => {}),
    startPlan: vi.fn(async () => {}),
    sendNow: vi.fn(async () => ({ ok: true as const, emails: 0, forms: 0, calls: 0 })),
    ...over,
  };
}

describe("callMemberAction (what happens to a lead's place in the call queue)", () => {
  it("a call never dialled is removed; one already tried is skipped so it is not retried; the rest is kept", () => {
    expect(callMemberAction({ status: "pending", call_attempts: 0 })).toBe("delete");
    expect(callMemberAction({ status: "pending", call_attempts: 1 })).toBe("skip");
    expect(callMemberAction({ status: "called", call_attempts: 2 })).toBe("skip");
    expect(callMemberAction({ status: "interested", call_attempts: 1 })).toBe("keep");
    expect(callMemberAction({ status: "done", call_attempts: 1 })).toBe("keep");
    expect(callMemberAction({ status: "skipped", call_attempts: 0 })).toBe("keep");
  });
});

describe("controlJob", () => {
  it("pause holds the job and its emails", async () => {
    const d = deps(job());
    expect(await controlJob("J1", { kind: "pause" }, d)).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "paused" }), ["running", "searching", "planning"]);
    expect(d.setEmails).toHaveBeenCalledWith("C1", "paused");
  });

  it("pause only works on a running job", async () => {
    const d = deps(job({ status: "review" }));
    expect(await controlJob("J1", { kind: "pause" }, d)).toMatchObject({ ok: false });
    expect(d.setEmails).not.toHaveBeenCalled();
  });

  it("resume continues the job and its emails", async () => {
    const d = deps(job({ status: "paused", notice: "Paused by you." }));
    expect(await controlJob("J1", { kind: "resume" }, d)).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "running", notice: null }), ["paused"]);
    expect(d.setEmails).toHaveBeenCalledWith("C1", "active");
  });

  it("resume is refused while the budget is used up", async () => {
    const d = deps(job({ status: "paused", spent_usd: 19.95 }));
    const r = await controlJob("J1", { kind: "resume" }, d);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.message).toMatch(/Raise the budget first/);
    expect(d.setEmails).not.toHaveBeenCalled();
  });

  it("raise the budget: above what was spent, and it clears the budget note", async () => {
    const d = deps(job({ status: "paused", spent_usd: 19.95, notice: "Budget reached ($19.95 of $20.00). Raise the budget to continue." }));
    expect(await controlJob("J1", { kind: "raise_budget", budgetUsd: 10 }, d)).toMatchObject({ ok: false });
    expect(await controlJob("J1", { kind: "raise_budget", budgetUsd: 40 }, d)).toMatchObject({ ok: true });
    const patch = (d.updateJob as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1];
    expect(patch.settings.budgetUsd).toBe(40);
    expect(patch.notice).toBeNull();
  });

  it("cancel a running job: no more emails, open leads closed, calls not yet dialled removed", async () => {
    const d = deps(job());
    expect(await controlJob("J1", { kind: "cancel" }, d)).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "cancelled" }), ["asking", "searching", "planning", "review", "running", "paused"]);
    // A typed job's cancel never names import_rows: without migration 081 that column doesn't exist (review I1).
    expect((d.updateJob as ReturnType<typeof vi.fn>).mock.calls[0][1]).not.toHaveProperty("import_rows");
    expect(d.setEmails).toHaveBeenCalledWith("C1", "done");
    expect(d.closeOpenRows).toHaveBeenCalledWith("J1", "Job cancelled");
    expect(d.dropCall).toHaveBeenCalledTimes(2);
  });

  it("cancel before approval touches no campaign and no call", async () => {
    const d = deps(job({ status: "review", email_campaign_id: null }), { closeOpenRows: vi.fn(async () => []) });
    expect(await controlJob("J1", { kind: "cancel" }, d)).toMatchObject({ ok: true });
    expect(d.setEmails).not.toHaveBeenCalled();
    expect(d.dropCall).not.toHaveBeenCalled();
  });

  it("a finished job can't be cancelled (one searching or judging can, since 27 Nov 2026)", async () => {
    for (const status of ["done", "cancelled", "failed"] as JobStatus[]) {
      const d = deps(job({ status }));
      expect(await controlJob("J1", { kind: "cancel" }, d), status).toMatchObject({ ok: false });
    }
  });
});

describe("cancelling a list job (27 Nov 2026)", () => {
  it("clears its stored rows", async () => {
    const d = deps(job({ intent: "work_list", status: "asking" }));
    expect(await controlJob("J1", { kind: "cancel" }, d)).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "cancelled", import_rows: null }), ["asking", "searching", "planning", "review", "running", "paused"]);
  });
});

describe("pause / cancel while it searches or judges (27 Nov 2026)", () => {
  const working = (status: JobStatus, over: Partial<BrainJob> = {}) => job({ status, email_campaign_id: null, approved_at: null, ...over });
  const extra = () => ({
    pauseBatch: vi.fn(async () => {}),
    cancelBatch: vi.fn(async () => {}),
    batchStatus: vi.fn(async () => "paused" as string | null),
    resumeBatch: vi.fn(async () => {}),
    startPlan: vi.fn(async () => {}),
  });

  it("pause while searching: the batch pauses (the search finishes, nothing more is checked) and the job says so", async () => {
    const x = extra();
    const d = deps(working("searching"), x);
    expect(await controlJob("J1", { kind: "pause" }, d)).toMatchObject({ ok: true, job: { status: "paused" } });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "paused", notice: expect.stringMatching(/search/i) }), ["running", "searching", "planning"]);
    expect(x.pauseBatch).toHaveBeenCalledWith("B1");
  });

  it("pause while judging: the job pauses (the judging stops itself), the batch is left alone", async () => {
    const x = extra();
    const d = deps(working("planning"), x);
    expect(await controlJob("J1", { kind: "pause" }, d)).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "paused", notice: expect.stringMatching(/judg/i) }), expect.anything());
    expect(x.pauseBatch).not.toHaveBeenCalled();
  });

  it("resume before approval: a paused search goes on; a finished search goes on judging", async () => {
    const x = extra();
    const d = deps(working("paused"), x);
    expect(await controlJob("J1", { kind: "resume", oidcToken: "T" }, d)).toMatchObject({ ok: true, job: { status: "searching" } });
    expect(x.resumeBatch).toHaveBeenCalledWith("B1", "T");
    expect(d.setEmails).not.toHaveBeenCalled();

    const y = extra();
    y.batchStatus.mockResolvedValue("done");
    const e = deps(working("paused"), y);
    expect(await controlJob("J1", { kind: "resume", oidcToken: "T" }, e)).toMatchObject({ ok: true, job: { status: "planning" } });
    expect(y.startPlan).toHaveBeenCalledWith("J1", "T");
    expect(y.resumeBatch).not.toHaveBeenCalled();
  });

  it("resume before approval when the search is gone: a plain refusal, nothing restarted", async () => {
    const x = extra();
    x.batchStatus.mockResolvedValue("cancelled");
    const r = await controlJob("J1", { kind: "resume", oidcToken: null }, deps(working("paused"), x));
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/search was stopped/i) });
    expect(x.resumeBatch).not.toHaveBeenCalled();
    expect(x.startPlan).not.toHaveBeenCalled();
  });

  it("cancel while searching stops the search; cancel while judging stops the judging", async () => {
    const x = extra();
    const d = deps(working("searching"), x);
    expect(await controlJob("J1", { kind: "cancel" }, d)).toMatchObject({ ok: true, job: { status: "cancelled" } });
    expect(x.cancelBatch).toHaveBeenCalledWith("B1");

    const y = extra();
    const e = deps(working("planning"), y);
    expect(await controlJob("J1", { kind: "cancel" }, e)).toMatchObject({ ok: true, job: { status: "cancelled" } });
    expect(y.cancelBatch).not.toHaveBeenCalled();
  });
});

describe("send now (29 Nov 2026)", () => {
  it("only a running job; a running one hands over to the send-now step", async () => {
    const sendNow = vi.fn(async () => ({ ok: true as const, emails: 1, forms: 1, calls: 0 }));
    const paused = await controlJob("J1", { kind: "send_now", oidcToken: null }, deps(job({ status: "review" }), { sendNow }));
    expect(paused).toMatchObject({ ok: false, message: "Only a running job can send now." });
    expect(sendNow).not.toHaveBeenCalled();
    const r = await controlJob("J1", { kind: "send_now", oidcToken: "T" }, deps(job({ status: "running" }), { sendNow }));
    expect(r).toMatchObject({ ok: true });
    expect(sendNow).toHaveBeenCalledWith("J1", "T");
  });
});
