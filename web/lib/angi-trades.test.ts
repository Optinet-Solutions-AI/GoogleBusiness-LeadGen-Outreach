import { describe, expect, it } from "vitest";
import { angiTrade } from "./angi-trades";

describe("angiTrade", () => {
  it("maps everyday niche words to Angi's trades", () => {
    expect(angiTrade("HVAC")).toBe("hvac");
    expect(angiTrade("HVAC contractor")).toBe("hvac");
    expect(angiTrade("heating and air conditioning")).toBe("hvac");
    expect(angiTrade("plumber")).toBe("plumbing");
    expect(angiTrade("Plumbers")).toBe("plumbing");
    expect(angiTrade("electrician")).toBe("electrical");
    expect(angiTrade("roofers")).toBe("roofing");
    expect(angiTrade("locksmith")).toBe("locksmiths");
    expect(angiTrade("handyman")).toBe("handyman-service");
    expect(angiTrade("house cleaning")).toBe("house-cleaning");
    expect(angiTrade("tree service")).toBe("tree-service");
    expect(angiTrade("garage door repair")).toBe("garage-doors");
  });
  it("takes Angi's own trade names as they are", () => {
    expect(angiTrade("pest-control")).toBe("pest-control");
    expect(angiTrade("water heaters")).toBe("water-heaters");
  });
  it("is null when Angi has no such trade", () => {
    expect(angiTrade("dentist")).toBeNull();
    expect(angiTrade("restaurant")).toBeNull();
    expect(angiTrade("")).toBeNull();
  });
});
