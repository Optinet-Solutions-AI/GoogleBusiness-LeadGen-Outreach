import { describe, expect, it } from "vitest";
import { imageSize } from "./image-dims";

function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

function jpeg(w: number, h: number): Uint8Array {
  // SOI, an APP0 segment of 16 bytes, then SOF0.
  const app0 = [0xff, 0xe0, 0, 16, ...new Array(14).fill(0)];
  const sof = [0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, ...new Array(9).fill(0)];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof]);
}

describe("imageSize", () => {
  it("reads a PNG", () => expect(imageSize(png(440, 147))).toEqual({ w: 440, h: 147 }));
  it("reads a JPEG after an APP segment", () => expect(imageSize(jpeg(1600, 1200))).toEqual({ w: 1600, h: 1200 }));
  it("reads a GIF", () => {
    const b = new Uint8Array(24);
    b.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x03, 0x58, 0x02]);
    expect(imageSize(b)).toEqual({ w: 800, h: 600 });
  });
  it("reads a WebP VP8X", () => {
    const b = new Uint8Array(30);
    b.set([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8X")]);
    // width-1 = 1599, height-1 = 1199 as 24-bit little endian
    b.set([1599 & 255, (1599 >> 8) & 255, 0, 1199 & 255, (1199 >> 8) & 255, 0], 24);
    expect(imageSize(b)).toEqual({ w: 1600, h: 1200 });
  });
  it("returns null for something that isn't an image", () => {
    expect(imageSize(new Uint8Array(Buffer.from("<html><body>not an image</body></html>")))).toBeNull();
  });
});
