/**
 * image-dims.ts — read an image's width and height from its first bytes (PNG, JPEG, GIF, WebP), no image library.
 * Used to keep a tiny or wrongly shaped picture out of a sample site's big slots (2 Dec 2026).
 *
 * Inputs:  the image bytes
 * Outputs: { w, h } or null when the format isn't recognised
 * Used by: lib/services/photo-selector.ts (pure; tests in image-dims.test.ts)
 */

export interface Dims {
  w: number;
  h: number;
}

const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u24le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

export function imageSize(b: Uint8Array): Dims | null {
  if (b.length < 24) return null;
  // PNG: signature, then the IHDR chunk.
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") {
    return { w: u32be(b, 16), h: u32be(b, 20) };
  }
  // GIF
  if (ascii(b, 0, 3) === "GIF") return { w: u16le(b, 6), h: u16le(b, 8) };
  // WebP: RIFF....WEBP + VP8 / VP8L / VP8X
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const kind = ascii(b, 12, 4);
    if (kind === "VP8X" && b.length >= 30) return { w: u24le(b, 24) + 1, h: u24le(b, 27) + 1 };
    if (kind === "VP8L" && b.length >= 25) {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8 " && b.length >= 30) return { w: u16le(b, 26) & 0x3fff, h: u16le(b, 28) & 0x3fff };
    return null;
  }
  // JPEG: walk the markers to the first SOFn frame header.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) {
        o++;
        continue;
      }
      const m = b[o + 1];
      if (m === 0xff) {
        o++;
        continue;
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        o += 2;
        continue;
      }
      const len = u16be(b, o + 2);
      const isSof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
      if (isSof) return { w: u16be(b, o + 7), h: u16be(b, o + 5) };
      o += 2 + len;
    }
    return null;
  }
  return null;
}
