import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("../logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));

import { parseUsCity } from "./zip-codes";

describe("parseUsCity", () => {
  it("reads a city and its 2-letter state", () => {
    expect(parseUsCity("Knoxville, TN")).toEqual({ city: "knoxville", state: "tn" });
    expect(parseUsCity(" San Antonio , tx 78205")).toEqual({ city: "san antonio", state: "tx" });
  });
  it("is null without a state", () => {
    expect(parseUsCity("Knoxville")).toBeNull();
    expect(parseUsCity("")).toBeNull();
  });
});
