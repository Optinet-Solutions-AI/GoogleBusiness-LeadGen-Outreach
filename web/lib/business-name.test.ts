import { describe, expect, it } from "vitest";
import { displayName, fullNameIfDifferent } from "./business-name";

describe("displayName", () => {
  it("drops the keywords after a |", () => {
    expect(displayName("Clearly Dirty | Window Cleaning Brisbane")).toBe("Clearly Dirty");
    expect(displayName("Muliett Woodworks Ltd | Carpenters in Malta")).toBe("Muliett Woodworks Ltd");
    expect(displayName("Joe's Plumbing | Plumber | Austin TX")).toBe("Joe's Plumbing");
  });
  it("keeps real names as they are, dashes included", () => {
    expect(displayName("A-1 Finchum Heating & Cooling")).toBe("A-1 Finchum Heating & Cooling");
    expect(displayName("Smith - Jones Electrical")).toBe("Smith - Jones Electrical");
    expect(displayName("  Rocky Top  HVAC, LLC ")).toBe("Rocky Top HVAC, LLC");
  });
  it("never cuts down to nothing", () => {
    expect(displayName("| Window Cleaning")).toBe("| Window Cleaning");
    expect(displayName(null)).toBe("");
  });
});

describe("fullNameIfDifferent", () => {
  it("gives the full Google name only when it was shortened", () => {
    expect(fullNameIfDifferent("Clearly Dirty | Window Cleaning Brisbane")).toBe("Clearly Dirty | Window Cleaning Brisbane");
    expect(fullNameIfDifferent("Rocky Top HVAC, LLC")).toBeNull();
  });
});
