import { resolve, relative, isAbsolute, basename, join, dirname } from 'node:path';
import { CheckError } from './error.ts';
import { FRAMES_SIDECAR, type FramesSidecar, FRAMES_SPEC } from '../render_shared.ts';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { type Plate, readPlate } from '../../tools/plate.ts';

// ---------------------------------------------------------------------------
// the reference side — frames only, and mechanically so
// ---------------------------------------------------------------------------

/**
 * The honesty invariant, as a function: this path is a frame under `--frames`.
 *
 * Every reference-side read in this module goes through it, which is what makes
 * "`check` reads only PNG frames" a property of the code rather than a claim in
 * a comment — a path that climbs out of the frames directory, or that is neither
 * a PNG nor the sidecar, throws with both paths named. It is exported so the
 * selftest can make it fire: an invariant nobody has seen refuse anything is not
 * an invariant.
 */
export function assertFrameReadable(framesRoot: string, path: string): void {
  const abs = resolve(path);
  const inside = relative(resolve(framesRoot), abs);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw new CheckError(`${abs} is outside --frames ${resolve(framesRoot)}; check reads frames and nothing else`);
  }
  const name = basename(abs);
  if (!name.endsWith('.png') && name !== FRAMES_SIDECAR) {
    throw new CheckError(
      `${abs} is neither a .png frame nor ${FRAMES_SIDECAR}; check never reads a reference skeleton — see src/check.ts`,
    );
  }
}

function readFrameFile(framesRoot: string, path: string): Buffer {
  assertFrameReadable(framesRoot, path);
  return readFileSync(resolve(path));
}

/** Where a frames directory's sidecar is, and which of its sets `--frames` selected. */
interface Located {
  /** The skeleton root — where `frames.json` sits. */
  root: string;
  sidecar: FramesSidecar | null;
  /** Set directories to compare; empty means "every set in the sidecar". */
  only: string[];
}

/**
 * Resolve `--frames <dir>`: either a skeleton root holding the sidecar, or one
 * animation directory inside one.
 */
export function locateFrames(framesDir: string): Located {
  const dir = resolve(framesDir);
  if (!existsSync(dir)) throw new CheckError(`no frames directory at ${dir}`);
  if (existsSync(join(dir, FRAMES_SIDECAR))) {
    return { root: dir, sidecar: readSidecar(dir), only: [] };
  }
  const parent = dirname(dir);
  if (existsSync(join(parent, FRAMES_SIDECAR))) {
    const sidecar = readSidecar(parent);
    const name = basename(dir);
    if (sidecar.sets.some((s) => s.dir === name)) {
      return { root: parent, sidecar, only: [name] };
    }
  }
  return { root: dir, sidecar: null, only: [] };
}

function readSidecar(root: string): FramesSidecar {
  const path = join(root, FRAMES_SIDECAR);
  const raw = readFrameFile(root, path).toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CheckError(`${path}: expected valid JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CheckError(`${path}: expected a frame set object`);
  }
  // Before the spec, because it is the more specific answer: a `check --out`
  // directory carries this build's own spec, and what is wrong with it is not
  // its version but what it is a picture OF — see `COMPARISON_FIELD`.
  if (Object.prototype.hasOwnProperty.call(parsed, COMPARISON_FIELD)) {
    throw new CheckError(
      `${path} carries ${JSON.stringify(COMPARISON_FIELD)}: it was written by \`rigc check ` +
        '--out`, and a check\'s pictures are a comparison, not a reference frame set — each one holds a reference ' +
        'pane, but the file is four panes and a table. Point --frames at the frames that comparison was made ' +
        `against, which its ${JSON.stringify(COMPARISON_FIELD)}.frames names.`,
    );
  }
  const sidecar = parsed as FramesSidecar;
  if (sidecar.spec !== FRAMES_SPEC) {
    throw new CheckError(
      `${path} declares spec ${JSON.stringify(sidecar.spec)}; this build reads ${FRAMES_SPEC}`,
    );
  }
  if (!Array.isArray(sidecar.sets)) throw new CheckError(`${path}: expected a sets array`);
  return sidecar;
}

/** The `f0000.png` frames in a directory, by index, in index order. */
export function framesOnDisk(root: string, dir: string): Array<{ index: number; file: string }> {
  const abs = join(root, dir);
  if (!existsSync(abs)) throw new CheckError(`no frame directory at ${abs}`);
  const out: Array<{ index: number; file: string }> = [];
  for (const name of readdirSync(abs)) {
    const m = /^f(\d+)\.png$/.exec(name);
    if (!m) continue;
    out.push({ index: Number(m[1]), file: join(abs, name) });
  }
  out.sort((a, b) => a.index - b.index);
  return out;
}

export function readPlateFrom(root: string, file: string): Plate {
  readFrameFile(root, file); // the guard; readPlate does the decoding
  return readPlate(file);
}

/**
 * The field of a `frames.json` that says the directory is `check --out`'s
 * pictures and not a frame set — see `src/checkpics.ts`. `check --frames`
 * refuses a sidecar carrying it, by this name.
 */
export const COMPARISON_FIELD = 'comparison';
