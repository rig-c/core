import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GRID_MIN_PIXELS,
  INSPECT_COLOURS,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  inspectCandidate,
} from '../../../src/inspect.ts';
import { loadCandidate } from '../../../src/render_shared.ts';
import { BACKGROUND, PROTOCOL_FPS } from '../../../src/render.ts';
import { Plate } from '../../../tools/plate.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';

// ---------------------------------------------------------------------------
// inspect — a picture for an agent to read, and its legend (issue #1357)
// ---------------------------------------------------------------------------


/**
 * The inspect probe's chosen numbers. Every pixel the controls below expect is
 * derived from these by the one formula the legend states — never measured off
 * a run — and the box is chosen so each bone's origin and tip lands on a pixel
 * CENTRE (scale 2, a box corner at −20.25), so the floor that names a mark's
 * pixel has half a pixel of room either way.
 */
export const INSPECT_PROBE = {
  arm: { x: 20, y: 10, length: 40 },
  fore: { x: 30, rotation: 90, length: 20 },
  pin: { x: -10, y: -10 },
  box: { x: -20.25, y: -20.25, width: 100, height: 60 },
  max: 200,
  /** The animation's one track: `fore` turns this many degrees over one second. */
  turn: 90,
} as const;

/** Each bone's world origin and tip at the setup pose, from the spec's numbers by hand: root at 0, arm along +x, fore turned 90° on it. */
export function inspectProbeWorld(): Map<string, { origin: [number, number]; tip: [number, number] }> {
  const { arm, fore, pin } = INSPECT_PROBE;
  const foreOrigin: [number, number] = [arm.x + fore.x, arm.y];
  return new Map([
    ['root', { origin: [0, 0], tip: [0, 0] }],
    ['arm', { origin: [arm.x, arm.y], tip: [arm.x + arm.length, arm.y] }],
    ['fore', { origin: foreOrigin, tip: [foreOrigin[0], foreOrigin[1] + fore.length] }],
    ['pin', { origin: [pin.x, pin.y], tip: [pin.x, pin.y] }],
  ]);
}

/** The probe box's transform, written out: scale = max over the longer side, y turned over at the box's top. */
export function inspectProbePixel(wx: number, wy: number): [number, number] {
  const { box, max } = INSPECT_PROBE;
  const scale = max / Math.max(box.width, box.height);
  return [(wx - box.x) * scale, (box.y + box.height - wy) * scale];
}

export interface InspectProbe {
  /** The build `build --out` wrote: a model document beside it, so the core poses it. */
  outDir: string;
  /** The same rig built with --copy-images and its model document removed: posed by spine-core. */
  bareDir: string;
  work: string;
  built: string[];
}

/** The probe rig: four bones (one of length 0 off the root), two slots — one named for its bone — one animation and one declared axis. */
export function writeInspectProbe(): InspectProbe {
  const { arm, fore, pin, turn } = INSPECT_PROBE;
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'arm', parent: 'root', x: arm.x, y: arm.y, length: arm.length },
      { name: 'fore', parent: 'arm', x: fore.x, y: 0, rotation: fore.rotation, length: fore.length },
      { name: 'pin', parent: 'root', x: pin.x, y: pin.y },
    ],
    slots: [
      { name: 'arm', bone: 'arm', attachment: 'block' },
      { name: 'marker', bone: 'fore', attachment: 'marker' },
    ],
    skins: { default: { arm: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } } },
    invariants: { axes: [{ name: 'reach', through: ['arm', 'fore'], bones: ['arm'], tolerance: 5 }] },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      animations: { wave: { duration: 1, loop: false, tracks: [{ bone: 'fore', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [turn] }] }] } },
    }, null, 2)}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the probe did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  const bareDir = join(dirs.dir, 'bare');
  const bare = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', bareDir, '--copy-images']);
  if (bare.status !== 0) built.push(`the --copy-images probe did not build (exit ${String(bare.status)}): ${(bare.stdout + bare.stderr).trim().slice(-400)}`);
  else rmSync(join(bareDir, 'skeleton.model.json'));
  return { outDir: dirs.outDir, bareDir, work: dirs.dir, built };
}

/** The probe's request with the probe box, overridden by `over`. */
export function inspectProbeRequest(over: Partial<InspectRequest> = {}): InspectRequest {
  const { box, max } = INSPECT_PROBE;
  return {
    show: ['bones'],
    dim: false,
    animation: null,
    times: [],
    fps: PROTOCOL_FPS,
    skin: undefined,
    frame: { kind: 'viewport', x: box.x, y: box.y, width: box.width, height: box.height },
    maxSide: max,
    ...over,
  };
}

/** The view of a build in this process, through the loading `cmdInspect` does. */
export function inspectBuildView(dir: string, request: InspectRequest, plant: InspectPlant = {}): ReturnType<typeof inspectCandidate> {
  const skeletonPath = join(dir, 'skeleton.json');
  const atlasPath = join(dir, 'skeleton.atlas');
  const skeletonText = readFileSync(skeletonPath, 'utf8');
  const candidate = loadCandidate(
    { skeletonText, atlasText: readFileSync(atlasPath, 'utf8'), atlasDir: dir, label: skeletonPath },
    { skeleton: skeletonPath, atlas: atlasPath },
    undefined,
  );
  const modelPath = join(dir, 'skeleton.model.json');
  return inspectCandidate(candidate, { skeletonText, modelText: existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : undefined }, request, plant);
}

