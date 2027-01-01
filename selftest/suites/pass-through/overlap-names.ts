import { overlapsOf, plateParticipants, type FramePair, type OverlapFrame, type PairTotal } from '../../../src/overlaps.ts';
import { Plate } from '../../../tools/plate.ts';
import { probeDetail } from '../../support/report.ts';

/** OX10 — distinct pairs with the same old NUL-delimited key. Both pairs cover on frame 0; only the static one covers on frame 1. */
export function runOverlapNameControl(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const page = new Plate(1, 1);
  page.set(0, 0, [255, 255, 255, 255]);
  const viewport = { minX: 0, minY: 0, maxX: 3, maxY: 1, scale: 1, width: 3, height: 1 };
  const piece = (slot: string, x0: number, x1: number): OverlapFrame['pieces'][number] => ({
    slot, page: 'pixel', kind: 'region', tint: [1, 1, 1, 1],
    world: [x1, 0, x0, 0, x0, 1, x1, 1], uvs: [1, 1, 0, 1, 0, 0, 1, 0],
  });
  const still = [piece('a', 0, 1), piece('b\u0000c', 0, 1)];
  const moving = [piece('a\u0000b', 1, 3), piece('c', 1, 3)];
  const frames: OverlapFrame[] = [
    { index: 0, time: 0, pieces: [...still, ...moving] },
    { index: 1, time: 1, pieces: still },
  ];
  const reading = overlapsOf(frames, new Map([['pixel', page]]), viewport);
  const stillFrame: FramePair = { under: 'a', over: 'b\u0000c', px: 1, box: [0, 0, 0, 0] };
  const movingFrame: FramePair = { under: 'a\u0000b', over: 'c', px: 2, box: [1, 0, 2, 0] };
  const totals: PairTotal[] = [
    { under: 'a', over: 'b\u0000c', frames: 2, of: 2, runs: [[0, 1]], most: { index: 0, px: 1 }, inside: true, varies: false },
    { under: 'a\u0000b', over: 'c', frames: 1, of: 2, runs: [[0, 0]], most: { index: 0, px: 2 }, inside: true, varies: true },
  ];
  const probes: string[] = [];
  for (const [label, actual, expected] of [
    ['frame pairs', reading.frames.map((frame) => frame.pairs), [[stillFrame, movingFrame], [stillFrame]]],
    ['totals', reading.pairs, totals],
    ['plated frame indices', [...reading.plated.keys()], [0]],
    ['plate participants', plateParticipants(reading.pairs), ['a\u0000b', 'c']],
  ] as const) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) probes.push(`${label} are ${JSON.stringify(actual)}; required ${JSON.stringify(expected)}`);
  }
  const ok = probes.length === 0;
  say(
    'OX10_NUL_IN_SLOT_NAMES_KEEPS_PAIR_COUNTS_TOTALS_AND_PLATES_SEPARATE',
    ok,
    probeDetail(ok, probes, 'the static pair covers 1 pixel on both frames; the varying pair covers 2 pixels on frame 0, the only frame plated'),
    'issue #2008: two pairs whose names contain a NUL can share a delimited key and silently merge',
  );
}
