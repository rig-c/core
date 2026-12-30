import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { OVERLAP_PLATE } from '../../../fixtures/public.ts';
import { isRenderRunRecord } from '../../../src/cli/run_stamp.ts';
import { OVERLAPS_FILE, type OverlapsFile } from '../../../src/overlaps.ts';
import { FRAMES_SIDECAR, type FramesSidecar, type Viewport } from '../../../src/render.ts';

/** The overlap probe's sets and the arm's x at a time; every one is `OVERLAP_PLATE`'s numbers alone. */
export const OVERLAP_PROBE_SETS = {
  cross: (t: number) => OVERLAP_PLATE.from + ((OVERLAP_PLATE.to - OVERLAP_PLATE.from) * t) / OVERLAP_PLATE.duration,
  cross_behind: (t: number) => OVERLAP_PLATE.from + ((OVERLAP_PLATE.to - OVERLAP_PLATE.from) * t) / OVERLAP_PLATE.duration,
  still: (_t: number) => OVERLAP_PLATE.from,
} as const;
export const OVERLAP_PROBE_DURATIONS: Record<keyof typeof OVERLAP_PROBE_SETS, number> = { cross: OVERLAP_PLATE.duration, cross_behind: OVERLAP_PLATE.duration, still: 1 };

/** The probe's render size: big enough that the arm spans a dozen pixels and more. */
export const OVERLAP_PROBE_MAX = 160;

/** One frame's derived covered area: the pixel count and box `[x0, y0, x1, y1]` (inclusive), or `null` box when nothing is covered. */
export interface OverlapProbeFrame {
  px: number;
  box: [number, number, number, number] | null;
  /** Pixels whose drawn state moves when the texel coordinates move by 1e-4 — the probe's numbers on a boundary. */
  fragile: number;
}

/**
 * Whether a plate of `w` × `h` texels with a transparent margin of `margin`
 * (none when 0) is drawn at texel point (tx, ty) — derived here, not read off
 * the renderer: the page is the plate, sampled bilinearly at the texel point
 * less half a texel with its taps clamped to the plate, so its alpha is the
 * product of two one-dimensional ramps, and a pixel is drawn at half opacity
 * (127.5 of 255, which rounds to `DRAWN_ALPHA`) or more.
 */
function overlapProbeDrawn(tx: number, ty: number, w: number, h: number, margin: number): boolean {
  if (tx < 0 || tx > w || ty < 0 || ty > h) return false;
  const ramp = (t: number, n: number): number => {
    const c = t - 0.5;
    const i = Math.floor(c);
    const at = (k: number): number => {
      const j = Math.max(0, Math.min(n - 1, k));
      return j >= margin && j <= n - 1 - margin ? 1 : 0;
    };
    return at(i) + (at(i + 1) - at(i)) * (c - i);
  };
  return 255 * ramp(tx, w) * ramp(ty, h) >= 127.5;
}

/**
 * One frame of the probe, derived from `OVERLAP_PLATE` and the frame grid alone:
 * every pixel centre of the grid carried to the world (`minX + (x + ½) / scale`,
 * `maxY − (y + ½) / scale`), then into each plate's texels — a region slid, not
 * turned, so its texel point is the world point less its top-left corner, y
 * flipped — and counted when both the body and the arm draw it.
 */
function overlapProbeFrame(viewport: Viewport, armX: number): OverlapProbeFrame {
  const { body, arm, margin, bodyAt, armY } = OVERLAP_PLATE;
  const out: OverlapProbeFrame = { px: 0, box: null, fragile: 0 };
  const both = (wx: number, wy: number): boolean =>
    overlapProbeDrawn(wx - (bodyAt[0] - body.width / 2), bodyAt[1] + body.height / 2 - wy, body.width, body.height, margin) &&
    overlapProbeDrawn(wx - (armX - arm.width / 2), armY + arm.height / 2 - wy, arm.width, arm.height, margin);
  for (let y = 0; y < viewport.height; y++) {
    for (let x = 0; x < viewport.width; x++) {
      const wx = viewport.minX + (x + 0.5) / viewport.scale;
      const wy = viewport.maxY - (y + 0.5) / viewport.scale;
      const here = both(wx, wy);
      for (const [dx, dy] of [[1e-4, 0], [-1e-4, 0], [0, 1e-4], [0, -1e-4]]) if (both(wx + dx, wy + dy) !== here) out.fragile++;
      if (!here) continue;
      out.px++;
      out.box = out.box === null ? [x, y, x, y] : [Math.min(out.box[0], x), Math.min(out.box[1], y), Math.max(out.box[2], x), Math.max(out.box[3], y)];
    }
  }
  return out;
}

