import { PNG_SIGNATURE, pngChunk, Plate } from '../../tools/plate.ts';
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

/** Palette and pixel plan for one synthetic part, in a colour type `Plate` cannot write. */
interface TypedPng {
  /** 0 greyscale, 2 truecolour, 3 indexed. Types 4 and 6 come from `Plate` instead. */
  colourType: 0 | 2 | 3;
  /** Emit a `tRNS` chunk: a palette alpha table for type 3, one invisible colour for 0 and 2. */
  trns: boolean;
}

/**
 * Write an 8-bit PNG in a colour type `tools/plate.ts` does not produce.
 *
 * The pixels are a checkerboard for the same reason every other fixture's are —
 * a flat fill hides a wrong mapping — but nothing here is measured. The only
 * load-bearing property is the chunk list: which colour type the IHDR declares,
 * and whether a `tRNS` chunk sits between `PLTE` and `IDAT` where the spec puts
 * it. That is exactly the surface `readPngInfo` reads and A19 judges.
 */
function writeTypedPng(path: string, width: number, height: number, spec: TypedPng): void {
  const samples = spec.colourType === 2 ? 3 : 1;
  const stride = width * samples + 1;
  const raw = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none, as `encodePng` does
    for (let x = 0; x < width; x++) {
      const on = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0;
      const at = y * stride + 1 + x * samples;
      if (spec.colourType === 3) {
        // Palette index 0 is the entry `tRNS` makes invisible, so the "off"
        // squares are the transparent ones when a tRNS chunk is present.
        raw[at] = on ? 1 : 0;
      } else if (spec.colourType === 0) {
        raw[at] = on ? 220 : 30;
      } else {
        raw[at] = on ? 220 : 30;
        raw[at + 1] = on ? 210 : 40;
        raw[at + 2] = on ? 200 : 50;
      }
    }
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = spec.colourType;
  const parts: Uint8Array[] = [PNG_SIGNATURE, pngChunk('IHDR', ihdr)];
  if (spec.colourType === 3) {
    parts.push(pngChunk('PLTE', new Uint8Array([30, 40, 50, 220, 210, 200])));
    // One alpha byte per palette entry, shortest-first: entry 0 invisible.
    if (spec.trns) parts.push(pngChunk('tRNS', new Uint8Array([0])));
  } else if (spec.trns) {
    // One colour declared invisible: a 16-bit sample per channel, big-endian.
    parts.push(
      pngChunk('tRNS', spec.colourType === 0 ? new Uint8Array([0, 30]) : new Uint8Array([0, 30, 0, 40, 0, 50])),
    );
  }
  parts.push(pngChunk('IDAT', new Uint8Array(deflateSync(raw, { level: 9 }))));
  parts.push(pngChunk('IEND', new Uint8Array(0)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  writeFileSync(path, out);
}

/**
 * Write a greyscale+alpha (colour type 4) PNG — the file that always passed.
 *
 * `Plate` cannot write this one either, and it is not a `TypedPng`: it carries a
 * real per-pixel alpha channel rather than a `tRNS` chunk, which is the whole
 * point of having it here.
 */
function writeGreyAlphaPng(path: string, width: number, height: number): void {
  const stride = width * 2 + 1;
  const raw = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < width; x++) {
      const at = y * stride + 1 + x * 2;
      raw[at] = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? 220 : 30;
      raw[at + 1] = x < 2 || y < 2 || x >= width - 2 || y >= height - 2 ? 0 : 255;
    }
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 4;
  const parts = [
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array(deflateSync(raw, { level: 9 }))),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  writeFileSync(path, out);
}

/**
 * An RGBA file (colour type 6) at full alpha everywhere except the one texel
 * `clearAt` names, which is alpha 0; `null` names none. The header of every such
 * file says "can be transparent" — the texels are what differ.
 */
function writeSolidRgbaPng(path: string, width: number, height: number, clearAt: [number, number] | null): void {
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plate.set(x, y, [120, 90, 60, 255]);
  if (clearAt !== null) plate.set(clearAt[0], clearAt[1], [120, 90, 60, 0]);
  plate.writePng(path);
}

export { writeGreyAlphaPng, writeSolidRgbaPng, writeTypedPng };