/** The legend against the probe's own numbers: every bone's world origin and tip, and the pixel the stated transform puts each at. */
export function inspectLegendFaults(legend: InspectLegend): string[] {
  const faults: string[] = [];
  const expected = inspectProbeWorld();
  const tile = legend.tiles[0];
  if (tile === undefined) return ['the legend has no tile'];
  for (const [name, want] of expected) {
    const bone = tile.bones.find((b) => b.name === name);
    if (bone === undefined) {
      faults.push(`legend: no bone "${name}"`);
      continue;
    }
    for (const end of ['origin', 'tip'] as const) {
      const [wx, wy] = want[end];
      const [px, py] = inspectProbePixel(wx, wy);
      const got = bone[end];
      // 1e-5 world units: a 90° turn's cosine is not 0 in either poser (−2.4e-8 under the runtime's π).
      if (Math.abs(got.world[0] - wx) > 1e-5 || Math.abs(got.world[1] - wy) > 1e-5) {
        faults.push(`legend: bone "${name}" ${end} at world (${got.world.join(', ')}), the spec puts it at (${wx}, ${wy})`);
      }
      if (Math.abs(got.pixel[0] - px) > 1e-4 || Math.abs(got.pixel[1] - py) > 1e-4) {
        faults.push(`legend: bone "${name}" ${end} at pixel (${got.pixel.join(', ')}), the probe box puts (${wx}, ${wy}) at (${px}, ${py})`);
      }
    }
    if (bone.zeroLength !== (want.origin[0] === want.tip[0] && want.origin[1] === want.tip[1])) faults.push(`legend: bone "${name}" zeroLength ${bone.zeroLength}`);
  }
  return faults;
}

/** The pixels of one exact colour within `r` of (cx, cy): how many, and their mean column and row. */
function inspectBlob(plate: Plate, cx: number, cy: number, rgba: readonly number[], r = 3): { count: number; x: number; y: number } {
  let count = 0;
  let sx = 0;
  let sy = 0;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= plate.width || y >= plate.height) continue;
      const p = plate.get(x, y);
      if (p[0] === rgba[0] && p[1] === rgba[1] && p[2] === rgba[2] && p[3] === rgba[3]) {
        count++;
        sx += x;
        sy += y;
      }
    }
  }
  return { count, x: count === 0 ? NaN : sx / count, y: count === 0 ? NaN : sy / count };
}

/**
 * The picture against its legend: every drawn bone's marks centred on the
 * pixels the legend names — a filled 3x3 origin, a hollow 3x3 tip, a hollow 5x5
 * square around a bone of length 0 — read by colour and counted.
 */
export function inspectPictureFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const marks: Array<[string, 'origin' | 'tip', 'origin' | 'tip' | 'zero', number]> = [];
  for (const tile of legend.tiles) {
    for (const bone of tile.bones) {
      if (bone.undrawn !== null) continue;
      marks.push([bone.name, 'origin', 'origin', 9]);
      marks.push([bone.name, bone.zeroLength ? 'origin' : 'tip', bone.zeroLength ? 'zero' : 'tip', bone.zeroLength ? 16 : 8]);
      for (const [name, end, kind, count] of marks.splice(0)) {
        const at = (end === 'origin' ? bone.origin : bone.tip).pixel;
        const cx = Math.floor(at[0]);
        const cy = Math.floor(at[1]);
        const found = inspectBlob(plate, cx, cy, INSPECT_COLOURS[kind].rgba);
        if (found.count !== count || found.x !== cx || found.y !== cy) {
          faults.push(
            `picture: bone "${name}" ${kind} mark — ${found.count} pixel(s) centred at (${found.x}, ${found.y}) within 3 px of (${cx}, ${cy}), ` +
              `the legend's pixel; required ${count} centred there`,
          );
        }
      }
    }
  }
  return faults;
}

/** The grid against the probe box: the step derived here from the scale, the lines at its multiples, each a column or row of grid colour. */
export function inspectGridFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { box, max } = INSPECT_PROBE;
  const scale = max / Math.max(box.width, box.height);
  // The smallest 1, 2 or 5 x 10^n world units at least GRID_MIN_PIXELS apart, walked up from 10^-3 — not the module's own search.
  let step = NaN;
  for (let n = -3; Number.isNaN(step) && n < 9; n++) for (const m of [1, 2, 5]) if (Number.isNaN(step) && m * 10 ** n * scale >= GRID_MIN_PIXELS) step = m * 10 ** n;
  const grid = legend.tiles[0]?.grid;
  if (grid === undefined) return ['legend: no grid block'];
  if (grid.step !== step) faults.push(`legend: grid step ${grid.step} world units; at ${scale} px per unit the step is ${step} (the first 1/2/5 x 10^n at least ${GRID_MIN_PIXELS} px apart)`);
  const xs: number[] = [];
  for (let k = Math.ceil(box.x / step); k * step <= box.x + box.width; k++) xs.push(k * step);
  if (JSON.stringify(grid.x) !== JSON.stringify(xs.map((v) => (v === 0 ? 0 : v)))) faults.push(`legend: grid x lines [${grid.x.join(', ')}], required [${xs.join(', ')}]`);
  // A row no y line and no label crosses: the line's own colour, and none on the columns either side.
  const row = Math.floor(inspectProbePixel(0, box.y + step / 2)[1]);
  for (const x of xs) {
    const col = Math.floor(inspectProbePixel(x, 0)[0]);
    const want = INSPECT_COLOURS[x === 0 ? 'gridZero' : 'grid'].rgba;
    const at = plate.get(col, row);
    if (at.join() !== want.join()) faults.push(`picture: column ${col} (world x ${x}) at row ${row} is ${at.join(',')}, not the grid's ${want.join(',')}`);
    for (const side of [col - 1, col + 1]) {
      const s = plate.get(side, row);
      if (s.join() !== BACKGROUND.join()) faults.push(`picture: column ${side}, beside world x ${x}'s line, is ${s.join(',')} at row ${row}, not the background`);
    }
  }
  return faults;
}