/** A set's derived frames at `fps` on `viewport`. */
export function overlapProbeFrames(set: keyof typeof OVERLAP_PROBE_SETS, fps: number, viewport: Viewport): OverlapProbeFrame[] {
  const out: OverlapProbeFrame[] = [];
  for (let i = 0; i <= Math.round(OVERLAP_PROBE_DURATIONS[set] * fps); i++) out.push(overlapProbeFrame(viewport, OVERLAP_PROBE_SETS[set](i / fps)));
  return out;
}

/** The line the derived frames say `render --overlaps` prints for one pair, built here rather than by `overlapLine`. */
export function overlapProbeLine(set: string, under: string, over: string, frames: readonly OverlapProbeFrame[]): string {
  const on = frames.flatMap((f, i) => (f.px > 0 ? [i] : []));
  const runs: string[] = [];
  for (let k = 0; k < on.length; ) {
    let j = k;
    while (j + 1 < on.length && on[j + 1] === on[j] + 1) j++;
    runs.push(j === k ? String(on[k]) : `${on[k]}–${on[j]}`);
    k = j + 1;
  }
  let most = on[0];
  for (const i of on) if (frames[i].px > frames[most].px) most = i;
  const px = String(frames[most].px).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `"${set}": OVERLAP "${under}" under "${over}": frames ${runs.join(', ')} (${on.length} of ${frames.length}), covered up to ${px} px at frame ${most}`;
}

export type OverlapFiles = ReadonlyMap<string, OverlapsFile>;

/**
 * One crossing set's reading against the derived frames: exactly one moving
 * pair, `under` under `over`, on exactly the derived frames with each frame's
 * derived pixel count and box, the turned-round pair absent, and the two
 * backdrop pairs static.
 */
export function overlapCrossFaults(files: OverlapFiles, set: 'cross' | 'cross_behind', under: string, over: string, want: readonly OverlapProbeFrame[]): string[] {
  const file = files.get(set);
  if (file === undefined) return [`no ${OVERLAPS_FILE} for "${set}"`];
  const faults: string[] = [];
  const moving = file.pairs.filter((p) => p.varies).map((p) => `${p.under}<${p.over}`);
  if (JSON.stringify(moving) !== JSON.stringify([`${under}<${over}`])) faults.push(`"${set}" reads the moving pair(s) [${moving.join(', ')}], the probe's numbers give exactly ["${under}" under "${over}"]`);
  const stillPairs = file.pairs.filter((p) => !p.varies).map((p) => `${p.under}<${p.over}`).sort();
  if (JSON.stringify(stillPairs) !== JSON.stringify(['stage<arm', 'stage<body'])) faults.push(`"${set}" reads the static pair(s) [${stillPairs.join(', ')}], required the stage under the arm and under the body`);
  for (let i = 0; i < want.length; i++) {
    const got = file.frames[i]?.pairs.find((p) => p.under === under && p.over === over);
    const turned = file.frames[i]?.pairs.find((p) => p.under === over && p.over === under);
    if (turned !== undefined) faults.push(`"${set}" frame ${i} reads "${over}" under "${under}" — the draw order puts "${under}" first`);
    if (want[i].px === 0 && got !== undefined) faults.push(`"${set}" frame ${i} reads ${got.px} px covered, the probe's numbers cover none`);
    if (want[i].px > 0 && (got === undefined || got.px !== want[i].px || JSON.stringify(got.box) !== JSON.stringify(want[i].box))) {
      faults.push(`"${set}" frame ${i} reads ${JSON.stringify(got && { px: got.px, box: got.box })}, the probe's numbers give ${JSON.stringify({ px: want[i].px, box: want[i].box })}`);
    }
  }
  return faults;
}

