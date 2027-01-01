import { DRAWN_ALPHA, type PairReading, type PassBox, type PassDepth, type PassFrameReading, PASS_THROUGH_RUN, PASS_THROUGH_SPEC, type PassThroughFile, PassThroughError } from './types.ts';

/** What `pass-through.json` states its numbers mean — the one wording the file and the docs share. */
export const PASS_THROUGH_READING: PassThroughFile['reading'] = {
  read: "a frame is read when both slots draw and the cloth slot draws over the leg slot in that frame's draw order; a frame where the leg draws over the cloth is not read",
  drawn: `a point is drawn when the renderer paints it at ${DRAWN_ALPHA} of 255 or more (half opacity) — the slot's art through its page, tint included`,
  rows:
    "the cloth's rows are cells of one texel of its drawing at its setup pose (the rest table's vertices), on multiples of that texel from the world origin; on each side its corner is the outermost drawn cell in the lower half of its drawn rows, the lowest on a tie, and the rows from the corner up to its top are read",
  run: "on a read row, the number of steps outward from the outermost drawn cell's centre as the frame poses it — in world units, along the setup pose's outward direction carried to the frame by the cloth triangle holding that centre — whose world point the leg draws, up to the first it does not: how far the leg's outline passes the cloth's. A step (cell) is one texel of the coarser of the two drawings at the setup pose, in world units; depth is the run times the step",
  passes: `a frame passes through when some read row's run is ${PASS_THROUGH_RUN} steps or more — more than the one step an outline is resolved to`,
  box: "a passing frame's box is [minX, minY, maxX, maxY] in world units (y up) over both ends of every run of that frame that reaches the line — the cloth's outline and the run's far end",
};

/** The file for one frame set. */
export function passThroughFileOf(animation: string | null, fps: number, skin: string | undefined, pairs: PairReading[]): PassThroughFile {
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(1 / fps)) {
    throw new PassThroughError(`pass-through report fps ${fps}: expected a finite positive rate with a finite frame interval`);
  }
  return { spec: PASS_THROUGH_SPEC, animation, ...(skin === undefined ? {} : { skin }), fps, reading: PASS_THROUGH_READING, pairs };
}

/** The file's text: two-space JSON and a newline, so one build and one request are one byte sequence. */
export function passThroughText(file: PassThroughFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Ascending indices as runs: `[3, 4, 5, 9]` → `3-5, 9`. */
function indexRuns(indices: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < indices.length; ) {
    let j = i;
    while (j + 1 < indices.length && indices[j + 1] === indices[j] + 1) j++;
    out.push(j === i ? String(indices[i]) : `${indices[i]}-${indices[j]}`);
    i = j + 1;
  }
  return out.join(', ');
}

/** `x` rounded to hundredths away from the box's inside, so the printed box holds what the exact one does. */
const outward = (x: number, up: boolean): string => ((up ? Math.ceil(x * 100) : Math.floor(x * 100)) / 100).toFixed(2);

/** A box as the lines print it, rounded outward to hundredths: `x [x0, x1] y [y0, y1] (w × h)`. */
function boxText([x0, y0, x1, y1]: PassBox): string {
  return `x [${outward(x0, false)}, ${outward(x1, true)}] y [${outward(y0, false)}, ${outward(y1, true)}] (${(x1 - x0).toFixed(2)} × ${(y1 - y0).toFixed(2)})`;
}

/** A depth as the lines print it: `D units (C cells of T)`. */
function depthText(d: PassDepth): string {
  return `${d.depth.toFixed(2)} units (${d.cells} step(s) of ${d.cell.toFixed(4)}) on its ${d.side} side`;
}

/**
 * The summary line for one pair over one set — printed for every pair, so a pair
 * that reads 0 says so and says whether it was read at all.
 */
export function passSummaryLine(animation: string | null, fps: number, pair: PairReading): string {
  const where = animation === null ? 'the setup pose' : JSON.stringify(animation);
  const head = `${where}: cloth "${pair.cloth}" over leg "${pair.leg}"`;
  if (pair.drawn === 0) return `${head}: the two slots draw together on no frame — nothing read`;
  if (pair.over === 0) {
    const why = pair.cloth === pair.leg ? 'a slot does not draw over itself' : `"${pair.leg}" draws over "${pair.cloth}" wherever both draw`;
    return `${head}: the cloth draws over the leg on 0 of ${pair.drawn} frame(s) both draw (${why}) — nothing read`;
  }
  const frames = pair.frames.map((f) => f.index);
  const deepest = pair.deepest as PassDepth;
  return (
    `${head} passes through on ${frames.length} of ${pair.over} frame(s) read${frames.length === 0 ? '' : ` [${indexRuns(frames)}]`} at ${fps} fps; ` +
    `deepest frame ${deepest.index} (t=${deepest.time.toFixed(4)}s): ${depthText(deepest)}`
  );
}

/** The line for one frame that passes through: the frame, the pair, the depth and the world box. */
export function passFrameLine(animation: string | null, pair: PairReading, frame: PassFrameReading): string {
  const where = animation === null ? 'the setup pose' : JSON.stringify(animation);
  return (
    `${where} frame ${frame.index} (t=${frame.time.toFixed(4)}s): cloth "${pair.cloth}" over leg "${pair.leg}" by ${depthText(frame)}, ` +
    `${frame.rows} row(s), in world box ${boxText(frame.box)}`
  );
}
