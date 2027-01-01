import { DRAWN_ALPHA } from '../passthrough.ts';
import { OVERLAPS_SPEC, type OverlapReading, type OverlapsFile, type PairTotal } from './types.ts';

/** The reading's file name inside a set's frame directory. */
export const OVERLAPS_FILE = 'overlaps.json';

/** An outline plate's file name for frame `index`: `overlaps-f0007.png`, zero-padded as the frames are. */
export function overlapsPlateFile(index: number): string {
  return `overlaps-f${String(index).padStart(4, '0')}.png`;
}

/** What `overlaps.json` states its numbers mean — the one wording the file and the docs share. */
export const OVERLAPS_RULE =
  "the slot drawn later covers the earlier one: per frame every piece is rasterised in that frame's draw order on the render's own viewport, and a pixel a slot draws where earlier slots already drew counts one for each (earlier, later) pair; under is the earlier-drawn slot, over the later";

/** The file for one frame set. */
export function overlapsFileOf(animation: string | null, fps: number, skin: string | undefined, reading: OverlapReading): OverlapsFile {
  return {
    spec: OVERLAPS_SPEC,
    animation,
    ...(skin === undefined ? {} : { skin }),
    fps,
    reading: { drawnAlpha: DRAWN_ALPHA, unit: 'frame pixels', rule: OVERLAPS_RULE },
    frames: reading.frames,
    pairs: reading.pairs,
  };
}

/** The file's text: two-space JSON and a newline, so one build and one request are one byte sequence. */
export function overlapsText(file: OverlapsFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** `n` with a comma between thousands, written out rather than asked of a locale: `1840` → `1,840`. */
export function groupedPx(n: number): string {
  const digits = String(n);
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return out;
}

/** Inclusive runs as the line prints them: `12–41, 50`. */
function runsText(runs: ReadonlyArray<[number, number]>): string {
  return runs.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');
}

/** Where a line is: the animation, or the setup pose for a skeleton with none. */
const whereOf = (animation: string | null): string => (animation === null ? 'the setup pose' : JSON.stringify(animation));

/** The line for one varying pair: `OVERLAP "<under>" under "<over>": frames 12–41 (30 of 224), covered up to 1,840 px at frame 27`. */
export function overlapLine(animation: string | null, pair: PairTotal): string {
  return (
    `${whereOf(animation)}: OVERLAP "${pair.under}" under "${pair.over}": frames ${runsText(pair.runs)} (${pair.frames} of ${pair.of}), ` +
    `covered up to ${groupedPx(pair.most.px)} px at frame ${pair.most.index}`
  );
}

/** The one line for a set's static layering, or `null` when it has none. */
export function staticLine(animation: string | null, pairs: readonly PairTotal[]): string | null {
  const k = pairs.filter((p) => !p.varies).length;
  if (k === 0) return null;
  return (
    `${whereOf(animation)}: ${k} pair(s) cover on every frame by the same pixels, or with the slot in front drawn wholly on the one behind — ` +
    `layering the motion does not move; ${OVERLAPS_FILE} lists them`
  );
}
