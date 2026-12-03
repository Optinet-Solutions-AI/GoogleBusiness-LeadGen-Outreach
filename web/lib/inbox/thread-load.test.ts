/**
 * thread-load.test.ts — the one read of a lead's contact-form sends, shared by the inbox reading pane and the full
 * thread page (3 Dec 2026).
 *
 * Inputs:  a stub Supabase client that records the query and returns a fixed result
 * Outputs: assertions only
 * Used by: vitest
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const warn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() }) }));
import type { Db } from "@/lib/db";
import { loadFormSends } from "./thread-load";

type Result = { data: unknown[] | null; error: { code?: string; message: string } | null };
interface Query {
  select: (cols: string) => Query;
  eq: (col: string, v: string) => Query;
  in: (col: string, v: string[]) => Query;
  order: (col: string, o: { ascending: boolean }) => Query;
  limit: (n: number) => Promise<Result>;
}

function stubDb(result: Result) {
  const calls: Record<string, unknown[]> = {};
  const q: Query = {
    select: (cols) => ((calls.select = [cols]), q),
    eq: (col, v) => ((calls.eq = [col, v]), q),
    in: (col, v) => ((calls.in = [col, v]), q),
    order: (col, o) => ((calls.order = [col, o]), q),
    limit: (n) => ((calls.limit = [n]), Promise.resolve(result)),
  };
  const db = { from: (t: string) => ((calls.from = [t]), q) } as unknown as Pick<Db, "from">;
  return { db, calls };
}

const row = { id: "r1", status: "sent", subject: "Hi", message: "Hello", contact_url: "https://example.com/contact", sender_email: "sender@example.com", sent_at: "2026-12-02T15:47:57Z", updated_at: "2026-12-02T15:47:57Z", created_at: "2026-12-02T15:46:51Z" };

describe("loadFormSends: what we sent through a lead's contact form", () => {
  beforeEach(() => warn.mockClear());

  it("reads only this lead's sent / maybe-sent runs, oldest first, without the unused sender name", async () => {
    const { db, calls } = stubDb({ data: [row], error: null });
    expect(await loadFormSends(db, "L1")).toEqual([row]);
    expect(calls.from).toEqual(["contact_form_runs"]);
    expect(calls.eq).toEqual(["lead_id", "L1"]);
    expect(calls.in).toEqual(["status", ["sent", "unknown"]]);
    expect(calls.order).toEqual(["created_at", { ascending: true }]);
    const cols = String(calls.select?.[0]).split(",");
    expect(cols).toEqual(expect.arrayContaining(["id", "status", "subject", "message", "contact_url", "sender_email", "sent_at", "updated_at", "created_at"]));
    expect(cols).not.toContain("sender_name");
  });

  it("no table yet (before migration 065) → none, so the thread still shows its emails; nothing logged", async () => {
    for (const error of [
      { code: "42P01", message: 'relation "contact_form_runs" does not exist' },
      { code: "PGRST205", message: "Could not find the table 'public.contact_form_runs' in the schema cache" },
    ]) {
      const { db } = stubDb({ data: null, error });
      expect(await loadFormSends(db, "L1")).toEqual([]);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("any other database error → none (the emails still show), and it is logged", async () => {
    const { db } = stubDb({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
    expect(await loadFormSends(db, "L1")).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatchObject({ lead_id: "L1", code: "57014", err: "canceling statement due to statement timeout" });
  });

  it("no rows → none", async () => {
    const { db } = stubDb({ data: null, error: null });
    expect(await loadFormSends(db, "L1")).toEqual([]);
  });
});