/** OX03's reading: the arm held clear of the body covers nothing that moves — every pair static, none of the two slots' pairs present. */
export function overlapStillFaults(files: OverlapFiles): string[] {
  const file = files.get('still');
  if (file === undefined) return [`no ${OVERLAPS_FILE} for "still"`];
  const faults: string[] = [];
  const moving = file.pairs.filter((p) => p.varies);
  if (moving.length > 0) faults.push(`"still" reads moving pair(s) [${moving.map((p) => `"${p.under}" under "${p.over}"`).join(', ')}], required none — the arm never reaches the body`);
  if (file.pairs.some((p) => [p.under, p.over].includes('arm') && [p.under, p.over].includes('body'))) faults.push('"still" reads a pair of the arm and the body, which never draw on one pixel');
  if (file.pairs.filter((p) => !p.varies).length !== 2) faults.push(`"still" reads ${file.pairs.filter((p) => !p.varies).length} static pair(s), required 2 — the stage under each`);
  return faults;
}

/** Two readings of the same sets, byte for byte: the names of the sets whose texts differ. */
export function overlapByteFaults(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>, what: string): string[] {
  const faults: string[] = [];
  for (const set of Object.keys(OVERLAP_PROBE_SETS)) if (a.get(set) === undefined || a.get(set) !== b.get(set)) faults.push(`"${set}": ${what}`);
  return faults;
}

/** The files a render wrote under `root`, relative, sorted. */
export const overlapTreeFiles = (root: string): string[] => (existsSync(root) ? readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort() : []);

/**
 * OX05's reading: a run without the flag (`plain`) beside one with it
 * (`flagged`): the flagged run adds exactly the overlap files, every other
 * file is the plain run's bytes — `frames.json` once each set's `overlaps`
 * record is taken off — and the plain run wrote no overlap file and printed
 * no overlap line.
 */
export function overlapNoFlagFaults(plain: string, plainOut: string, flagged: string, wantExtra: readonly string[]): string[] {
  const faults: string[] = [];
  const plainFiles = overlapTreeFiles(plain);
  const extra = overlapTreeFiles(flagged).filter((f) => !plainFiles.includes(f));
  if (JSON.stringify(extra) !== JSON.stringify([...wantExtra].sort())) faults.push(`render --overlaps wrote [${extra.join(', ')}] beyond the plain render's files, required [${[...wantExtra].sort().join(', ')}]`);
  for (const f of plainFiles) {
    if (f === FRAMES_SIDECAR) {
      const flaggedSidecar = JSON.parse(readFileSync(join(flagged, f), 'utf8')) as FramesSidecar;
      for (const set of flaggedSidecar.sets) delete set.overlaps;
      if (`${JSON.stringify(flaggedSidecar, null, 2)}\n` !== readFileSync(join(plain, f), 'utf8')) faults.push(`${f} differs between the plain render and render --overlaps beyond each set's "overlaps" record`);
    } else if (!existsSync(join(flagged, f)) || !readFileSync(join(plain, f)).equals(readFileSync(join(flagged, f)))) faults.push(`${f} differs between the plain render and render --overlaps`);
  }
  if (/\.\.\s+overlap\s/.test(plainOut) || plainFiles.some((f) => f.endsWith(OVERLAPS_FILE) || /overlaps-f\d{4}\.png$/.test(f))) faults.push('the run without --overlaps printed an overlap line or wrote an overlap file');
  if (/"overlaps"/.test(existsSync(join(plain, FRAMES_SIDECAR)) ? readFileSync(join(plain, FRAMES_SIDECAR), 'utf8') : '')) faults.push(`the run without --overlaps wrote an "overlaps" record into ${FRAMES_SIDECAR}`);
  return faults;
}

/** OX06's reading: each command exits 2 naming the refusal, and writes nothing. */
export function overlapRefusalFaults(runs: ReadonlyArray<{ args: string; status: number | null; stderr: string; said: string; wrote: boolean }>): string[] {
  const faults: string[] = [];
  for (const run of runs) {
    if (run.status !== 2 || !run.stderr.includes(run.said)) faults.push(`${run.args}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${run.said}"`);
    if (run.wrote) faults.push(`${run.args} was refused and still wrote its output directory`);
  }
  return faults;
}
