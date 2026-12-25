/**
 * deflate_reference — the inputs `src/deflate.ts` is held to, and what Bun
 * 1.4.5's own `deflateSync` wrote for each (issue #1860).
 *
 *   <bun 1.4.5> tools/deflate_reference.ts
 *
 * writes `tools/deflate_reference.base.json`: per input its length, the sha256
 * of the raw bytes and the sha256 of `deflateSync(raw, { level: 9 })`. It
 * refuses to run on any other runtime, because the file records that one. The
 * selftest's `png-deflate` suite generates the inputs again on whatever it runs
 * on and compares both hashes, so a generator that drifted and a deflate that
 * drifted read differently.
 *
 * The inputs are generated rather than committed, from integer arithmetic
 * alone, so every machine makes the same bytes. Two families:
 *
 * - `edge`: five kinds of content at lengths around the match limits and the
 *   16K, 32K and 64K boundaries of the window and the block buffers.
 * - `raster`: what `encodePng` deflates, scanlines of RGBA behind a filter
 *   byte, from an icon to a sheet of several megabytes.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

export const REFERENCE_FILE = join(import.meta.dirname, 'deflate_reference.base.json');
const REFERENCE_BUN = '1.4.5';

export interface DeflateReference {
  spec: 'deflate-reference/1';
  bun: string;
  /** `process.versions.zlib` there: the zlib-ng commit it was built with. */
  zlib: string;
  platform: string;
  call: string;
  inputs: Array<{ name: string; bytes: number; raw: string; deflated: string }>;
}

export interface DeflateInput {
  name: string;
  /** Made on demand: the set is tens of megabytes and one is wanted at a time. */
  make: () => Uint8Array;
}

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Bytes 0..255 from a 32-bit xorshift. */
function byteStream(seed: number): () => number {
  let x = seed;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 8) & 255;
  };
}

const EDGE_LENGTHS = [
  0, 1, 2, 3, 4, 5, 257, 258, 259, 261, 262, 4095, 16383, 16384, 16385, 32767, 32768, 32769, 65274, 65535, 65536, 65537, 131072,
];

const EDGE_KINDS: Record<string, (next: () => number) => (i: number) => number> = {
  zero: () => () => 0,
  random: (next) => () => next(),
  two: (next) => () => (next() < 128 ? 0 : 255),
  skew: (next) => (i) => (next() < 5 ? next() : (i >> 6) & 15),
  rgba: () => (i) => ((i & 3) === 3 ? 255 : (i >> 9) & 255),
};

/** The length each kind starts at: shorter ones are the same bytes as another kind's. */
const EDGE_KINDS_FROM: Record<string, number> = { zero: 0, random: 1, two: 2, skew: 6, rgba: 4 };

function edge(length: number, kind: string): Uint8Array {
  const at = EDGE_KINDS[kind](byteStream(0x9e3779b9 ^ length));
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = at(i);
  return out;
}

/** Overlapping shaded discs with a soft rim and a little grain on a transparent ground, as scanlines. */
function raster(width: number, height: number, discs: number, seed: number): Uint8Array {
  const next = byteStream(seed);
  const stride = width * 4 + 1;
  const out = new Uint8Array(height * stride);
  const least = Math.min(width, height);
  for (let d = 0; d < discs; d++) {
    const cx = (next() * width) >> 8;
    const cy = (next() * height) >> 8;
    const r = 4 + ((next() * least) >> 10);
    const colour = [next(), next(), next()];
    const grain = d % 3 === 0 ? 7 : 0;
    const rim = 2 * r;
    for (let y = Math.max(0, cy - r); y <= Math.min(height - 1, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++) {
        const inside = r * r - (x - cx) * (x - cx) - (y - cy) * (y - cy);
        if (inside <= 0) continue;
        const at = y * stride + 1 + x * 4;
        const shade = 255 - (((y - cy + r) * 96) / (2 * r + 1) | 0);
        for (let c = 0; c < 3; c++) out[at + c] = Math.min(255, ((colour[c] * shade) >> 8) + (next() & grain));
        out[at + 3] = Math.max(out[at + 3], inside >= rim ? 255 : ((inside * 255) / rim) | 0);
      }
    }
  }
  return out;
}

/** Width, height, discs. */
const RASTERS: ReadonlyArray<readonly [number, number, number]> = [
  [16, 16, 1],
  [64, 63, 3],
  [64, 64, 3],
  [90, 91, 4],
  [128, 128, 5],
  [160, 151, 6],
  [192, 192, 8],
  [256, 256, 10],
  [300, 420, 14],
  [512, 384, 20],
  [640, 640, 30],
  [1024, 768, 40],
  [1024, 1024, 60],
  [1500, 1100, 80],
  [1800, 1200, 120],
];

export function deflateInputs(): DeflateInput[] {
  const kinds = Object.keys(EDGE_KINDS);
  return [
    ...EDGE_LENGTHS.flatMap((length) =>
      kinds
        .filter((kind) => length >= EDGE_KINDS_FROM[kind])
        .map((kind) => ({ name: `edge ${kind} ${length}`, make: () => edge(length, kind) })),
    ),
    ...RASTERS.map(([width, height, discs], i) => ({
      name: `raster ${width}x${height}`,
      make: () => raster(width, height, discs, 0x1860 + i),
    })),
  ];
}

if (import.meta.main) {
  if (process.versions.bun !== REFERENCE_BUN) {
    console.error(`deflate_reference: this file records what Bun ${REFERENCE_BUN} writes, and this is Bun ${process.versions.bun}`);
    process.exit(2);
  }
  const reference: DeflateReference = {
    spec: 'deflate-reference/1',
    bun: process.versions.bun,
    zlib: process.versions.zlib,
    platform: `${process.platform}-${process.arch}`,
    call: 'node:zlib deflateSync(raw, { level: 9 })',
    inputs: deflateInputs().map(({ name, make }) => {
      const raw = make();
      return { name, bytes: raw.length, raw: sha256(raw), deflated: sha256(deflateSync(raw, { level: 9 })) };
    }),
  };
  writeFileSync(REFERENCE_FILE, `${JSON.stringify(reference, null, 2)}\n`);
  console.log(`${reference.inputs.length} inputs, ${new Set(reference.inputs.map((row) => row.raw)).size} distinct, ${REFERENCE_FILE}`);
}
