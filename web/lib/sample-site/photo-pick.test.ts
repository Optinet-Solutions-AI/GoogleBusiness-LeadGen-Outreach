import { describe, expect, it } from "vitest";
import { arrangePhotos, heroWorthy, usable, type PhotoItem } from "./photo-pick";

const p = (url: string, o: Partial<PhotoItem> = {}): PhotoItem => ({
  url,
  kind: "work",
  keep: true,
  quality: 70,
  w: 1600,
  h: 1200,
  ...o,
});

describe("usable", () => {
  it("leaves out logos, signs, hiring graphics, awards and screenshots", () => {
    for (const kind of ["logo", "sign", "graphic", "award", "screenshot", "other"] as const) {
      expect(usable(p("x", { kind }))).toBe(false);
    }
  });
  it("leaves out what the AI said to drop", () => expect(usable(p("x", { keep: false }))).toBe(false));
  it("leaves out a tiny picture (A-1 Finchum's 440x147 sign)", () => {
    expect(usable(p("x", { w: 440, h: 147 }))).toBe(false);
  });
  it("leaves out a long banner strip", () => expect(usable(p("x", { w: 2400, h: 600 }))).toBe(false));
  it("keeps a picture whose size couldn't be read", () => expect(usable(p("x", { w: null, h: null }))).toBe(true));
});

describe("heroWorthy", () => {
  it("needs a wide, sharp picture", () => {
    expect(heroWorthy(p("x", { w: 1600, h: 1200 }))).toBe(true);
    expect(heroWorthy(p("x", { w: 1200, h: 1600 }))).toBe(false); // upright phone photo
    expect(heroWorthy(p("x", { w: 900, h: 600 }))).toBe(false); // too small for full width
    expect(heroWorthy(p("x", { w: null, h: null }))).toBe(false);
  });
  it("never puts a team photo behind the headline", () => expect(heroWorthy(p("x", { kind: "team" }))).toBe(false));
});

describe("arrangePhotos", () => {
  it("uses the AI's top pick when it qualifies, then the rest best first, no repeats", () => {
    const r = arrangePhotos(
      [p("a", { quality: 60 }), p("b", { quality: 90 }), p("a"), p("c", { quality: 80, kind: "team" })],
      "a",
    );
    expect(r.hero).toBe("a");
    expect(r.ordered).toEqual(["a", "b", "c"]);
  });
  it("ignores an AI top pick that's upright and picks a wide one", () => {
    const r = arrangePhotos([p("tall", { w: 1200, h: 1600, quality: 95 }), p("wide", { quality: 60 })], "tall");
    expect(r.hero).toBe("wide");
    expect(r.ordered).toEqual(["wide", "tall"]);
  });
  it("has no top picture when none is wide enough, and fills the gallery only", () => {
    const r = arrangePhotos([p("tall", { w: 1200, h: 1600 })], null);
    expect(r).toEqual({ hero: "", ordered: ["tall"] });
  });
  it("A-1 Finchum: sign, hiring graphics and award out; the two unit photos stay", () => {
    const r = arrangePhotos(
      [
        p("sign", { kind: "sign", w: 440, h: 147 }),
        p("hiring1", { kind: "graphic", w: 236, h: 207 }),
        p("hiring2", { kind: "graphic", w: 236, h: 207 }),
        p("award", { kind: "award", w: 319, h: 340 }),
        p("unit1", { w: 660, h: 515 }),
        p("unit2", { w: 680, h: 517 }),
      ],
      "sign",
    );
    expect(r.hero).toBe("");
    expect(r.ordered.sort()).toEqual(["unit1", "unit2"]);
  });
});
