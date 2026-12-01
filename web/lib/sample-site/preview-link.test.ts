import { describe, expect, it } from "vitest";
import { previewHref } from "./preview-link";

describe("previewHref", () => {
  it("adds the preview mark, replacing any other hash", () => {
    expect(previewHref("https://joes.pages.dev")).toBe("https://joes.pages.dev#rateup-preview");
    expect(previewHref("https://joes.pages.dev/#contact")).toBe("https://joes.pages.dev/#rateup-preview");
    expect(previewHref("https://joes.pages.dev/#rateup-preview")).toBe("https://joes.pages.dev/#rateup-preview");
    expect(previewHref("")).toBe("");
  });
});
