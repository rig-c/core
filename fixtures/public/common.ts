import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Plate, type RGBA } from '../../tools/plate.ts';

/** Everything `compile()` needs, plus where the fixture put itself. */
export interface Fixture {
  /** The rig spec's `name`, which is also what the validator reports. */
  rig: string;
  dir: string;
  rigPath: string;
  motionPath: string;
  manifestPath: string;
  outDir: string;
}

export const INK: RGBA = [24, 28, 36, 255];
export const PAPER: RGBA = [206, 212, 226, 255];
const ACCENT: RGBA = [198, 96, 72, 255];

/**
 * A checkerboard plate with its name across it.
 *
 * The checker is not decoration: a flat fill would make a wrong UV mapping
 * invisible, and half the point of a fixture is that a defect in the geometry
 * has somewhere to show up. `PLACEHOLDER` is burned in for the same reason it is
 * in every other synthetic plate in this project — so that no image from here can
 * ever be mistaken for a rendered part.
 */
export function writePlate(path: string, width: number, height: number, label: string, opaque = false): void {
  const plate = new Plate(width, height);
  const cell = 8;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const on = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
      plate.set(x, y, on ? PAPER : INK);
    }
  }
  plate.frame(0, 0, width, height, 1, ACCENT);
  if (height >= 20) plate.textCentred(label.toUpperCase().slice(0, 18), width / 2, Math.max(2, height / 2 - 10), 1, ACCENT);
  if (height >= 34) plate.textCentred('PLACEHOLDER', width / 2, Math.max(12, height / 2 + 2), 1, ACCENT);
  if (!opaque) {
    // A transparent margin, so an overlay part is genuinely an overlay: it has
    // to carry alpha or A19 is measuring a rectangle that would paint over the
    // base plate it is supposed to sit on.
    plate.maskAlpha((x, y) => (x < 2 || y < 2 || x >= width - 2 || y >= height - 2 ? 0 : 255));
  }
  plate.writePng(path);
}

export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** A convex-ish octagon inscribed in a window, in CROP pixels, y down. */
export function octagon(x: number, y: number, w: number, h: number, inset: number): Array<[number, number]> {
  const l = x + inset;
  const r = x + w - inset;
  const t = y + inset;
  const b = y + h - inset;
  const mx = x + w / 2;
  const my = y + h / 2;
  const dx = (r - l) / 4;
  const dy = (b - t) / 4;
  return [
    [mx - dx, t],
    [mx + dx, t],
    [r, my - dy],
    [r, my + dy],
    [mx + dx, b],
    [mx - dx, b],
    [l, my + dy],
    [l, my - dy],
  ];
}

let root: string | null = null;
let parent: string | null = null;

/**
 * Make the fixture root inside `dir` rather than in the system temp directory
 * — the selftest's run root (issue #1137), which the selftest removes when it
 * exits, so the fixtures leave nothing behind. Named before the first fixture
 * is made, or refused: a root already made elsewhere would be left behind.
 */
export function placeFixturesUnder(dir: string): void {
  if (root !== null) throw new Error(`placeFixturesUnder(${dir}): the fixture root ${root} is already made`);
  parent = dir;
}

/** One temp root for the whole run, so a failed run leaves one directory to read. */
function fixtureRoot(): string {
  if (root === null) root = mkdtempSync(join(parent ?? tmpdir(), 'rigc-fixtures-'));
  return root;
}

export function makeDir(name: string): string {
  const dir = join(fixtureRoot(), name);
  mkdirSync(join(dir, 'plates'), { recursive: true });
  mkdirSync(join(dir, 'parts'), { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// overlay_probe
// ---------------------------------------------------------------------------

/**

/** A fixture with no manifest: the rig spec states everything, and `imagesDir` is where its art is. */
export interface SpecOnlyFixture {
  rig: string;
  dir: string;
  rigPath: string;
  motionPath: string;
  imagesDir: string;
  outDir: string;
}
