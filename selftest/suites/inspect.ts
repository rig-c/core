import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AXIS_PIXELS,
  DENSITY_RAMP,
  GRID_MIN_PIXELS,
  InspectError,
  gridStep,
  weightsReader,
  INSPECT_COLOURS,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  WEIGHT_RAMP,
  inspectCandidate,
  legendText,
} from '../../src/inspect.ts';
import { loadCandidate } from '../../src/render_shared.ts';
import { BACKGROUND, type FramesSidecar, type GeometryFile, PROTOCOL_FPS, SHEET_GAP } from '../../src/render.ts';
import { drawText as drawGlyphs } from '../../tools/font5x7.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { writeProbeRig } from '../support/probe-rig.ts';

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
const INSPECT_PROBE = {
  arm: { x: 20, y: 10, length: 40 },
  fore: { x: 30, rotation: 90, length: 20 },
  pin: { x: -10, y: -10 },
  box: { x: -20.25, y: -20.25, width: 100, height: 60 },
  max: 200,
  /** The animation's one track: `fore` turns this many degrees over one second. */
  turn: 90,
} as const;

/** Each bone's world origin and tip at the setup pose, from the spec's numbers by hand: root at 0, arm along +x, fore turned 90° on it. */
function inspectProbeWorld(): Map<string, { origin: [number, number]; tip: [number, number] }> {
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
function inspectProbePixel(wx: number, wy: number): [number, number] {
  const { box, max } = INSPECT_PROBE;
  const scale = max / Math.max(box.width, box.height);
  return [(wx - box.x) * scale, (box.y + box.height - wy) * scale];
}

interface InspectProbe {
  /** The build `build --out` wrote: a model document beside it, so the core poses it. */
  outDir: string;
  /** The same rig built with --copy-images and its model document removed: posed by spine-core. */
  bareDir: string;
  work: string;
  built: string[];
}

/** The probe rig: four bones (one of length 0 off the root), two slots — one named for its bone — one animation and one declared axis. */
function writeInspectProbe(): InspectProbe {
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
function inspectProbeRequest(over: Partial<InspectRequest> = {}): InspectRequest {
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
function inspectBuildView(dir: string, request: InspectRequest, plant: InspectPlant = {}): ReturnType<typeof inspectCandidate> {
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
function inspectLegendFaults(legend: InspectLegend): string[] {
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
function inspectPictureFaults(plate: Plate, legend: InspectLegend): string[] {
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
function inspectGridFaults(plate: Plate, legend: InspectLegend): string[] {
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

function runInspectSuite(): number {
  console.log('\n── inspect: a picture for an agent to read, and the legend that puts its pixels back in world units (issue #1357) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  {
    const faults: string[] = [];
    for (const scale of [NaN, Infinity, -Infinity, 0, -1, Number.MIN_VALUE]) {
      try {
        faults.push(`scale ${scale} returned ${gridStep(scale)}`);
      } catch (err) {
        if (!(err instanceof InspectError) || !err.message.includes(`grid scale ${scale}`)) faults.push(String(err));
      }
    }
    if (gridStep(GRID_MIN_PIXELS) !== 1) faults.push('a unit grid was lost');
    const read = (vertices: unknown[]) => weightsReader(JSON.stringify({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root' }],
      skins: [{ name: 'default', attachments: { s: { m: { type: 'mesh', uvs: [0, 0], vertices } } } }],
    }), undefined)('s', 'm');
    const valid = [1, 0, 0, 0, 1];
    if (JSON.stringify(read(valid)) !== JSON.stringify([[['root', 1]]])) faults.push('a complete influence was lost');
    const plants: [unknown[], string][] = [
      [[0], 'influence count 0'], [valid.slice(0, -1), 'needs 4'], [[...valid, 7], 'found 6'],
      [[1, null, 0, 0, 1], 'bone index null'], [[1, 0, 0, 0, null], 'weight null'],
    ];
    for (const [vertices, why] of plants) {
      const got = read(vertices);
      if (typeof got !== 'string' || !got.includes('slot "s" attachment "m"') || !got.includes(why)) faults.push(`${why}: ${JSON.stringify(got)}`);
    }
    say('IN50_GRID_AND_WEIGHT_RUN_BOUNDARIES', faults.length === 0, faults.join('; ') || 'unit grid and complete influence retained, six scales and five malformed runs refused', 'A grid must advance and a weight run must account for every value.');
  }
  const probe = writeInspectProbe();
  {
    const faults = [...probe.built];
    if (faults.length === 0) {
      for (const value of [NaN, Infinity, -Infinity, -1]) {
        for (const flag of ['--at', '--fps']) {
          try {
            inspectBuildView(probe.outDir, inspectProbeRequest({ animation: 'wave', times: [flag === '--at' ? value : 0], fps: flag === '--fps' ? value : 12 }));
            faults.push(`${flag} accepted ${value}`);
          } catch (err) {
            if (!(err instanceof InspectError) || !err.message.includes(`${flag} ${value} for "wave"`)) faults.push(String(err));
          }
        }
      }
    }
    say('IN51_DIRECT_FRAME_INPUTS', faults.length === 0, faults.join('; ') || 'four invalid times and rates refused by name', 'Direct callers reach the frame grid without the CLI flag readers.');
  }
  const outPng = (name: string): string => join(probe.work, `${name}.png`);
  const inspect = (args: string[]): ReturnType<typeof runCli> => runCli(['inspect', '--candidate', probe.outDir, ...args]);
  const boxFlag = ['--viewport', `${INSPECT_PROBE.box.x},${INSPECT_PROBE.box.y},${INSPECT_PROBE.box.width},${INSPECT_PROBE.box.height}`, '--max', String(INSPECT_PROBE.max)];
  const legendOf = (png: string): InspectLegend => JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) as InspectLegend;

  // IN01 — the legend puts every bone where the spec's numbers do, through the transform it states.
  const cliSetup = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'bones', '--out', outPng('setup')]) : null;
  const setupPlate = cliSetup?.status === 0 ? readPlate(outPng('setup')) : null;
  const setupLegend = cliSetup?.status === 0 ? legendOf(outPng('setup')) : null;
  {
    const probes = [...probe.built];
    if (cliSetup !== null && cliSetup.status !== 0) probes.push(`inspect exited ${String(cliSetup.status)}: ${cliSetup.stderr.trim().slice(0, 300)}`);
    if (setupLegend !== null) {
      probes.push(...inspectLegendFaults(setupLegend));
      const t = setupLegend.tiles[0].transform;
      if (t.scale !== 2 || t.minX !== INSPECT_PROBE.box.x || t.maxY !== INSPECT_PROBE.box.y + INSPECT_PROBE.box.height) probes.push(`legend: transform ${JSON.stringify(t)}, the box states scale 2, minX -20.25, maxY 39.75`);
      if (!cliSetup?.stdout.includes('poser    rigc core')) probes.push('the poser line does not say the core posed this build');
    }
    const held = probes.length === 0;
    say(
      'IN01_THE_LEGEND_PUTS_EVERY_BONE_WHERE_THE_SPEC_DOES_THROUGH_THE_TRANSFORM_IT_STATES',
      held,
      probeDetail(held, probes, `4 bones (one of length 0, one turned 90°) over the box ${INSPECT_PROBE.box.x},${INSPECT_PROBE.box.y} ${INSPECT_PROBE.box.width}x${INSPECT_PROBE.box.height} at --max ${INSPECT_PROBE.max}: every origin and tip within 1e-5 world units of the spec's chain and within 1e-4 px of (x + 20.25)·2, (39.75 − y)·2, computed here; posed by the core and said so`),
      'issue #1357: the legend is what turns a pixel read off the picture back into a spec number, so it is held to numbers written by hand from the spec rather than to the run that drew it',
    );
  }

  // IN02 — the picture draws each mark on the pixel the legend names.
  {
    const probes: string[] = [];
    if (setupPlate === null || setupLegend === null) probes.push('no setup picture to read (IN01 says why)');
    else probes.push(...inspectPictureFaults(setupPlate, setupLegend));
    const held = probes.length === 0;
    say(
      'IN02_EVERY_BONE_MARK_IS_DRAWN_ON_THE_PIXEL_THE_LEGEND_NAMES',
      held,
      probeDetail(held, probes, 'every drawn bone: a filled 3x3 origin of 9 pixels and a hollow 3x3 tip of 8, or a hollow 5x5 square of 16 around a bone of length 0, each centred on the floor of the legend\'s pixel — read by exact colour, counted'),
      'issue #1357: a legend that disagrees with its own picture sends a position read off one into the other, which is the silence this command exists to remove',
    );
  }

  // IN03 — --zoom frames the bone or slot it names, padded by what it says.
  {
    const probes: string[] = [];
    const cases: Array<[string, string, [number, number, number, number], 'stated' | 'default']> = [
      // fore runs (50, 10) to (50, 30): a box 0 x 20, padded by 5 on every side — stated, then the default quarter of 20.
      ['fore:5', 'fore', [45, 5, 55, 35], 'stated'],
      ['fore', 'fore', [45, 5, 55, 35], 'default'],
      // marker's region is 6 x 6 at fore's origin, turned with it: 47..53 x 7..13, padded by a quarter of 6.
      ['slot:marker', 'marker', [45.5, 5.5, 54.5, 14.5], 'default'],
    ];
    for (const [flag, name, want, padFrom] of cases) {
      if (probe.built.length > 0) break;
      const run = inspect(['--zoom', flag, '--max', '120', '--out', outPng(`zoom-${name}`)]);
      if (run.status !== 0) {
        probes.push(`--zoom ${flag}: exit ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
        continue;
      }
      const legend = legendOf(outPng(`zoom-${name}`));
      const v = legend.viewport;
      const got = [v.minX, v.minY, v.maxX, v.maxY];
      if (got.some((n, i) => Math.abs(n - want[i]) > 1e-5)) probes.push(`--zoom ${flag}: the box is [${got.join(', ')}], required [${want.join(', ')}]`);
      const f = legend.framing;
      const named = f.kind === 'zoom' ? (f.bone ?? f.slot) : undefined;
      if (f.kind !== 'zoom' || named !== name || f.padFrom !== padFrom) probes.push(`--zoom ${flag}: framing ${JSON.stringify(f)}, required the ${name} zoom with its pad ${padFrom}`);
    }
    const held = probes.length === 0;
    say(
      'IN03_ZOOM_FRAMES_THE_BONE_OR_SLOT_IT_NAMES_PADDED_AS_STATED',
      held,
      probeDetail(held, probes, '--zoom fore:5 and --zoom fore frame [45, 5, 55, 35] (fore from (50, 10) to (50, 30), padded by 5 stated and by the default quarter of its 20), --zoom slot:marker frames [45.5, 5.5, 54.5, 14.5] — boxes written here from the spec'),
      'issue #1357: a zoom on the wrong thing is a picture of the right size about something else, so the box is held to the named object\'s own numbers',
    );
  }

  // IN04 — a sheet's tiles: one per time, in order, on one grid, each the pose render --geometry records for that frame.
  {
    const probes = [...probe.built];
    const times = [0, 0.5, 1];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--animation', 'wave', '--at', times.join(','), '--out', outPng('sheet')]) : null;
    const render = probe.built.length === 0 ? runCli(['render', '--candidate', probe.outDir, '--animation', 'wave', '--geometry', '--out', join(probe.work, 'render')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (render !== null && render.status !== 0) probes.push(`render exited ${String(render.status)}: ${render.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0 && render?.status === 0) {
      const legend = legendOf(outPng('sheet'));
      const plate = readPlate(outPng('sheet'));
      const geometry = JSON.parse(readFileSync(join(probe.work, 'render', 'wave', 'geometry.json'), 'utf8')) as GeometryFile;
      const w = legend.viewport.width;
      const h = legend.viewport.height;
      if (legend.tiles.length !== times.length) probes.push(`${legend.tiles.length} tile(s) for ${times.length} time(s)`);
      if (plate.width !== times.length * (w + SHEET_GAP) + SHEET_GAP || plate.height !== h + 2 * SHEET_GAP) probes.push(`the sheet is ${plate.width}x${plate.height}, required ${times.length * (w + SHEET_GAP) + SHEET_GAP}x${h + 2 * SHEET_GAP}`);
      legend.tiles.forEach((tile, i) => {
        const frame = Math.round(times[i] * PROTOCOL_FPS);
        if (tile.frame !== frame || tile.time !== frame / PROTOCOL_FPS) probes.push(`tile ${i}: frame ${tile.frame} at ${tile.time}s, required frame ${frame}`);
        if (tile.box.x !== SHEET_GAP + i * (w + SHEET_GAP) || tile.box.y !== SHEET_GAP) probes.push(`tile ${i}: at (${tile.box.x}, ${tile.box.y}), required (${SHEET_GAP + i * (w + SHEET_GAP)}, ${SHEET_GAP})`);
        const posed = geometry.frames[frame];
        for (const bone of tile.bones) {
          const g = posed?.bones.find((b) => b.name === bone.name);
          if (g === undefined || g.worldX !== bone.origin.world[0] || g.worldY !== bone.origin.world[1]) {
            probes.push(`tile ${i}: bone "${bone.name}" origin (${bone.origin.world.join(', ')}), render --geometry frame ${frame} has (${g?.worldX}, ${g?.worldY})`);
          }
          const px = tile.box.x + (bone.origin.world[0] - INSPECT_PROBE.box.x) * 2;
          const py = tile.box.y + (INSPECT_PROBE.box.y + INSPECT_PROBE.box.height - bone.origin.world[1]) * 2;
          if (Math.abs(bone.origin.pixel[0] - px) > 1e-9 || Math.abs(bone.origin.pixel[1] - py) > 1e-9) probes.push(`tile ${i}: bone "${bone.name}" origin pixel (${bone.origin.pixel.join(', ')}), its tile's transform puts it at (${px}, ${py})`);
        }
      });
      // fore turns 90° more by the last tile: its tip ends at arm's origin side, (50 − 20, 10).
      const last = legend.tiles[2]?.bones.find((b) => b.name === 'fore');
      if (last === undefined || Math.abs(last.tip.world[0] - 30) > 1e-4 || Math.abs(last.tip.world[1] - 10) > 1e-4) probes.push(`tile 2: fore's tip at (${last?.tip.world.join(', ')}), the key turns it to (30, 10)`);
      probes.push(...inspectPictureFaults(plate, legend));
    }
    const held = probes.length === 0;
    say(
      'IN04_A_SHEET_HAS_ONE_TILE_PER_TIME_ON_ONE_GRID_EACH_THE_POSE_RENDER_RECORDS',
      held,
      probeDetail(held, probes, `--at ${times.join(',')} of "wave": ${times.length} tiles left to right with a ${SHEET_GAP} px rule, frames 0, 6 and 12 of the 12 fps grid; every bone origin equal to render --geometry's world numbers for that frame, at its tile's own transform, every mark on its pixel; fore's tip turned to (30, 10) by the last`),
      'issue #1357: a time is a frame of render\'s grid, so the tile is held to what render records for that frame rather than to a second posing of the moment',
    );
  }

  // IN05 — refusals by name, each listing what exists; exit 2 and nothing written.
  {
    const probes = [...probe.built];
    const refusals: Array<[string[], string[]]> = [
      [['--zoom', 'elbow'], ['no bone or slot of that name. Bones: [root, arm, fore, pin]; slots: [arm, marker]']],
      [['--zoom', 'arm'], ['names both a bone and a slot; say which with --zoom bone:arm or --zoom slot:arm']],
      [['--zoom', 'pin'], ['is one point', '--zoom pin:<pad>']],
      [['--animation', 'jump', '--at', '0'], ['no animation "jump" in this skeleton; it has [wave]']],
      [['--show', 'bones,skin'], ['"skin" is not a view inspect draws; it draws [art, grid, density, weights:<bone>, folds, mesh, hull, declared, bones, axes, slots, names]']],
      [['--hide', 'arm'], ['inspect takes no --hide; it takes --candidate']],
      [['--animation', 'wave', '--at', '0.3'], ['not on the 12 fps frame grid', '3 (0.2500s) and 4 (0.3333s)']],
      [['--animation', 'wave', '--at', '2'], ['past the end of "wave": it lasts 1s']],
      [['--at', '0.5'], ['--at needs --animation <name>']],
      [['--animation', 'wave'], ['--animation wave needs --at']],
      [['--skin', 'night'], ['no skin "night" in this skeleton; it declares [default]']],
      [['--zoom', 'fore', '--viewport', '0,0,10,10'], ['--zoom and --viewport both choose the box']],
    ];
    for (const [args, fragments] of refusals) {
      if (probe.built.length > 0) break;
      const out = outPng(`refused-${refusals.findIndex((r) => r[0] === args)}`);
      const run = inspect([...args, '--out', out]);
      const missing = fragments.filter((f) => !run.stderr.includes(f));
      if (run.status !== 2 || missing.length > 0) probes.push(`${args.join(' ')}: exit ${String(run.status)}, missing ${JSON.stringify(missing)} from: ${run.stderr.trim().split('\n')[0]}`);
      if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
    }
    // A build with no model document beside it is posed by spine-core, says so — and `declared`, which reads that document, is refused.
    if (probe.built.length === 0) {
      const spine = runCli(['inspect', '--candidate', probe.bareDir, ...boxFlag, '--out', outPng('spine')]);
      if (spine.status !== 0 || !spine.stdout.includes('poser    spine-core')) probes.push(`the export-shaped build: exit ${String(spine.status)}, poser line ${JSON.stringify(spine.stdout.split('\n').find((l) => l.includes('poser')))}`);
      else probes.push(...inspectLegendFaults(legendOf(outPng('spine'))));
      const declared = runCli(['inspect', '--candidate', probe.bareDir, '--show', 'declared', '--out', outPng('spine-declared')]);
      if (declared.status !== 2 || !declared.stderr.includes('reads invariants.axes from the skeleton.model.json')) probes.push(`--show declared with no model document: exit ${String(declared.status)}: ${declared.stderr.trim().split('\n')[0]}`);
    }
    const held = probes.length === 0;
    say(
      'IN05_EVERY_REFUSAL_NAMES_WHAT_EXISTS_EXITS_2_AND_WRITES_NOTHING',
      held,
      probeDetail(held, probes, `${refusals.length} refusals — an unknown bone or slot, a name that is both, a zoom on one point, an unknown animation, skin, view word and flag, a time off the 12 fps grid and one past the end, --at without --animation and the reverse, two boxes — each exit 2 naming what exists and leaving no file; the same rig with no model document posed by spine-core, said so, its legend held as IN01's, and --show declared refused naming the document it reads`),
      'issue #1357: the messages are the interface, so a miss names the roster it missed, and a view inspect does not draw is an unknown word like any other — a message promising a later cut is a claim that rots',
    );
  }

  // IN06 — the grid: a step in world units, lines at its multiples.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'grid', '--out', outPng('grid')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0) probes.push(...inspectGridFaults(readPlate(outPng('grid')), legendOf(outPng('grid'))));
    const held = probes.length === 0;
    say(
      'IN06_THE_GRID_IS_IN_WORLD_UNITS_AT_WHOLE_MULTIPLES_OF_ITS_STEP',
      held,
      probeDetail(held, probes, `at 2 px per unit the step is 20 world units (the first 1/2/5 x 10^n at least ${GRID_MIN_PIXELS} px apart, derived here), x lines at 0, 20, 40 and 60, each one column of grid colour with background either side`),
      'issue #1357: "where in rig units is this point" is answered by counting grid lines, so the lines have to be world units and the legend has to say which',
    );
  }

  // IN07 — axes: each bone's world x and y axes, AXIS_PIXELS long at a scale of 1.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'axes', '--out', outPng('axes')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0) {
      const legend = legendOf(outPng('axes'));
      const plate = readPlate(outPng('axes'));
      const unit = AXIS_PIXELS / 2;
      // arm points along +x; fore is turned 90°, so its x axis points up and its y axis to −x.
      const want: Record<string, { x: [number, number]; y: [number, number] }> = {
        arm: { x: [20 + unit, 10], y: [20, 10 + unit] },
        fore: { x: [50, 10 + unit], y: [50 - unit, 10] },
      };
      for (const [name, ends] of Object.entries(want)) {
        const bone = legend.tiles[0].bones.find((b) => b.name === name);
        for (const axis of ['x', 'y'] as const) {
          const got = bone?.axes?.[axis];
          const [wx, wy] = ends[axis];
          if (got === undefined || Math.abs(got.world[0] - wx) > 1e-5 || Math.abs(got.world[1] - wy) > 1e-5) {
            probes.push(`bone "${name}" ${axis} axis ends at ${JSON.stringify(got?.world)}, required (${wx}, ${wy})`);
            continue;
          }
          const [ox, oy] = inspectProbePixel(...inspectProbeWorld().get(name)!.origin);
          const [ex, ey] = inspectProbePixel(wx, wy);
          const mid = plate.get(Math.floor((ox + ex) / 2), Math.floor((oy + ey) / 2));
          const colourWant = INSPECT_COLOURS[axis === 'x' ? 'axisX' : 'axisY'].rgba;
          if (mid.join() !== colourWant.join()) probes.push(`bone "${name}" ${axis} axis: its midpoint pixel is ${mid.join(',')}, not ${colourWant.join(',')}`);
        }
      }
    }
    const held = probes.length === 0;
    say(
      'IN07_AXES_POINT_ALONG_EACH_BONES_WORLD_X_AND_Y',
      held,
      probeDetail(held, probes, `arm's x axis to (${20 + AXIS_PIXELS / 2}, 10) and y to (20, ${10 + AXIS_PIXELS / 2}); fore, turned 90°, x up to (50, ${10 + AXIS_PIXELS / 2}) and y to (${50 - AXIS_PIXELS / 2}, 10) — ${AXIS_PIXELS} px at 2 px per unit — each midpoint drawn in its axis's colour`),
      'issue #1357: "which way does this bone squash" is its y axis, which is not the page\'s y once a bone is turned — the blink that squashed along the page did exactly that',
    );
  }

  // IN08 — declared: the invariants.axes line through its two bones' origins, the held bone's angle as A51 reads it.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'declared', '--out', outPng('declared')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0) {
      const legend = legendOf(outPng('declared'));
      const plate = readPlate(outPng('declared'));
      const entry = legend.tiles[0].declared?.[0];
      if (entry === undefined || entry.name !== 'reach' || entry.degrees === null || Math.abs(entry.degrees) > 1e-6) probes.push(`declared: ${JSON.stringify(entry)}, required "reach" at 0° (arm (20, 10) to fore (50, 10))`);
      const armEntry = entry?.bones.find((b) => b.name === 'arm');
      if (armEntry === undefined || armEntry.off === null || armEntry.off > 1e-6) probes.push(`declared: arm ${JSON.stringify(armEntry)}, required 0° off its line`);
      // The line runs across the whole tile: every column of the row arm's origin is on.
      const row = Math.floor(inspectProbePixel(20, 10)[1]);
      const want = INSPECT_COLOURS.declared.rgba.join();
      const off = [...Array(plate.width).keys()].filter((x) => plate.get(x, row).join() !== want);
      if (off.length > 0) probes.push(`declared: row ${row} is not the line's colour at ${off.length} of ${plate.width} column(s), first ${off[0]}`);
    }
    const held = probes.length === 0;
    say(
      'IN08_DECLARED_DRAWS_THE_AXIS_LINE_ACROSS_THE_TILE_AND_STATES_EACH_HELD_BONE_AS_A51_READS_IT',
      held,
      probeDetail(held, probes, 'invariants.axes "reach" through arm (20, 10) and fore (50, 10): 0° in the legend, arm 0° off it, and row 59 drawn in the line\'s colour across all 200 columns'),
      'issue #1357: "is this axis declared and held" — the line A51 holds the bones to, drawn where the picture can be read against it',
    );
  }

  // IN09 — the art is render's frame: same poser, same framing, same pixels.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect(['--show', 'art', '--max', '64', '--animation', 'wave', '--at', '0.5', '--out', outPng('art')]) : null;
    const render = probe.built.length === 0 ? runCli(['render', '--candidate', probe.outDir, '--animation', 'wave', '--max', '64', '--out', join(probe.work, 'render64')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (render !== null && render.status !== 0) probes.push(`render exited ${String(render.status)}: ${render.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0 && render?.status === 0) {
      const mine = readPlate(outPng('art'));
      const theirs = readPlate(join(probe.work, 'render64', 'wave', 'f0006.png'));
      const sidecar = JSON.parse(readFileSync(join(probe.work, 'render64', 'frames.json'), 'utf8')) as FramesSidecar;
      const v = legendOf(outPng('art')).viewport;
      if (mine.width !== theirs.width || mine.height !== theirs.height) probes.push(`inspect drew ${mine.width}x${mine.height}, render ${theirs.width}x${theirs.height}`);
      else if (!Buffer.from(mine.data).equals(Buffer.from(theirs.data))) probes.push('the pixels differ from render\'s frame 6');
      if (sidecar.viewport.x !== v.minX || sidecar.viewport.y !== v.minY || sidecar.viewport.scale !== v.scale) probes.push(`the box differs: frames.json ${JSON.stringify(sidecar.viewport)}, legend ${JSON.stringify(v)}`);
    }
    const held = probes.length === 0;
    say(
      'IN09_WITH_NOTHING_DRAWN_OVER_IT_THE_ART_IS_RENDERS_FRAME_PIXEL_FOR_PIXEL',
      held,
      probeDetail(held, probes, 'inspect --show art --at 0.5 --max 64 against render --max 64\'s wave/f0006.png: the same size, every decoded pixel equal, and the legend\'s world box frames.json\'s'),
      'issue #1357: inspect poses through what render poses with and frames as render frames, so its art is render\'s frame — the positive control under every overlay',
    );
  }

  // IN10 — determinism: two runs of every view are one byte sequence; a third with one flag changed is not.
  {
    const probes = [...probe.built];
    const args = [...boxFlag, '--show', 'art,grid,declared,bones,axes,names', '--animation', 'wave', '--at', '0,0.25,1'];
    const runs = probe.built.length === 0 ? ['det-a', 'det-b'].map((n) => inspect([...args, '--out', outPng(n)])) : [];
    const dimmed = probe.built.length === 0 ? inspect([...args, '--dim', '--out', outPng('det-dim')]) : null;
    for (const r of [...runs, ...(dimmed === null ? [] : [dimmed])]) if (r.status !== 0) probes.push(`inspect exited ${String(r.status)}: ${r.stderr.trim().slice(0, 300)}`);
    if (probes.length === 0) {
      for (const ext of ['.png', '.json']) {
        const a = readFileSync(outPng('det-a').replace('.png', ext));
        const b = readFileSync(outPng('det-b').replace('.png', ext));
        if (!a.equals(b)) probes.push(`two runs wrote different ${ext} bytes`);
      }
      if (readFileSync(outPng('det-a')).equals(readFileSync(outPng('det-dim')))) probes.push('--dim wrote the same picture, so the comparison above could not tell two pictures apart');
    }
    const held = probes.length === 0;
    say(
      'IN10_TWO_RUNS_OF_EVERY_VIEW_WRITE_THE_SAME_BYTES',
      held,
      probeDetail(held, probes, 'two separate processes over every view on a three-tile sheet: the PNG and the legend byte-identical; a third with --dim differs, so the comparison sees a change'),
      'issue #1357: the same build and flags write the same bytes, held the way A18 holds a build — a second, independent run compared byte for byte',
    );
  }

  // IN11–IN15 — the mutants: each planted defect red by name, under the control that exists to see it.
  if (probe.built.length === 0) {
    const mutants: Array<[string, InspectPlant, Partial<InspectRequest>, (r: ReturnType<typeof inspectCandidate>) => string[], string]> = [
      ['IN11_A_MARK_ONE_PIXEL_OFF_THE_LEGEND_IS_RED', { overlayShift: [1, 0] }, {}, (r) => inspectPictureFaults(r.plate, r.legend), 'IN02\'s reading'],
      ['IN12_A_LEGEND_THAT_DISAGREES_WITH_ITS_PICTURE_IS_RED', { legendShift: [0, 1] }, {}, (r) => [...inspectLegendFaults(r.legend), ...inspectPictureFaults(r.plate, r.legend)], 'IN01\'s and IN02\'s readings'],
      ['IN13_A_GRID_IN_PIXELS_RATHER_THAN_WORLD_UNITS_IS_RED', { gridInPixels: true }, { show: ['grid'] }, (r) => inspectGridFaults(r.plate, r.legend), 'IN06\'s reading'],
      ['IN14_A_Y_AXIS_NOT_TURNED_OVER_IS_RED', { unflipped: true }, {}, (r) => inspectLegendFaults(r.legend), 'IN01\'s reading'],
      [
        'IN15_A_ZOOM_ON_THE_WRONG_BONE_IS_RED',
        { zoomBone: 'bone:arm' },
        { frame: { kind: 'zoom', target: 'fore', pad: 5 }, maxSide: 120 },
        (r) => {
          const v = r.legend.viewport;
          const got = [v.minX, v.minY, v.maxX, v.maxY];
          return got.some((n, i) => Math.abs(n - [45, 5, 55, 35][i]) > 1e-5) ? [`--zoom fore:5 framed [${got.join(', ')}], required [45, 5, 55, 35]`] : [];
        },
        'IN03\'s reading',
      ],
    ];
    // The same readings over the same requests with nothing planted are clean — or a red mutant would prove nothing.
    for (const [name, plant, over, read, by] of mutants) {
      const clean = read(inspectBuildView(probe.outDir, inspectProbeRequest(over)));
      const planted = read(inspectBuildView(probe.outDir, inspectProbeRequest(over), plant));
      say(
        name,
        clean.length === 0 && planted.length > 0,
        clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${by} found nothing` : `${JSON.stringify(plant)} planted: ${by} names it — ${planted[0]}; the same request unplanted reads clean`,
        'issue #1357: a control nobody has seen fail is not a control — each defect the card names is planted in the view and caught by name',
      );
    }
  } else {
    say('IN11_MUTANTS', false, `the probe did not build, so no mutant ran: ${probe.built.join('; ')}`, '');
  }

  bad += runInspectCut2(probe);
  rmSync(probe.work, { recursive: true, force: true });
  return bad;
}

// ---------------------------------------------------------------------------
// inspect, cut 2 — what a bone moves, two builds, and labels that read (issue #1357)
// ---------------------------------------------------------------------------

/**
 * The mesh probe's chosen numbers. The box and scale are the cut-1 probe's
 * (scale 2, a box corner at −20.25), so every whole world coordinate lands on a
 * pixel CENTRE: a vertex's pixel is its floor with half a pixel either way, and
 * a heat pixel whose centre IS a vertex reads that vertex's weight exactly.
 */
const INSPECT_MESH_PROBE = {
  /** The strip's six vertices in world units, hull order; `a` sits at the origin and `b` at (20, 0), so these are `a`-local too. */
  strip: [[0, -5], [20, -5], [40, -5], [40, 5], [20, 5], [0, 5]] as Array<[number, number]>,
  /** Bone `a`'s weight at each vertex; `b` takes the rest. */
  weightA: [1, 0.5, 0, 0, 0.5, 1],
  triangles: [0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4],
  /** The triangle edges that are not hull edges: inside the strip, never on its outline. */
  interior: [[1, 5], [1, 4], [2, 4]] as Array<[number, number]>,
  /** `tag` is a region on `b`, lifted clear of the strip. */
  tagY: 15,
  /** Three bones at one origin — `knot` and its two identity children — and `near` 3 units (6 px) right of them, on one row. */
  knot: { x: -10, y: 30 },
  near: { x: -7, y: 30 },
  /** A bone no attachment weights; the moved copy lowers it this far. */
  idle: { x: 60, y: 30, movedY: 20 },
  /**
   * The slot-filter probe's third slot (issue #1363): a mesh on `b`, drawn after
   * the others, crossing the strip as the slots stacked at a seam do. World
   * units; `b` sits at (20, 0) unrotated, so `b`-local is x − 20. Its x span
   * keeps it off every strip vertex, so a strip vertex pixel is the strip's alone.
   */
  patch: [[30, -12], [36, -12], [36, 12], [30, 12]] as Array<[number, number]>,
} as const;

const INSPECT_MESH_BONES = ['root', 'a', 'b', 'knot', 'knot_a', 'knot_b', 'near', 'idle'];

/** The mesh probe, and its copy with `idle` lowered — the one change a compare of the two may show. */
function writeInspectMeshProbe(idleY: number, withPatch = false): { outDir: string; work: string; built: string[] } {
  const { strip, weightA, triangles, tagY, knot, near, idle, patch } = INSPECT_MESH_PROBE;
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'a', parent: 'root', x: 0, y: 0, length: 20 },
      { name: 'b', parent: 'a', x: 20, y: 0, length: 20 },
      { name: 'knot', parent: 'root', x: knot.x, y: knot.y },
      { name: 'knot_a', parent: 'knot' },
      { name: 'knot_b', parent: 'knot' },
      { name: 'near', parent: 'root', x: near.x, y: near.y },
      { name: 'idle', parent: 'root', x: idle.x, y: idleY },
    ],
    slots: [
      { name: 'strip', bone: 'a', attachment: 'strip' },
      { name: 'tag', bone: 'b', attachment: 'tag' },
      ...(withPatch ? [{ name: 'patch', bone: 'b', attachment: 'patch' }] : []),
    ],
    skins: {
      default: {
        strip: {
          strip: {
            type: 'mesh',
            image: 'block.png',
            uvs: [0, 1, 0.5, 1, 1, 1, 1, 0, 0.5, 0, 0, 0],
            triangles,
            hull: strip.length,
            weights: strip.map(([x, y], i) =>
              [
                ...(weightA[i] > 0 ? [{ bone: 'a', x, y, weight: weightA[i] }] : []),
                ...(weightA[i] < 1 ? [{ bone: 'b', x: x - 20, y, weight: 1 - weightA[i] }] : []),
              ],
            ),
          },
        },
        tag: { tag: { image: 'marker.png', y: tagY } },
        ...(withPatch
          ? {
              patch: {
                patch: {
                  type: 'mesh',
                  image: 'block.png',
                  uvs: [0, 1, 1, 1, 1, 0, 0, 0],
                  triangles: [0, 1, 2, 0, 2, 3],
                  hull: patch.length,
                  weights: patch.map(([x, y]) => [{ bone: 'b', x: x - 20, y, weight: 1 }]),
                },
              },
            }
          : {}),
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      animations: { swap: { duration: 1, loop: false, drawOrder: [{ t: 0.5, offsets: [{ slot: 'strip', offset: 1 }] }, { t: 1 }], tracks: [] } },
    }, null, 2)}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the mesh probe (idle at y ${idleY}${withPatch ? ', with the patch' : ''}) did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/** A build's view in this process, through the loading `cmdInspect` does — with a second build beside it when `compareDir` is named. */
function inspectView2(dir: string, request: InspectRequest, plant: InspectPlant = {}, compareDir?: string): ReturnType<typeof inspectCandidate> {
  const load = (d: string): { candidate: ReturnType<typeof loadCandidate>; texts: { skeletonText: string; modelText: string | undefined } } => {
    const skeletonPath = join(d, 'skeleton.json');
    const atlasPath = join(d, 'skeleton.atlas');
    const skeletonText = readFileSync(skeletonPath, 'utf8');
    const candidate = loadCandidate(
      { skeletonText, atlasText: readFileSync(atlasPath, 'utf8'), atlasDir: d, label: skeletonPath },
      { skeleton: skeletonPath, atlas: atlasPath },
      undefined,
    );
    const modelPath = join(d, 'skeleton.model.json');
    return { candidate, texts: { skeletonText, modelText: existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : undefined } };
  };
  const a = load(dir);
  return inspectCandidate(a.candidate, a.texts, request, plant, compareDir === undefined ? undefined : load(compareDir));
}

/** The probe box's pixel for a world point — the transform written out, as `inspectProbePixel`. */
const meshPixel = (wx: number, wy: number): [number, number] => inspectProbePixel(wx, wy);

/** How many pixels `text` lights in the 5x7 font — counted by drawing it, so a label's ink is known before it is read. */
function glyphInk(text: string): number {
  let n = 0;
  drawGlyphs(text, 0, 0, 1, () => {
    n++;
  });
  return n;
}

/** A text's width in the 5x7 font: five columns a glyph and one between. */
const textWidthOf = (text: string): number => text.length * 6 - 1;

/** Pixels of one exact colour inside a box of the picture. */
function inkIn(plate: Plate, box: { x: number; y: number; width: number; height: number }, rgba: readonly number[]): number {
  let n = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      if (x < 0 || y < 0 || x >= plate.width || y >= plate.height) continue;
      if (plate.get(x, y).join() === rgba.join()) n++;
    }
  }
  return n;
}

/** IN16's reading: the strip's legend entry is the spec's mesh, and every vertex and edge midpoint of it is drawn in the mesh colour; the region is not. */
function inspectMeshFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { strip, triangles, tagY } = INSPECT_MESH_PROBE;
  const entry = legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip');
  if (entry === undefined) return ['legend: no meshes[] entry for slot "strip"'];
  if (entry.kind !== 'mesh' || entry.vertexCount !== strip.length || entry.triangleCount !== triangles.length / 3 || entry.hull !== strip.length) {
    faults.push(`legend: strip is ${entry.kind} with ${entry.vertexCount} vertices, ${entry.triangleCount} triangles, hull ${entry.hull}; the spec states a mesh of ${strip.length}, ${triangles.length / 3}, hull ${strip.length}`);
  }
  if (entry.edges.length !== 9) faults.push(`legend: strip has ${entry.edges.length} edges, its four triangles have 9`);
  const mesh = INSPECT_COLOURS.mesh.rgba;
  strip.forEach(([wx, wy], v) => {
    const [px, py] = meshPixel(wx, wy);
    if (Math.abs(entry.world[2 * v] - wx) > 1e-4 || Math.abs(entry.world[2 * v + 1] - wy) > 1e-4) faults.push(`legend: strip vertex ${v} at world (${entry.world[2 * v]}, ${entry.world[2 * v + 1]}), the spec puts it at (${wx}, ${wy})`);
    if (Math.abs(entry.pixel[2 * v] - px) > 1e-3 || Math.abs(entry.pixel[2 * v + 1] - py) > 1e-3) faults.push(`legend: strip vertex ${v} at pixel (${entry.pixel[2 * v]}, ${entry.pixel[2 * v + 1]}), the probe box puts it at (${px}, ${py})`);
    const got = plate.get(Math.floor(px), Math.floor(py));
    if (got.join() !== mesh.join()) faults.push(`picture: strip vertex ${v}'s pixel (${Math.floor(px)}, ${Math.floor(py)}) is ${got.join(',')}, not the mesh colour ${mesh.join(',')}`);
  });
  for (const [p, q] of entry.edges) {
    const [ax, ay] = meshPixel(...strip[p]);
    const [bx, by] = meshPixel(...strip[q]);
    const box = { x: Math.floor((ax + bx) / 2) - 1, y: Math.floor((ay + by) / 2) - 1, width: 3, height: 3 };
    if (inkIn(plate, box, mesh) === 0) faults.push(`picture: no mesh colour within a pixel of edge ${p}-${q}'s midpoint (${box.x + 1}, ${box.y + 1})`);
  }
  const [tx, ty] = meshPixel(20, tagY);
  if (inkIn(plate, { x: Math.floor(tx) - 1, y: Math.floor(ty) - 1, width: 3, height: 3 }, mesh) !== 0) faults.push('picture: mesh colour at the centre of the region "tag" — a region is not a mesh');
  return faults;
}

/** IN17's reading: the hull's six edges in the hull colour, the three inside edges in the mesh colour and not the hull's. */
function inspectHullFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { strip, interior } = INSPECT_MESH_PROBE;
  if (legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip')?.hull !== strip.length) faults.push(`legend: strip's hull is not ${strip.length}`);
  const near = (p: number, q: number): { x: number; y: number; width: number; height: number } => {
    const [ax, ay] = meshPixel(...strip[p]);
    const [bx, by] = meshPixel(...strip[q]);
    return { x: Math.floor((ax + bx) / 2) - 1, y: Math.floor((ay + by) / 2) - 1, width: 3, height: 3 };
  };
  for (let i = 0; i < strip.length; i++) {
    if (inkIn(plate, near(i, (i + 1) % strip.length), INSPECT_COLOURS.hull.rgba) === 0) faults.push(`picture: hull edge ${i}-${(i + 1) % strip.length} has no hull colour at its midpoint`);
  }
  for (const [p, q] of interior) {
    if (inkIn(plate, near(p, q), INSPECT_COLOURS.hull.rgba) !== 0) faults.push(`picture: inside edge ${p}-${q} is drawn in the hull colour — it is not on the hull`);
    if (inkIn(plate, near(p, q), INSPECT_COLOURS.mesh.rgba) === 0) faults.push(`picture: inside edge ${p}-${q} has no mesh colour at its midpoint`);
  }
  return faults;
}

/** The ramp at `w` from the stops the module states, interpolated here: each channel rounded. */
function rampAt(w: number): number[] {
  for (let i = 0; i + 1 < WEIGHT_RAMP.length; i++) {
    const lo = WEIGHT_RAMP[i];
    const hi = WEIGHT_RAMP[i + 1];
    if (w <= hi.weight) return lo.rgba.map((c, k) => Math.round(c + ((hi.rgba[k] - c) * (w - lo.weight)) / (hi.weight - lo.weight)));
  }
  return [...WEIGHT_RAMP[WEIGHT_RAMP.length - 1].rgba];
}

/** IN18's reading, for `weights:a`: the legend's weights are the spec's, and the heat at each vertex's pixel is the ramp at its weight — a weight of 0 unpainted. */
function inspectWeightFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { strip, weightA, tagY } = INSPECT_MESH_PROBE;
  if (legend.weights?.bone !== 'a') faults.push(`legend: weights.bone is ${JSON.stringify(legend.weights?.bone)}, the request named "a"`);
  const entry = legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip');
  if (entry?.weights === undefined) return [...faults, 'legend: strip states no weights'];
  if (JSON.stringify(entry.weights) !== JSON.stringify(weightA)) faults.push(`legend: strip's weights for "a" are [${entry.weights.join(', ')}], the spec states [${weightA.join(', ')}]`);
  const tag = legend.tiles[0]?.meshes?.find((m) => m.slot === 'tag');
  if (tag?.weights?.join() !== '0,0,0,0') faults.push(`legend: region "tag" on bone b states weights [${tag?.weights?.join(', ')}] for "a", required [0, 0, 0, 0]`);
  strip.forEach(([wx, wy], v) => {
    const [px, py] = meshPixel(wx, wy);
    const want = weightA[v] === 0 ? [...BACKGROUND] : rampAt(weightA[v]);
    const got = plate.get(Math.floor(px), Math.floor(py));
    if (got.join() !== want.join()) faults.push(`picture: vertex ${v} (weight ${weightA[v]}) is ${got.join(',')} at (${Math.floor(px)}, ${Math.floor(py)}), the ramp at its weight is ${want.join(',')}`);
  });
  // A quarter of the way along the bottom edge from vertex 0 (weight 1) to vertex 1 (0.5): a pixel centre on the edge,
  // so its weight is 0.875 — a point whose ramp channels (223.75, 66.25, 15) sit clear of a rounding tie, so the float
  // noise of a posed vertex cannot flip one.
  const [mx, my] = meshPixel(strip[0][0] + (strip[1][0] - strip[0][0]) / 4, strip[0][1]);
  const mid = weightA[0] + (weightA[1] - weightA[0]) / 4;
  const got = plate.get(Math.floor(mx), Math.floor(my));
  if (got.join() !== rampAt(mid).join()) faults.push(`picture: the bottom edge a quarter along (weight ${mid}) is ${got.join(',')}, the ramp says ${rampAt(mid).join(',')}`);
  const [tx, ty] = meshPixel(20, tagY);
  if (plate.get(Math.floor(tx), Math.floor(ty)).join() !== BACKGROUND.join()) faults.push('picture: region "tag" is painted for "a", which does not move it');
  return faults;
}

/** IN20's reading: the slot order is `want`, and each number is drawn in its box. */
function inspectSlotFaults(plate: Plate, legend: InspectLegend, want: string[]): string[] {
  const faults: string[] = [];
  const slots = legend.tiles[0]?.slots ?? [];
  const got = slots.map((s) => s.slot);
  if (got.join() !== want.join()) faults.push(`legend: slot order [${got.join(', ')}], the skeleton draws [${want.join(', ')}]`);
  for (const s of slots) {
    if (want[s.order] !== s.slot) faults.push(`legend: slot "${s.slot}" numbered ${s.order}, the skeleton draws it ${want.indexOf(s.slot)}`);
    const ink = inkIn(plate, s.box, INSPECT_COLOURS.slot.rgba);
    if (ink !== glyphInk(String(s.order))) faults.push(`picture: slot "${s.slot}"'s box holds ${ink} slot-colour pixels, "${s.order}" in the font is ${glyphInk(String(s.order))}`);
  }
  return faults;
}

/** IN22's reading: two halves on one transform that differ only around `idle`, whose origin moved by the copy's one change. */
function inspectMovedFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const [ta, tb] = legend.tiles;
  if (ta?.build !== 'A' || tb?.build !== 'B') return [`legend: tiles are [${legend.tiles.map((t) => t.build).join(', ')}], required [A, B]`];
  if (ta.transform.minX !== tb.transform.minX || ta.transform.maxY !== tb.transform.maxY || ta.transform.scale !== tb.transform.scale) faults.push('legend: the two halves state different transforms');
  const dy = INSPECT_MESH_PROBE.idle.movedY - INSPECT_MESH_PROBE.idle.y;
  for (const bone of ta.bones) {
    const other = tb.bones.find((b) => b.name === bone.name);
    const shift = bone.name === 'idle' ? dy : 0;
    // 1e-5 world units: the posers carry float noise of ~1e-7 in a world origin (IN01's tolerance).
    if (other === undefined || Math.abs(other.origin.world[0] - bone.origin.world[0]) > 1e-5 || Math.abs(other.origin.world[1] - bone.origin.world[1] - shift) > 1e-5) {
      faults.push(`legend: bone "${bone.name}" at (${bone.origin.world.join(', ')}) in A and (${other?.origin.world.join(', ')}) in B; the copy moves only idle, by ${dy} in y`);
    }
  }
  const ia = ta.bones.find((b) => b.name === 'idle');
  const ib = tb.bones.find((b) => b.name === 'idle');
  if (ia === undefined || ib === undefined) return [...faults, 'legend: no idle bone'];
  const near = [
    [Math.floor(ia.origin.pixel[0]) - ta.box.x, Math.floor(ia.origin.pixel[1]) - ta.box.y],
    [Math.floor(ib.origin.pixel[0]) - tb.box.x, Math.floor(ib.origin.pixel[1]) - tb.box.y],
  ];
  let differ = 0;
  let stray = '';
  for (let y = 0; y < ta.box.height; y++) {
    for (let x = 0; x < ta.box.width; x++) {
      if (plate.get(ta.box.x + x, ta.box.y + y).join() === plate.get(tb.box.x + x, tb.box.y + y).join()) continue;
      const inLabel = [ta, tb].some((t) => t.label !== undefined && x + t.box.x >= t.label.box.x && x + t.box.x < t.label.box.x + t.label.box.width && y + t.box.y >= t.label.box.y && y + t.box.y < t.label.box.y + t.label.box.height);
      if (inLabel) continue;
      differ++;
      if (!near.some(([nx, ny]) => Math.abs(x - nx) <= 2 && Math.abs(y - ny) <= 2) && stray === '') stray = `(${x}, ${y})`;
    }
  }
  if (differ === 0) faults.push('picture: the two halves are the same — the moved bone made no difference');
  if (stray !== '') faults.push(`picture: the halves differ at tile pixel ${stray}, more than 2 px from idle's origin in either build`);
  return faults;
}

/** IN24's reading: three bones on one pixel are one label, "knot +2", with all three in the legend's label and bones. */
function inspectFoldFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const tile = legend.tiles[0];
  const [kx, ky] = meshPixel(INSPECT_MESH_PROBE.knot.x, INSPECT_MESH_PROBE.knot.y).map(Math.floor);
  const at = (tile?.labels ?? []).filter((l) => l.anchor[0] === kx && l.anchor[1] === ky);
  if (at.length !== 1) return [`legend: ${at.length} label(s) on knot's pixel (${kx}, ${ky}) — [${at.map((l) => l.text).join(', ')}]; three bones on one pixel are one label`];
  const label = at[0];
  if (label.text !== 'knot +2' || label.bones.join() !== 'knot,knot_a,knot_b') faults.push(`legend: the label is ${JSON.stringify(label.text)} for [${label.bones.join(', ')}], required "knot +2" for [knot, knot_a, knot_b]`);
  for (const name of ['knot', 'knot_a', 'knot_b']) {
    const bone = tile?.bones.find((b) => b.name === name);
    if (bone === undefined || bone.undrawn !== null) faults.push(`legend: bone "${name}" is ${bone === undefined ? 'missing' : `undrawn (${bone.undrawn})`} — folding a label leaves every bone in the legend`);
  }
  const ink = inkIn(plate, label.box, INSPECT_COLOURS.name.rgba);
  if (ink !== glyphInk(label.text)) faults.push(`picture: the label's box holds ${ink} name-colour pixels, "${label.text}" in the font is ${glyphInk(label.text)}`);
  return faults;
}

/** IN25's reading: no two labels crowd each other, and `near`'s — which began on knot's — was moved with a leader. */
function inspectAvoidFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const labels = legend.tiles[0]?.labels ?? [];
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const [p, q] = [labels[i].box, labels[j].box];
      if (p.x < q.x + q.width + 1 && q.x < p.x + p.width + 1 && p.y < q.y + q.height + 1 && q.y < p.y + p.height + 1) faults.push(`legend: labels "${labels[i].text}" and "${labels[j].text}" crowd each other at (${p.x}, ${p.y}) and (${q.x}, ${q.y})`);
    }
  }
  const near = labels.find((l) => l.bones.includes('near'));
  if (near === undefined) return [...faults, 'legend: no label for near'];
  if (!near.moved) faults.push(`legend: near's label was not moved, though it begins 6 px right of knot's on the same row and "knot +2" is ${textWidthOf('knot +2')} px wide`);
  const [ax, ay] = near.anchor;
  if (plate.get(ax, ay).join() !== INSPECT_COLOURS.leader.rgba.join()) faults.push(`picture: near's anchor pixel (${ax}, ${ay}) is ${plate.get(ax, ay).join(',')}, not the leader colour — a moved label is joined to its origin`);
  return faults;
}

/** IN26's reading for `--hide-bone 'knot_*'`: the two children are left out by name and the label is knot's alone. */
function inspectFilterFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const tile = legend.tiles[0];
  for (const name of ['knot_a', 'knot_b']) {
    const bone = tile?.bones.find((b) => b.name === name);
    if (bone === undefined || bone.undrawn === null || !bone.undrawn.includes("--hide-bone knot_*")) faults.push(`legend: bone "${name}" undrawn ${JSON.stringify(bone?.undrawn)}, required the --hide-bone pattern that left it out`);
  }
  const knot = (tile?.labels ?? []).find((l) => l.bones.includes('knot'));
  if (knot?.text !== 'knot' || knot.bones.length !== 1) faults.push(`legend: knot's label is ${JSON.stringify(knot?.text)} for [${knot?.bones.join(', ')}], required "knot" alone`);
  else if (inkIn(plate, knot.box, INSPECT_COLOURS.name.rgba) !== glyphInk('knot')) faults.push('picture: knot\'s label is not "knot" in the font');
  if (JSON.stringify(legend.boneFilter) !== JSON.stringify({ include: null, exclude: ['knot_*'] })) faults.push(`legend: boneFilter ${JSON.stringify(legend.boneFilter)}`);
  return faults;
}

/** Every pixel of one exact colour in the picture, as `x,y` keys. */
function inkSet(plate: Plate, rgba: readonly number[]): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < plate.height; y++) for (let x = 0; x < plate.width; x++) if (plate.get(x, y).join() === rgba.join()) out.add(`${x},${y}`);
  return out;
}

/**
 * IN36's reading, for `--show mesh --overlay-slot strip` over the patch probe:
 * the legend lists the strip alone, its entry is the strip of the probe that has
 * no patch, and the mesh-colour pixels are exactly that probe's — counted pixel
 * by pixel against the picture of the strip with nothing else in the rig, so the
 * patch crossing it left no edge behind.
 */
function inspectSlotFilterFaults(plate: Plate, legend: InspectLegend, alone: { plate: Plate; legend: InspectLegend }): string[] {
  const faults: string[] = [];
  const meshes = legend.tiles[0]?.meshes ?? [];
  if (meshes.map((m) => m.slot).join() !== 'strip') faults.push(`legend: meshes[] lists [${meshes.map((m) => m.slot).join(', ')}], the filter keeps [strip]`);
  const strip = JSON.stringify(meshes.find((m) => m.slot === 'strip'));
  const want = JSON.stringify(alone.legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip'));
  if (strip !== want) faults.push('legend: the strip entry is not the strip of the probe without the patch');
  if (JSON.stringify(legend.slotFilter) !== JSON.stringify({ include: ['strip'], exclude: null })) faults.push(`legend: slotFilter ${JSON.stringify(legend.slotFilter)}, required {"include":["strip"],"exclude":null}`);
  const mesh = INSPECT_COLOURS.mesh.rgba;
  const got = inkSet(plate, mesh);
  const ref = inkSet(alone.plate, mesh);
  const extra = [...got].filter((k) => !ref.has(k));
  const missing = [...ref].filter((k) => !got.has(k));
  if (ref.size === 0) faults.push('picture: the strip alone draws no mesh-colour pixel, so there is nothing to count against');
  if (extra.length > 0 || missing.length > 0) faults.push(`picture: ${got.size} mesh-colour pixels, the strip alone draws ${ref.size} — ${extra.length} not the strip's (first ${extra[0] ?? '-'}), ${missing.length} of the strip's missing (first ${missing[0] ?? '-'})`);
  return faults;
}

// ---------------------------------------------------------------------------
// inspect — density (issue #1371)
// ---------------------------------------------------------------------------

/**
 * The density probe's chosen numbers, world units, in the inspect probe box
 * (every whole coordinate on a pixel centre). Two meshes whose ratio is known
 * by construction: `p`, a 20 × 20 square fanned into 8 triangles about its
 * centre (area 400), and `q`, one triangle of base 40 and height 25 (area 500,
 * its bounding box 1000 — so the box is not the area). The figure is 9
 * triangles over 900, so `p` is 2× the figure and `q` 0.2×. `p`'s top row is
 * weighted half to `p` and half to `q` (two bones, both at the origin, so
 * local is world); `q` is unweighted on `q` (one bone).
 */
const INSPECT_DENSITY_PROBE = {
  /** `p`'s side, its lower-left corner at the origin. */
  side: 20,
  /** `q`'s three corners: a right angle at the first, base along y = −20. */
  q: [[30, -20], [70, -20], [30, 5]] as Array<[number, number]>,
  /** A world point inside each part, clear of every edge, and one outside both. */
  insideP: [13, 7] as [number, number],
  insideQ: [40, -12] as [number, number],
  outside: [50, 30] as [number, number],
} as const;

/** `p`'s vertices, hull first (the eight around the edge, counter-clockwise from the origin), then the centre. */
function densityProbeSquare(): Array<[number, number]> {
  const h = INSPECT_DENSITY_PROBE.side / 2;
  const s = INSPECT_DENSITY_PROBE.side;
  return [[0, 0], [h, 0], [s, 0], [s, h], [s, s], [h, s], [0, s], [0, h], [h, h]];
}

/** The density probe — with `flat`, a third slot whose bone is scaled to 0 on x, so its posed area is 0. */
function writeInspectDensityProbe(flat = false): { outDir: string; work: string; built: string[] } {
  const square = densityProbeSquare();
  const s = INSPECT_DENSITY_PROBE.side;
  const centre = square.length - 1;
  const fan = Array.from({ length: centre }, (_, i) => [centre, i, (i + 1) % centre]).flat();
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'p', parent: 'root' },
      { name: 'q', parent: 'root' },
      ...(flat ? [{ name: 'z', parent: 'root', x: 60, y: 30, scaleX: 0 }] : []),
    ],
    slots: [
      { name: 'p', bone: 'p', attachment: 'p' },
      { name: 'q', bone: 'q', attachment: 'q' },
      ...(flat ? [{ name: 'flat', bone: 'z', attachment: 'flat' }] : []),
    ],
    skins: {
      default: {
        p: {
          p: {
            type: 'mesh',
            image: 'block.png',
            uvs: square.flatMap(([x, y]) => [x / s, 1 - y / s]),
            triangles: fan,
            hull: centre,
            weights: square.map(([x, y]) => (y === s ? [{ bone: 'p', x, y, weight: 0.5 }, { bone: 'q', x, y, weight: 0.5 }] : [{ bone: 'p', x, y, weight: 1 }])),
          },
        },
        q: { q: { type: 'mesh', image: 'block.png', uvs: [0, 1, 1, 1, 0, 0], triangles: [0, 1, 2], hull: 3, vertices: INSPECT_DENSITY_PROBE.q.flat() } },
        ...(flat ? { flat: { flat: { image: 'marker.png' } } } : {}),
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { still: { duration: 1, loop: false, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] } } }, null, 2)}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the density probe${flat ? ' with a flat slot' : ''} did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/**
 * How far a posed area or a ratio may sit from the probe's number, relative to
 * it. Not slack in the measurement: the posers carry float noise in a posed
 * vertex (IN01 holds an origin to 1e-5 world units), and on these probes it
 * reads 399.99999999999994 for 400 — fourteen orders below this, and every
 * mutant moves a ratio by more than half of itself.
 */
const DENSITY_NOISE = 1e-9;

/** `got` is not `want`, beyond the posers' float noise — or it is null where a number is required. */
const offBy = (got: number | null, want: number): boolean => got === null || Math.abs(got - want) > DENSITY_NOISE * Math.abs(want);

/** The ramp's colour at `ratio`, written out from the stated stops: linear in log2(ratio) between the two either side, each channel rounded. */
function densityRampAt(ratio: number): number[] {
  const stops = DENSITY_RAMP;
  if (ratio <= stops[0].ratio) return [...stops[0].rgba];
  if (ratio >= stops[stops.length - 1].ratio) return [...stops[stops.length - 1].rgba];
  const i = stops.findIndex((s, k) => k + 1 < stops.length && ratio >= s.ratio && ratio <= stops[k + 1].ratio);
  const t = (Math.log2(ratio) - Math.log2(stops[i].ratio)) / (Math.log2(stops[i + 1].ratio) - Math.log2(stops[i].ratio));
  return [0, 1, 2, 3].map((c) => Math.round(stops[i].rgba[c] + (stops[i + 1].rgba[c] - stops[i].rgba[c]) * t));
}

/** Each part's area and the figure's, from the probe's numbers by hand. */
function densityProbeExpected(): { p: number; q: number; figure: number; ratioP: number; ratioQ: number } {
  const [[ax, ay], [bx], [, cy]] = INSPECT_DENSITY_PROBE.q;
  const p = INSPECT_DENSITY_PROBE.side ** 2;
  const q = ((bx - ax) * (cy - ay)) / 2;
  const fanned = densityProbeSquare().length - 1;
  const figure = (fanned + 1) / (p + q);
  return { p, q, figure, ratioP: fanned / p / figure, ratioQ: 1 / q / figure };
}

/**
 * IN41's reading, for `--show density` over the density probe: the figure is 9
 * triangles over 900, `p` reads 2 and `q` 0.2 as the probe's numbers give them,
 * each with its bones, and the picture holds each part's ramp colour — `p`'s on
 * every pixel centred in its square and nowhere else.
 */
function inspectDensityFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const want = densityProbeExpected();
  const d = legend.tiles[0]?.density;
  if (d === undefined) return ['legend: the tile states no density'];
  if (JSON.stringify(legend.density?.ramp) !== JSON.stringify(DENSITY_RAMP.map((s) => ({ ratio: s.ratio, rgba: [...s.rgba] })))) faults.push('legend: density.ramp is not the stated stops');
  if (d.figure.slots !== 2 || d.figure.triangles !== 9 || offBy(d.figure.area, want.p + want.q)) faults.push(`legend: figure ${JSON.stringify(d.figure)}, required 2 slots, 9 triangles, area ${want.p + want.q}`);
  const rows = new Map(d.slots.map((r) => [r.slot, r]));
  const p = rows.get('p');
  const q = rows.get('q');
  if (d.slots.map((r) => `${r.slot}:${r.order}`).join() !== 'p:0,q:1') faults.push(`legend: rows ${d.slots.map((r) => `${r.slot}:${r.order}`).join()}, required p:0,q:1`);
  if (p === undefined || q === undefined) return [...faults, 'legend: a part has no row'];
  if (p.kind !== 'mesh' || p.vertices !== 9 || p.triangles !== 8 || p.hull !== 8 || offBy(p.area, want.p)) faults.push(`legend: p is ${p.kind} ${p.vertices}v ${p.triangles}t hull ${String(p.hull)} area ${p.area}, required mesh 9v 8t hull 8 area ${want.p}`);
  if (q.triangles !== 1 || offBy(q.area, want.q)) faults.push(`legend: q has ${q.triangles} triangle(s) over ${q.area}, required 1 over ${want.q}`);
  if (offBy(p.ratio, want.ratioP)) faults.push(`legend: p's ratio ${String(p.ratio)}, required ${want.ratioP} (8 / ${want.p} over 9 / ${want.p + want.q})`);
  if (offBy(q.ratio, want.ratioQ)) faults.push(`legend: q's ratio ${String(q.ratio)}, required ${want.ratioQ} (1 / ${want.q} over 9 / ${want.p + want.q})`);
  if (p.boneNames.join() !== 'p,q' || p.bones !== 2) faults.push(`legend: p is weighted to ${p.bones} [${p.boneNames.join(', ')}], required 2 [p, q]`);
  if (q.boneNames.join() !== 'q' || q.bones !== 1) faults.push(`legend: q is weighted to ${q.bones} [${q.boneNames.join(', ')}], required its slot's one bone [q]`);
  const colourP = densityRampAt(want.ratioP);
  const colourQ = densityRampAt(want.ratioQ);
  if (JSON.stringify(p.rgba) !== JSON.stringify(colourP)) faults.push(`legend: p is painted ${JSON.stringify(p.rgba)}, the stops give ${JSON.stringify(colourP)} at ${want.ratioP}`);
  const at = (w: readonly [number, number]): [number, number] => {
    const [x, y] = meshPixel(w[0], w[1]);
    return [Math.floor(x), Math.floor(y)];
  };
  for (const [name, w, rgba] of [['p', INSPECT_DENSITY_PROBE.insideP, colourP], ['q', INSPECT_DENSITY_PROBE.insideQ, colourQ], ['outside both', INSPECT_DENSITY_PROBE.outside, [...BACKGROUND]]] as const) {
    const [x, y] = at(w);
    if (plate.get(x, y).join() !== rgba.join()) faults.push(`picture: (${x}, ${y}), ${name}, is ${plate.get(x, y).join(',')}, required ${rgba.join(',')}`);
  }
  // p's square spans whole world units, so its corners sit on pixel centres and every centre from one to the other is in it.
  const [x0, y1] = at([0, 0]);
  const [x1, y0] = at([INSPECT_DENSITY_PROBE.side, INSPECT_DENSITY_PROBE.side]);
  const ink = inkSet(plate, colourP);
  const box = (x1 - x0 + 1) * (y1 - y0 + 1);
  const outsideBox = [...ink].filter((k) => {
    const [x, y] = k.split(',').map(Number);
    return x < x0 || x > x1 || y < y0 || y > y1;
  });
  if (ink.size !== box || outsideBox.length > 0) faults.push(`picture: ${ink.size} pixels in p's colour, ${outsideBox.length} outside its square; its square holds ${box} pixel centres`);
  return faults;
}

/**
 * IN43's reading over the patch probe: `--overlay-slot strip` lists and paints
 * the strip alone, and its figure — and so the strip's ratio — is the
 * unfiltered run's, over all three slots.
 */
function inspectDensityFilterFaults(filtered: { plate: Plate; legend: InspectLegend }, all: { plate: Plate; legend: InspectLegend }): string[] {
  const faults: string[] = [];
  const f = filtered.legend.tiles[0]?.density;
  const u = all.legend.tiles[0]?.density;
  if (f === undefined || u === undefined) return ['legend: a run states no density'];
  if (u.figure.slots !== 3) faults.push(`the unfiltered figure is over ${u.figure.slots} slots, the patch probe shows 3`);
  if (JSON.stringify(f.figure) !== JSON.stringify(u.figure)) faults.push(`legend: the filtered figure ${JSON.stringify(f.figure)} is not the unfiltered ${JSON.stringify(u.figure)}`);
  if (f.slots.map((r) => r.slot).join() !== 'strip') faults.push(`legend: rows [${f.slots.map((r) => r.slot).join(', ')}], the filter keeps [strip]`);
  if (JSON.stringify(f.slots[0]) !== JSON.stringify(u.slots.find((r) => r.slot === 'strip'))) faults.push("legend: the filtered strip row is not the unfiltered run's");
  const [tx, ty] = meshPixel(20, INSPECT_MESH_PROBE.tagY);
  const tag = [Math.floor(tx), Math.floor(ty)] as const;
  if (all.plate.get(...tag).join() === BACKGROUND.join()) faults.push('the unfiltered run leaves the tag unpainted, so its absence would prove nothing');
  if (filtered.plate.get(...tag).join() !== BACKGROUND.join()) faults.push(`picture: --overlay-slot strip paints the tag at (${tag[0]}, ${tag[1]})`);
  return faults;
}

function runInspectCut2(cut1: InspectProbe): number {
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const probe = writeInspectMeshProbe(INSPECT_MESH_PROBE.idle.y);
  const moved = writeInspectMeshProbe(INSPECT_MESH_PROBE.idle.movedY);
  const built = [...probe.built, ...moved.built];
  const outPng = (name: string): string => join(probe.work, `${name}.png`);
  const boxFlag = ['--viewport', `${INSPECT_PROBE.box.x},${INSPECT_PROBE.box.y},${INSPECT_PROBE.box.width},${INSPECT_PROBE.box.height}`, '--max', String(INSPECT_PROBE.max)];
  const legendOf = (png: string): InspectLegend => JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) as InspectLegend;
  /** One CLI run over the mesh probe in the probe box, read back as the picture and the legend — or the probe lines saying why not. */
  const viewOf = (name: string, args: string[]): { plate: Plate; legend: InspectLegend; stdout: string } | string => {
    if (built.length > 0) return built.join('; ');
    const run = runCli(['inspect', '--candidate', probe.outDir, ...boxFlag, ...args, '--out', outPng(name)]);
    if (run.status !== 0) return `inspect ${args.join(' ')} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`;
    return { plate: readPlate(outPng(name)), legend: legendOf(outPng(name)), stdout: run.stdout };
  };
  const held = (probes: string[]): boolean => probes.length === 0;
  const control = (name: string, args: string[], read: (plate: Plate, legend: InspectLegend, stdout: string) => string[], clean: string, why: string): void => {
    const got = viewOf(name.slice(0, 4), args);
    const probes = typeof got === 'string' ? [got] : read(got.plate, got.legend, got.stdout);
    say(name, held(probes), probeDetail(held(probes), probes, clean), why);
  };
  const skeletonSlots = (): string[] => (JSON.parse(readFileSync(join(probe.outDir, 'skeleton.json'), 'utf8')) as { slots: Array<{ name: string }> }).slots.map((s) => s.name);

  control(
    'IN16_MESH_EDGES_ARE_DRAWN_THROUGH_THE_VERTEX_PIXELS_THE_LEGEND_STATES',
    ['--show', 'mesh'],
    inspectMeshFaults,
    'the strip\'s legend entry is the spec\'s mesh — 6 vertices, 4 triangles, hull 6, 9 edges — every vertex at the world point the spec states and the pixel the probe box puts it at, each vertex pixel in the mesh colour, every edge\'s midpoint within a pixel of it, and the region "tag" undrawn',
    'issue #1357: the mesh view answers "what is the triangulation here", so its marks sit on the vertices the legend names or the legend is not their key',
  );
  control(
    'IN17_THE_HULL_IS_THE_OUTLINE_AND_NOT_THE_INSIDE_EDGES',
    ['--show', 'mesh,hull'],
    inspectHullFaults,
    'the six hull edges in the hull colour at their midpoints; the three inside edges in the mesh colour and not the hull\'s',
    'issue #1357: a hull is vertices 0..hull−1 in order and back — drawn over every edge it would say nothing the mesh view does not',
  );
  control(
    'IN18_THE_WEIGHT_HEAT_AT_A_VERTEX_IS_THE_RAMP_AT_THAT_VERTEXS_WEIGHT',
    ['--show', 'weights:a'],
    inspectWeightFaults,
    `the legend's weights for "a" are the spec's [${INSPECT_MESH_PROBE.weightA.join(', ')}] and the region's [0, 0, 0, 0]; each vertex pixel is the ramp at its weight — the stops themselves at 1 and 0.5, the background at 0 — and the bottom edge a quarter along the ramp at 0.875, interpolated here from the stated stops`,
    'issue #1357: "what does this bone move" is read off the heat, so the colour at a vertex is that vertex\'s weight through the ramp the legend states, read off skeleton.json rather than re-derived from a pose',
  );
  {
    const probes: string[] = [];
    if (built.length > 0) probes.push(...built);
    else {
      for (const [args, fragments] of [
        [['--show', 'weights:elbow'], [`--show weights:elbow: no bone of that name; the bones are [${INSPECT_MESH_BONES.join(', ')}]`]],
        [['--show', 'weights'], ['--show "weights" needs the bone whose weights it paints: weights:<bone>']],
        [['--show', 'weights:'], ['--show "weights:" needs the bone']],
      ] as Array<[string[], string[]]>) {
        const out = outPng(`w-refused-${args[1].length}`);
        const run = runCli(['inspect', '--candidate', probe.outDir, ...boxFlag, ...args, '--out', out]);
        const missing = fragments.filter((f) => !run.stderr.includes(f));
        if (run.status !== 2 || missing.length > 0) probes.push(`${args.join(' ')}: exit ${String(run.status)}, missing ${JSON.stringify(missing)} from: ${run.stderr.trim().split('\n')[0]}`);
        if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
      }
      const idle = viewOf('weights-idle', ['--show', 'weights:idle']);
      if (typeof idle === 'string') probes.push(idle);
      else {
        if (!idle.stdout.includes('weights: bone "idle" weights no vertex of any region or mesh shows here — nothing painted')) probes.push(`weights:idle printed no line saying it painted nothing: ${idle.stdout.trim().split('\n').slice(-4).join(' | ')}`);
        let painted = 0;
        for (let y = 0; y < idle.plate.height; y++) for (let x = 0; x < idle.plate.width; x++) if (idle.plate.get(x, y).join() !== BACKGROUND.join()) painted++;
        if (painted !== 0) probes.push(`weights:idle painted ${painted} pixel(s); a bone that weights nothing draws nothing`);
      }
    }
    say(
      'IN19_AN_UNKNOWN_WEIGHTS_BONE_IS_REFUSED_BY_NAME_AND_ONE_THAT_WEIGHTS_NOTHING_SAYS_SO',
      held(probes),
      probeDetail(held(probes), probes, 'weights:elbow refused naming the eight bones, weights and weights: refused asking for one — each exit 2 writing nothing; weights:idle exit 0, no pixel painted and a line saying so'),
      'issue #1357: a bone the build lacks is a miss named with its roster; a bone that moves nothing is an answer, and an empty picture with no sentence would read as a fault in the tool',
    );
  }
  {
    const probes: string[] = [];
    const declared = built.length > 0 ? [] : skeletonSlots();
    const setup = viewOf('slots-setup', ['--show', 'slots']);
    if (typeof setup === 'string') probes.push(setup);
    else probes.push(...inspectSlotFaults(setup.plate, setup.legend, declared).map((f) => `setup: ${f}`));
    // The key at 0.5 s moves strip one place later. On render's 12 fps grid it first shows on frame 7: six steps of
    // 1/12 s reach 0.49999999999999994 s, short of the key, in both posers (render --geometry records the same), so
    // frame 5 is held to the declared order and frame 7 to the swap.
    const swapped = [...declared].reverse();
    for (const [t, want] of [[5 / 12, declared], [7 / 12, swapped]] as Array<[number, string[]]>) {
      const run = viewOf(`slots-${t}`, ['--show', 'slots', '--animation', 'swap', '--at', String(t)]);
      if (typeof run === 'string') probes.push(run);
      else probes.push(...inspectSlotFaults(run.plate, run.legend, want).map((f) => `swap at ${t}s: ${f}`));
    }
    say(
      'IN20_SLOT_NUMBERS_ARE_THE_SKELETONS_DRAW_ORDER_AT_THE_POSE_DRAWN',
      held(probes),
      probeDetail(held(probes), probes, `at the setup pose the order is skeleton.json's slots array [${declared.join(', ')}]; on swap at frame 5 the same, and at frame 7 — the first its 0.5 s key shows on — strip one place later, [${swapped.join(', ')}]; each number drawn in the font in its box`),
      'issue #1357: "which is drawn over which" is the draw order at the moment drawn, so a drawOrder key is read where the pose put it, not off the setup list',
    );
  }
  {
    const probes: string[] = [];
    const self = built.length > 0 ? null : runCli(['inspect', '--candidate', probe.outDir, '--compare', probe.outDir, ...boxFlag, '--show', 'bones,names,mesh,slots', '--out', outPng('self')]);
    if (self === null) probes.push(...built);
    else if (self.status !== 0) probes.push(`inspect --compare itself exited ${String(self.status)}: ${self.stderr.trim().slice(0, 300)}`);
    else {
      const plate = readPlate(outPng('self'));
      const legend = legendOf(outPng('self'));
      const [ta, tb] = legend.tiles;
      if (legend.builds?.length !== 2 || legend.builds[0].skeletonSha256 !== legend.builds[1].skeletonSha256) probes.push(`legend: builds ${JSON.stringify(legend.builds)}, required two of one skeleton`);
      if (!self.stdout.includes('poser    A: rigc core') || !self.stdout.includes('poser    B: rigc core')) probes.push('the run did not name the poser of each half');
      const w = legend.viewport.width;
      if (ta === undefined || tb === undefined || tb.box.x !== ta.box.x + w + SHEET_GAP || tb.box.y !== ta.box.y) probes.push(`legend: halves at (${ta?.box.x}, ${ta?.box.y}) and (${tb?.box.x}, ${tb?.box.y}), required side by side ${SHEET_GAP} px apart`);
      else {
        if (JSON.stringify({ ...ta.transform, x0: 0 }) !== JSON.stringify({ ...tb.transform, x0: 0 })) probes.push('legend: the halves state different transforms');
        if (ta.label?.text !== 'A core' || tb.label?.text !== 'B core') probes.push(`legend: half labels ${JSON.stringify(ta.label?.text)} and ${JSON.stringify(tb.label?.text)}, required "A core" and "B core"`);
        let differ = 0;
        for (let y = 0; y < ta.box.height; y++) {
          for (let x = 0; x < ta.box.width; x++) {
            const lb = ta.label?.box;
            if (lb !== undefined && x + ta.box.x >= lb.x && x + ta.box.x < lb.x + lb.width && y + ta.box.y >= lb.y && y + ta.box.y < lb.y + lb.height) continue;
            if (plate.get(ta.box.x + x, ta.box.y + y).join() !== plate.get(tb.box.x + x, tb.box.y + y).join()) differ++;
          }
        }
        if (differ !== 0) probes.push(`picture: a build beside itself differs in ${differ} pixel(s) outside the half labels`);
      }
    }
    say(
      'IN21_A_BUILD_COMPARED_WITH_ITSELF_IS_TWO_IDENTICAL_HALVES_ON_ONE_TRANSFORM',
      held(probes),
      probeDetail(held(probes), probes, 'bones, names, mesh and slots of the mesh probe beside itself: two halves side by side on one transform, labelled "A core" and "B core", one skeleton sha256 twice, every pixel outside the two labels equal, and the poser of each named on its own line'),
      'issue #1357: the positive control under every compare — a difference between the halves is a difference between the builds only if two copies of one build show none',
    );
  }
  control(
    'IN22_A_ONE_BONE_CHANGE_DIFFERS_EXACTLY_WHERE_THAT_BONE_IS',
    ['--compare', moved.outDir, '--show', 'bones'],
    inspectMovedFaults,
    `the mesh probe beside its copy with idle lowered ${INSPECT_MESH_PROBE.idle.y - INSPECT_MESH_PROBE.idle.movedY} units: one transform; every bone at one world origin in both halves but idle, which is ${INSPECT_MESH_PROBE.idle.movedY - INSPECT_MESH_PROBE.idle.y} in y off; the halves differ, and only within 2 px of idle's origin in either`,
    'issue #1357: "did this change move anything" is answered by the two halves differing where the change is and nowhere else — on one grid, or a whole half would differ for the framing alone',
  );
  {
    const probes: string[] = [];
    const refusals: Array<[string[], string[]]> = [
      [['--zoom', 'bone:knot'], ['the --compare build: --zoom "bone:knot": no bone or slot of that name. Bones: [root, arm, fore, pin]']],
      [['--animation', 'swap', '--at', '0'], ['the --compare build: no animation "swap" in this skeleton; it has [wave]']],
      [['--show', 'weights:a'], ['the --compare build: --show weights:a: no bone of that name; the bones are [root, arm, fore, pin]']],
      [['--bone', 'knot*'], ['the --compare build: --bone "knot*" matches no bone; the bones are [root, arm, fore, pin]']],
    ];
    for (const [i, [args, fragments]] of refusals.entries()) {
      if (built.length > 0 || cut1.built.length > 0) {
        probes.push(...built, ...cut1.built);
        break;
      }
      const out = outPng(`c-refused-${i}`);
      const run = runCli(['inspect', '--candidate', probe.outDir, '--compare', cut1.outDir, ...(args.includes('--zoom') ? [] : boxFlag), ...args, '--out', out]);
      const missing = fragments.filter((f) => !run.stderr.includes(f));
      if (run.status !== 2 || missing.length > 0) probes.push(`${args.join(' ')}: exit ${String(run.status)}, missing ${JSON.stringify(missing)} from: ${run.stderr.trim().split('\n')[0]}`);
      if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
    }
    say(
      'IN23_TWO_BUILDS_THAT_CANNOT_SHARE_A_VIEW_ARE_REFUSED_NAMING_WHICH_AND_WHY',
      held(probes),
      probeDetail(held(probes), probes, `${refusals.length} refusals of the mesh probe beside the cut-1 probe — a zoom bone, an animation, a weights bone and a --bone pattern the second build lacks — each exit 2, naming the --compare build and its roster, writing nothing`),
      'issue #1357: a compare is one view of two builds, so a name only one of them has is refused naming the one that lacks it — never a picture with half of it framed on nothing',
    );
  }
  control(
    'IN24_BONES_ON_ONE_PIXEL_ARE_ONE_LABEL_AND_THE_LEGEND_KEEPS_EVERY_BONE',
    ['--show', 'names'],
    inspectFoldFaults,
    'knot, knot_a and knot_b, three bones on one origin pixel, are one label "knot +2" whose legend entry lists all three, every one of them drawn in the legend\'s bones, and the label\'s box holds the text\'s ink exactly',
    'issue #1357 (HQ, reading cut 1\'s trailer picture): three names stacked under one origin made the head unreadable; one label per pixel is what a reader can take in, and the legend is where the rest stay',
  );
  control(
    'IN25_A_LABEL_THAT_WOULD_OVERPRINT_ANOTHER_IS_MOVED_WITH_A_LEADER',
    ['--show', 'names'],
    inspectAvoidFaults,
    'near\'s label begins 6 px right of knot\'s on the same row and would overprint it: it is moved, no two labels crowd each other, and a leader joins it to its origin',
    'issue #1357 (HQ): labels of different origins overprinted horizontally on the trailer\'s fringe chains; moving the later one down, in declaration order, is deterministic and keeps every label readable',
  );
  {
    const probes: string[] = [];
    const hidden = viewOf('filter-hide', ['--show', 'bones,names', '--hide-bone', 'knot_*']);
    if (typeof hidden === 'string') probes.push(hidden);
    else probes.push(...inspectFilterFaults(hidden.plate, hidden.legend));
    const only = viewOf('filter-only', ['--show', 'bones', '--bone', 'knot*']);
    if (typeof only === 'string') probes.push(only);
    else {
      const tile = only.legend.tiles[0];
      const drawnNames = (tile?.bones ?? []).filter((b) => b.undrawn === null).map((b) => b.name);
      if (drawnNames.join() !== 'knot,knot_a,knot_b') probes.push(`--bone knot*: drew [${drawnNames.join(', ')}], required [knot, knot_a, knot_b]`);
      const [ax, ay] = meshPixel(0, 0).map(Math.floor);
      if (inkIn(only.plate, { x: ax - 1, y: ay - 1, width: 3, height: 3 }, INSPECT_COLOURS.origin.rgba) !== 0) probes.push('--bone knot*: bone a\'s origin mark is drawn');
      const a = tile?.bones.find((b) => b.name === 'a');
      if (a?.undrawn !== 'not matched by --bone knot*') probes.push(`--bone knot*: a undrawn ${JSON.stringify(a?.undrawn)}`);
    }
    if (built.length === 0) {
      const out = outPng('filter-refused');
      const run = runCli(['inspect', '--candidate', probe.outDir, ...boxFlag, '--bone', 'zz*', '--out', out]);
      const want = `--bone "zz*" matches no bone; the bones are [${INSPECT_MESH_BONES.join(', ')}]`;
      if (run.status !== 2 || !run.stderr.includes(want)) probes.push(`--bone zz*: exit ${String(run.status)}: ${run.stderr.trim().split('\n')[0]}`);
      if (existsSync(out)) probes.push(`--bone zz*: refused and still wrote ${out}`);
    }
    say(
      'IN26_THE_BONE_FILTER_DRAWS_WHAT_ITS_GLOBS_SAY_AND_REFUSES_ONE_THAT_MATCHES_NOTHING',
      held(probes),
      probeDetail(held(probes), probes, "--hide-bone 'knot_*' leaves the two children out by name and knot's label is its own; --bone 'knot*' draws those three and no other mark, the rest undrawn naming the pattern; --bone 'zz*' refused naming the eight bones, exit 2, nothing written"),
      'issue #1357 (HQ): a picture of eighty bones is read a chain at a time; a pattern that matches nothing is a typo, refused with the roster rather than an empty picture',
    );
  }
  {
    const probes = [...built];
    const args = ['--compare', moved.outDir, ...boxFlag, '--show', 'art,weights:b,mesh,hull,slots,bones,names', '--animation', 'swap', '--at', '0,0.5'];
    const runs = built.length === 0 ? ['det2-a', 'det2-b'].map((n) => runCli(['inspect', '--candidate', probe.outDir, ...args, '--out', outPng(n)])) : [];
    const filtered = built.length === 0 ? runCli(['inspect', '--candidate', probe.outDir, ...args, '--hide-bone', 'knot', '--out', outPng('det2-f')]) : null;
    for (const r of [...runs, ...(filtered === null ? [] : [filtered])]) if (r.status !== 0) probes.push(`inspect exited ${String(r.status)}: ${r.stderr.trim().slice(0, 300)}`);
    if (probes.length === 0) {
      for (const ext of ['.png', '.json']) {
        if (!readFileSync(outPng('det2-a').replace('.png', ext)).equals(readFileSync(outPng('det2-b').replace('.png', ext)))) probes.push(`two runs wrote different ${ext} bytes`);
      }
      if (readFileSync(outPng('det2-a')).equals(readFileSync(outPng('det2-f')))) probes.push('--hide-bone knot wrote the same picture, so the comparison above could not tell two pictures apart');
    }
    say(
      'IN27_TWO_RUNS_OF_A_COMPARE_OF_EVERY_NEW_VIEW_WRITE_THE_SAME_BYTES',
      held(probes),
      probeDetail(held(probes), probes, 'two processes over a compare of every cut-2 view at two times: PNG and legend byte-identical; a third with --hide-bone knot differs'),
      'issue #1357: determinism held as A18 holds a build — labels are placed in declaration order, never in an order a map or a hash chooses',
    );
  }

  // IN28–IN35 — the mutants: each planted defect red by name, under the control that exists to see it.
  if (built.length === 0) {
    const box = { kind: 'viewport' as const, x: INSPECT_PROBE.box.x, y: INSPECT_PROBE.box.y, width: INSPECT_PROBE.box.width, height: INSPECT_PROBE.box.height };
    const base = (over: Partial<InspectRequest>): InspectRequest => inspectProbeRequest({ frame: box, ...over });
    const mutants: Array<[string, InspectPlant, Partial<InspectRequest>, (r: ReturnType<typeof inspectCandidate>) => string[], string, string?]> = [
      ['IN28_MESH_EDGES_ONE_PIXEL_OFF_THEIR_VERTICES_ARE_RED', { meshShift: [1, 0] }, { show: ['mesh'] }, (r) => inspectMeshFaults(r.plate, r.legend), 'IN16\'s reading'],
      ['IN29_A_HULL_DRAWN_AS_EVERY_EDGE_IS_RED', { hullAllEdges: true }, { show: ['mesh', 'hull'] }, (r) => inspectHullFaults(r.plate, r.legend), 'IN17\'s reading'],
      ['IN30_THE_WRONG_BONES_WEIGHTS_ARE_RED', { weightsOf: 'b' }, { show: ['weights'], weightsBone: 'a' }, (r) => inspectWeightFaults(r.plate, r.legend), 'IN18\'s reading'],
      ['IN31_SLOTS_NUMBERED_AGAINST_THE_DRAW_ORDER_ARE_RED', { slotsReversed: true }, { show: ['slots'] }, (r) => inspectSlotFaults(r.plate, r.legend, skeletonSlots()), 'IN20\'s reading'],
      ['IN32_A_COMPARE_THAT_DRAWS_THE_FIRST_BUILD_TWICE_IS_RED', { compareFirstTwice: true }, { show: ['bones'] }, (r) => inspectMovedFaults(r.plate, r.legend), 'IN22\'s reading', moved.outDir],
      ['IN33_NAMES_NOT_FOLDED_ON_A_SHARED_PIXEL_ARE_RED', { noFold: true }, { show: ['names'] }, (r) => inspectFoldFaults(r.plate, r.legend), 'IN24\'s reading'],
      ['IN34_LABELS_LEFT_OVERPRINTING_EACH_OTHER_ARE_RED', { noAvoid: true }, { show: ['names'] }, (r) => inspectAvoidFaults(r.plate, r.legend), 'IN25\'s reading'],
      ['IN35_A_BONE_FILTER_IGNORED_IS_RED', { ignoreFilter: true }, { show: ['bones', 'names'], boneFilter: { exclude: ['knot_*'] } }, (r) => inspectFilterFaults(r.plate, r.legend), 'IN26\'s reading'],
    ];
    // The same readings over the same requests with nothing planted are clean — or a red mutant would prove nothing.
    for (const [name, plant, over, read, by, compareDir] of mutants) {
      const clean = read(inspectView2(probe.outDir, base(over), {}, compareDir));
      const planted = read(inspectView2(probe.outDir, base(over), plant, compareDir));
      say(
        name,
        clean.length === 0 && planted.length > 0,
        clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${by} found nothing` : `${JSON.stringify(plant)} planted: ${by} names it — ${planted[0]}; the same request unplanted reads clean`,
        'issue #1357: a control nobody has seen fail is not a control — each defect cut 2 can make is planted in the view and caught by name',
      );
    }
  } else {
    say('IN28_MUTANTS', false, `the mesh probe did not build, so no mutant ran: ${built.join('; ')}`, '');
  }

  // IN36–IN40 — the slot filter (issue #1363): `--overlay-slot` / `--hide-overlay-slot` over the per-slot views.
  {
    const patched = writeInspectMeshProbe(INSPECT_MESH_PROBE.idle.y, true);
    const prereq = [...built, ...patched.built];
    const slotsOf = (dir: string): string[] => (JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as { slots: Array<{ name: string }> }).slots.map((s) => s.name);
    const viewP = (name: string, args: string[]): { plate: Plate; legend: InspectLegend; stdout: string } | string => {
      if (prereq.length > 0) return prereq.join('; ');
      const run = runCli(['inspect', '--candidate', patched.outDir, ...boxFlag, ...args, '--out', outPng(name)]);
      if (run.status !== 0) return `inspect ${args.join(' ')} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`;
      return { plate: readPlate(outPng(name)), legend: legendOf(outPng(name)), stdout: run.stdout };
    };
    const mesh = INSPECT_COLOURS.mesh.rgba;
    const pixelAt = (p: [number, number]): [number, number] => {
      const [x, y] = meshPixel(...p);
      return [Math.floor(x), Math.floor(y)];
    };
    {
      const probes: string[] = [];
      let counts = '';
      const alone = viewOf('sf-alone', ['--show', 'mesh']);
      const full = viewP('sf-full', ['--show', 'mesh']);
      const kept = viewP('sf-keep', ['--show', 'mesh', '--overlay-slot', 'strip']);
      for (const v of [alone, full, kept]) if (typeof v === 'string') probes.push(v);
      if (typeof alone !== 'string' && typeof full !== 'string' && typeof kept !== 'string') {
        probes.push(...inspectSlotFilterFaults(kept.plate, kept.legend, alone));
        const fullInk = inkSet(full.plate, mesh).size;
        const keptInk = inkSet(kept.plate, mesh).size;
        counts = `${keptInk} of the unfiltered ${fullInk}`;
        if (fullInk <= keptInk) probes.push(`the unfiltered picture draws ${fullInk} mesh-colour pixels, the filtered ${keptInk} — the patch drew nothing to leave out`);
        if (full.legend.slotFilter !== undefined) probes.push('the unfiltered legend states a slotFilter');
      }
      // weights: the tag is a region on b, painted for b unfiltered; the filter keeping the strip leaves it unpainted.
      const [tx, ty] = pixelAt([20, INSPECT_MESH_PROBE.tagY]);
      const heatAll = viewP('sf-heat-all', ['--show', 'weights:b']);
      const heatKept = viewP('sf-heat-keep', ['--show', 'weights:b', '--overlay-slot', 'strip']);
      if (typeof heatAll === 'string') probes.push(heatAll);
      else if (heatAll.plate.get(tx, ty).join() === BACKGROUND.join()) probes.push('weights:b unfiltered leaves the tag unpainted, so its absence below would prove nothing');
      if (typeof heatKept === 'string') probes.push(heatKept);
      else {
        if (heatKept.plate.get(tx, ty).join() !== BACKGROUND.join()) probes.push(`weights:b --overlay-slot strip paints the tag at (${tx}, ${ty})`);
        if ((heatKept.legend.tiles[0]?.meshes ?? []).map((m) => m.slot).join() !== 'strip') probes.push('weights:b --overlay-slot strip: meshes[] is not [strip]');
      }
      // slots: a glob, and a kept slot keeps its place in the whole draw order.
      const numbered = viewP('sf-slots', ['--show', 'slots', '--overlay-slot', 'pa*']);
      if (typeof numbered === 'string') probes.push(numbered);
      else {
        const place = slotsOf(patched.outDir).indexOf('patch');
        const slots = numbered.legend.tiles[0]?.slots ?? [];
        if (slots.length !== 1 || slots[0].slot !== 'patch' || slots[0].order !== place) probes.push(`--overlay-slot pa*: slots[] ${JSON.stringify(slots.map((s) => [s.slot, s.order]))}, required [["patch",${place}]]`);
        else {
          const ink = inkSet(numbered.plate, INSPECT_COLOURS.slot.rgba).size;
          const want = glyphInk(String(place));
          if (inkIn(numbered.plate, slots[0].box, INSPECT_COLOURS.slot.rgba) !== want || ink !== want) probes.push(`--overlay-slot pa*: ${ink} slot-colour pixels in the picture, the one number "${place}" in its box is ${want}`);
        }
      }
      say(
        'IN36_THE_SLOT_FILTER_DRAWS_ONLY_THE_SLOTS_ITS_GLOBS_KEEP',
        held(probes),
        probeDetail(held(probes), probes, `--show mesh --overlay-slot strip over the probe with a patch crossing the strip: meshes[] is [strip], that entry is the strip of the probe without the patch, and the mesh-colour pixels are exactly that probe's, pixel for pixel (${counts}); weights:b leaves unpainted the tag region it paints unfiltered; --overlay-slot 'pa*' numbers the patch alone, at its place in the whole draw order; slotFilter states the patterns`),
        'issue #1363: where slots stack, "does this part\'s edge follow that bone" has no pixel to read until the part is drawn alone — and the art stays whole, being what the edge is read against',
      );
    }
    {
      const probes: string[] = [];
      const full = viewP('sf-full2', ['--show', 'mesh']);
      const kept = viewP('sf-keep2', ['--show', 'mesh', '--overlay-slot', 'strip']);
      const hidden = viewP('sf-hide', ['--show', 'mesh', '--hide-overlay-slot', 'strip']);
      const both = viewP('sf-both', ['--show', 'mesh', '--overlay-slot', '*', '--hide-overlay-slot', 'strip']);
      for (const v of [full, kept, hidden, both]) if (typeof v === 'string') probes.push(v);
      if (typeof full !== 'string' && typeof kept !== 'string' && typeof hidden !== 'string' && typeof both !== 'string') {
        const listed = (hidden.legend.tiles[0]?.meshes ?? []).map((m) => m.slot);
        const others = slotsOf(patched.outDir).filter((s) => s !== 'strip');
        if (listed.join() !== others.join()) probes.push(`legend: meshes[] lists [${listed.join(', ')}], the complement of strip is [${others.join(', ')}]`);
        if (JSON.stringify(hidden.legend.slotFilter) !== JSON.stringify({ include: null, exclude: ['strip'] })) probes.push(`legend: slotFilter ${JSON.stringify(hidden.legend.slotFilter)}`);
        for (const [v, p] of INSPECT_MESH_PROBE.strip.entries()) {
          const [x, y] = pixelAt(p);
          if (hidden.plate.get(x, y).join() === mesh.join()) probes.push(`picture: strip vertex ${v}'s pixel (${x}, ${y}) is in the mesh colour with the strip hidden`);
        }
        for (const [v, p] of INSPECT_MESH_PROBE.patch.entries()) {
          const [x, y] = pixelAt(p);
          if (hidden.plate.get(x, y).join() !== mesh.join()) probes.push(`picture: patch vertex ${v}'s pixel (${x}, ${y}) is not in the mesh colour`);
        }
        const all = inkSet(full.plate, mesh);
        const union = new Set([...inkSet(kept.plate, mesh), ...inkSet(hidden.plate, mesh)]);
        const off = [...all].filter((k) => !union.has(k)).length + [...union].filter((k) => !all.has(k)).length;
        if (off !== 0) probes.push(`picture: the kept and the hidden pictures' mesh pixels together differ from the unfiltered picture's in ${off} pixel(s)`);
        if (!readFileSync(outPng('sf-hide')).equals(readFileSync(outPng('sf-both')))) probes.push("--overlay-slot '*' --hide-overlay-slot strip wrote a different picture from --hide-overlay-slot strip");
      }
      say(
        'IN37_THE_HIDDEN_SLOTS_ARE_THE_COMPLEMENT',
        held(probes),
        probeDetail(held(probes), probes, "--hide-overlay-slot strip lists every other slot, draws no strip vertex and every patch vertex; the kept and the hidden pictures' mesh pixels together are the unfiltered picture's exactly; --overlay-slot '*' before it draws the same bytes"),
        'issue #1363: the two flags are one statement each way round, so each draws what the other leaves out and nothing else',
      );
    }
    {
      const probes: string[] = [...prereq, ...cut1.built];
      if (probes.length === 0) {
        const slots = slotsOf(patched.outDir).join(', ');
        const refusals: Array<[string[], string]> = [
          [['--overlay-slot', 'zz*'], `--overlay-slot "zz*" matches no slot; the slots are [${slots}]`],
          [['--hide-overlay-slot', 'strip,neck'], `--hide-overlay-slot "neck" matches no slot; the slots are [${slots}]`],
          [['--overlay-slot', 'strip,'], '--overlay-slot "strip,": an empty pattern'],
          [['--overlay-slot', 'strip', '--compare', cut1.outDir], `the --compare build: --overlay-slot "strip" matches no slot; the slots are [${slotsOf(cut1.outDir).join(', ')}]`],
        ];
        for (const [i, [args, want]] of refusals.entries()) {
          const out = outPng(`sf-refused-${i}`);
          const run = runCli(['inspect', '--candidate', patched.outDir, ...boxFlag, '--show', 'mesh', ...args, '--out', out]);
          if (run.status !== 2 || !run.stderr.includes(want)) probes.push(`${args.join(' ')}: exit ${String(run.status)}, wanted "${want}" in: ${run.stderr.trim().split('\n')[0]}`);
          if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
        }
      }
      say(
        'IN38_A_SLOT_PATTERN_THAT_MATCHES_NOTHING_IS_REFUSED_NAMING_THE_SLOTS',
        held(probes),
        probeDetail(held(probes), probes, '--overlay-slot zz*, --hide-overlay-slot strip,neck (the one pattern of two that misses), an empty pattern, and a pattern the --compare build lacks: each exit 2, the miss named with the slots there are (the second build\'s under "the --compare build:"), nothing written'),
        'issue #1363: a slot pattern that matches nothing is a typo; refused with the roster, rather than a picture with nothing drawn on it that reads as "this part has no mesh"',
      );
    }
    {
      // ⚠️ What this holds: with no slot flag the views are what a filter keeping every slot draws, and the legend
      // gains no field. The picture cut 2 wrote BEFORE this change is not in this tree to compare against; that half
      // was measured by hand at the landing (the PR carries it), and IN27 holds the no-flag run to itself across processes.
      const probes = [...prereq];
      const args = ['--compare', moved.outDir, ...boxFlag, '--show', 'art,weights:b,mesh,hull,slots,bones,names', '--animation', 'swap', '--at', '0,0.5'];
      if (probes.length === 0) {
        const plain = runCli(['inspect', '--candidate', patched.outDir, ...args, '--out', outPng('sf-plain')]);
        const every = runCli(['inspect', '--candidate', patched.outDir, ...args, '--overlay-slot', '*', '--out', outPng('sf-every')]);
        for (const r of [plain, every]) if (r.status !== 0) probes.push(`inspect exited ${String(r.status)}: ${r.stderr.trim().slice(0, 300)}`);
        if (probes.length === 0) {
          if (!readFileSync(outPng('sf-plain')).equals(readFileSync(outPng('sf-every')))) probes.push("--overlay-slot '*' wrote a different PNG from no slot flag");
          const a = legendOf(outPng('sf-plain'));
          const b = legendOf(outPng('sf-every'));
          if ('slotFilter' in a) probes.push('the legend with no slot flag states a slotFilter');
          if (JSON.stringify(b.slotFilter) !== JSON.stringify({ include: ['*'], exclude: null })) probes.push(`--overlay-slot '*': slotFilter ${JSON.stringify(b.slotFilter)}`);
          delete b.slotFilter;
          if (legendText(a) !== legendText(b)) probes.push("--overlay-slot '*' wrote a legend that differs from no slot flag's beyond slotFilter");
        }
      }
      say(
        'IN39_NO_SLOT_FLAG_DRAWS_WHAT_A_FILTER_KEEPING_EVERY_SLOT_DRAWS',
        held(probes),
        probeDetail(held(probes), probes, "a compare of every per-slot view at two times over the patch probe, with no slot flag and with --overlay-slot '*': one PNG byte for byte, one legend once slotFilter is set aside, and no slotFilter field without the flag"),
        'issue #1363: the filter is opt-in — a run that names none draws what a filter keeping everything draws, and states no filter',
      );
    }
    if (prereq.length === 0) {
      const box = { kind: 'viewport' as const, x: INSPECT_PROBE.box.x, y: INSPECT_PROBE.box.y, width: INSPECT_PROBE.box.width, height: INSPECT_PROBE.box.height };
      const request = inspectProbeRequest({ frame: box, show: ['mesh'], slotFilter: { include: ['strip'] } });
      const alone = inspectView2(probe.outDir, inspectProbeRequest({ frame: box, show: ['mesh'] }));
      const unplanted = inspectView2(patched.outDir, request);
      const clean = inspectSlotFilterFaults(unplanted.plate, unplanted.legend, alone);
      const plantedView = inspectView2(patched.outDir, request, { ignoreSlotFilter: true });
      const planted = inspectSlotFilterFaults(plantedView.plate, plantedView.legend, alone);
      say(
        'IN40_A_SLOT_FILTER_IGNORED_IS_RED',
        clean.length === 0 && planted.length > 0,
        clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? '{"ignoreSlotFilter":true} planted and IN36\'s reading found nothing' : `{"ignoreSlotFilter":true} planted: IN36's reading names it — ${planted[0]}; the same request unplanted reads clean`,
        'issue #1363: a control nobody has seen fail is not a control — a filter that checks its patterns and then draws every slot anyway is planted and caught by name',
      );
    } else {
      say('IN40_A_SLOT_FILTER_IGNORED_IS_RED', false, `a probe did not build, so the mutant did not run: ${prereq.join('; ')}`, '');
    }
    // IN41–IN48 — density (issue #1371): a measurement read against probes whose ratio is known by construction.
    {
      const dense = writeInspectDensityProbe();
      const flat = writeInspectDensityProbe(true);
      const densePre = [...dense.built];
      const viewD = (dir: string, pre: string[], name: string, args: string[]): { plate: Plate; legend: InspectLegend; stdout: string } | string => {
        if (pre.length > 0) return pre.join('; ');
        const run = runCli(['inspect', '--candidate', dir, ...boxFlag, ...args, '--out', outPng(name)]);
        if (run.status !== 0) return `inspect ${args.join(' ')} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`;
        return { plate: readPlate(outPng(name)), legend: legendOf(outPng(name)), stdout: run.stdout };
      };
      const want = densityProbeExpected();
      {
        const got = viewD(dense.outDir, densePre, 'dn-probe', ['--show', 'density']);
        const probes = typeof got === 'string' ? [got] : inspectDensityFaults(got.plate, got.legend);
        say(
          'IN41_A_PARTS_DENSITY_IS_ITS_TRIANGLES_OVER_ITS_POSED_AREA_AGAINST_THE_FIGURES',
          held(probes),
          probeDetail(held(probes), probes, `--show density over two meshes of chosen geometry: the figure 9 triangles over ${want.p + want.q} world units²; p, 8 triangles over ${want.p}, reads ${want.ratioP} and q, 1 over ${want.q} (its box ${2 * want.q}), reads ${want.ratioQ} — each the probe's numbers within its float noise; p weighted to [p, q], q unweighted to its slot's [q]; each part painted the stops' log2 colour at its ratio, p's on every one of the pixel centres its square holds and nowhere else`),
          'issue #1371: whether the triangles are where the motion is cannot be read off a count — a part\'s density against the figure\'s is the relative number an author asks for',
        );
      }
      {
        const probes: string[] = [];
        const got = viewOf('dn-region', ['--show', 'density']);
        if (typeof got === 'string') probes.push(got);
        else {
          const marker = readPlate(join(probe.work, 'marker.png'));
          const { strip } = INSPECT_MESH_PROBE;
          const stripArea = (Math.max(...strip.map((v) => v[0])) - Math.min(...strip.map((v) => v[0]))) * (Math.max(...strip.map((v) => v[1])) - Math.min(...strip.map((v) => v[1])));
          const tagArea = marker.width * marker.height;
          const d = got.legend.tiles[0]?.density;
          const tag = d?.slots.find((r) => r.slot === 'tag');
          const st = d?.slots.find((r) => r.slot === 'strip');
          const figure = (4 + 2) / (stripArea + tagArea);
          if (d === undefined || tag === undefined || st === undefined) probes.push('legend: no density row for the strip or the tag');
          else {
            if (tag.kind !== 'region' || tag.vertices !== 4 || tag.triangles !== 2 || tag.hull !== null) probes.push(`legend: the tag is ${tag.kind} ${tag.vertices}v ${tag.triangles}t hull ${String(tag.hull)}, required region 4v 2t hull null`);
            if (offBy(tag.area, tagArea)) probes.push(`legend: the tag's area ${tag.area}, its quad is ${marker.width} x ${marker.height} = ${tagArea}`);
            if (tag.boneNames.join() !== 'b') probes.push(`legend: the tag is weighted to [${tag.boneNames.join(', ')}], a region moves whole with its slot's [b]`);
            if (offBy(st.area, stripArea) || st.boneNames.join() !== 'a,b') probes.push(`legend: the strip's area ${st.area} on [${st.boneNames.join(', ')}], required ${stripArea} on [a, b]`);
            if (d.figure.triangles !== 6 || offBy(d.figure.area, stripArea + tagArea)) probes.push(`legend: figure ${d.figure.triangles} over ${d.figure.area}, required 6 over ${stripArea + tagArea}`);
            if (offBy(tag.ratio, 2 / tagArea / figure)) probes.push(`legend: the tag's ratio ${String(tag.ratio)}, required ${2 / tagArea / figure}`);
            if (offBy(st.ratio, 4 / stripArea / figure)) probes.push(`legend: the strip's ratio ${String(st.ratio)}, required ${4 / stripArea / figure}`);
          }
        }
        say(
          'IN42_A_REGION_IS_TWO_TRIANGLES_OVER_ITS_QUAD',
          held(probes),
          probeDetail(held(probes), probes, "--show density over the mesh probe: the tag region reads 4 vertices, 2 triangles, no hull, an area of its image's width x height and its slot's one bone; the strip its 40 x 10; the figure 6 triangles over their sum, each ratio from those numbers"),
          'issue #1371: a region draws two triangles like any mesh, so it is in the figure as two triangles over its quad — leaving it out would make every mesh look sparser than the art it sits among',
        );
      }
      {
        const probes: string[] = [];
        const all = viewP('dn-all', ['--show', 'density']);
        const kept = viewP('dn-keep', ['--show', 'density', '--overlay-slot', 'strip']);
        for (const v of [all, kept]) if (typeof v === 'string') probes.push(v);
        if (typeof all !== 'string' && typeof kept !== 'string') probes.push(...inspectDensityFilterFaults(kept, all));
        say(
          'IN43_THE_SLOT_FILTER_PICKS_THE_ROWS_AND_NEVER_THE_FIGURE',
          held(probes),
          probeDetail(held(probes), probes, '--show density --overlay-slot strip over the patch probe: the figure is the unfiltered one over all 3 slots, byte for byte, the rows are [strip] with the unfiltered strip row, and the tag the unfiltered run paints is left unpainted'),
          'issue #1371: the ratio is against the figure — a filter that shrank the figure to what it draws would make a part read as 1x of itself',
        );
      }
      {
        const probes: string[] = [];
        const views = 'art,mesh,hull,slots,bones,names';
        const plain = viewOf('dn-plain', ['--show', views]);
        const withD = viewOf('dn-with', ['--show', `art,density,${views.slice('art,'.length)}`]);
        for (const v of [plain, withD]) if (typeof v === 'string') probes.push(v);
        let changed = 0;
        if (typeof plain !== 'string' && typeof withD !== 'string') {
          if ('density' in plain.legend || (plain.legend.tiles[0] !== undefined && 'density' in plain.legend.tiles[0])) probes.push('the legend with no density word states a density');
          if (plain.stdout.includes('density')) probes.push('the run with no density word prints a density line');
          const a = JSON.parse(legendText(plain.legend)) as InspectLegend;
          const b = JSON.parse(legendText(withD.legend)) as InspectLegend;
          delete b.density;
          for (const t of b.tiles) delete t.density;
          b.show = b.show.filter((w) => w !== 'density');
          if (legendText(a) !== legendText(b)) probes.push('the legend with density differs from the one without beyond show and density');
          const painted = new Set((withD.legend.tiles[0]?.density?.slots ?? []).map((r) => (r.rgba ?? []).join()));
          for (let y = 0; y < plain.plate.height; y++) {
            for (let x = 0; x < plain.plate.width; x++) {
              if (plain.plate.get(x, y).join() === withD.plate.get(x, y).join()) continue;
              changed++;
              if (!painted.has(withD.plate.get(x, y).join()) && probes.length < 8) probes.push(`picture: (${x}, ${y}) differs and holds ${withD.plate.get(x, y).join(',')}, no part's density colour`);
            }
          }
          if (changed === 0) probes.push('density changed no pixel, so nothing here shows it leaves the rest alone');
        }
        say(
          'IN44_DENSITY_ADDS_ITS_FILL_AND_ITS_ROWS_AND_MOVES_NOTHING_ELSE',
          held(probes),
          probeDetail(held(probes), probes, `every existing per-slot and bone view over the mesh probe, with and without density: no density field or line without the word; the legends equal once show and density are set aside; the ${changed} pixels that differ each hold a part's density colour`),
          'issue #1371: the view is opt-in — a picture that does not ask for it is the picture it was (the bytes before this change were measured by hand at the landing; the tree does not hold them)',
        );
      }
      {
        const probes: string[] = [];
        const got = viewD(flat.outDir, flat.built, 'dn-flat', ['--show', 'density']);
        if (typeof got === 'string') probes.push(got);
        else {
          const d = got.legend.tiles[0]?.density;
          const row = d?.slots.find((r) => r.slot === 'flat');
          if (d === undefined || row === undefined) probes.push('legend: no row for the flat slot');
          else {
            if (row.area !== 0 || row.trianglesPerArea !== null || row.ratio !== null || row.rgba !== null || row.why === null) probes.push(`legend: the flat row ${JSON.stringify({ area: row.area, trianglesPerArea: row.trianglesPerArea, ratio: row.ratio, rgba: row.rgba, why: row.why })}, required area 0, nulls and a why`);
            if (d.figure.triangles !== 11 || offBy(d.figure.area, want.p + want.q)) probes.push(`legend: figure ${d.figure.triangles} over ${d.figure.area}, required 11 (the flat region's 2 counted) over ${want.p + want.q}`);
            if (!got.stdout.includes('density: no ratio for "flat"')) probes.push('the run does not say the flat slot has no ratio');
          }
        }
        say(
          'IN45_A_PART_WITH_NO_AREA_HAS_NO_RATIO_AND_SAYS_WHY',
          held(probes),
          probeDetail(held(probes), probes, 'a region on a bone scaled to 0 on x: area 0, triangles per area and ratio null with why, unpainted, said on a line of its own; its 2 triangles still in the figure, which covers no more area'),
          'issue #1371: a density over no area is not a number, and the compiler never invents one — the slot says why rather than reading as infinitely dense or as 0',
        );
      }
      // IN46–IN49 — the mutants, each red by name under the reading that exists to see it.
      if (densePre.length === 0 && prereq.length === 0) {
        const box = { kind: 'viewport' as const, x: INSPECT_PROBE.box.x, y: INSPECT_PROBE.box.y, width: INSPECT_PROBE.box.width, height: INSPECT_PROBE.box.height };
        const req = (over: Partial<InspectRequest>): InspectRequest => inspectProbeRequest({ frame: box, show: ['density'], ...over });
        const allView = inspectView2(patched.outDir, req({}));
        const mutants: Array<[string, InspectPlant, (plant: InspectPlant) => string[], string]> = [
          ['IN46_AREA_TAKEN_AS_THE_BOX_IS_RED', { densityAreaOfBox: true }, (pl) => { const r = inspectView2(dense.outDir, req({}), pl); return inspectDensityFaults(r.plate, r.legend); }, "IN41's reading"],
          ['IN47_A_RATIO_UPSIDE_DOWN_IS_RED', { densityRatioInverted: true }, (pl) => { const r = inspectView2(dense.outDir, req({}), pl); return inspectDensityFaults(r.plate, r.legend); }, "IN41's reading"],
          ['IN48_A_LINEAR_RAMP_WHERE_LOG_IS_STATED_IS_RED', { densityLinearRamp: true }, (pl) => { const r = inspectView2(dense.outDir, req({}), pl); return inspectDensityFaults(r.plate, r.legend); }, "IN41's reading"],
          ['IN49_TOTALS_OVER_THE_FILTERED_SLOTS_ONLY_ARE_RED', { densityTotalsFiltered: true }, (pl) => inspectDensityFilterFaults(inspectView2(patched.outDir, req({ slotFilter: { include: ['strip'] } }), pl), allView), "IN43's reading"],
        ];
        for (const [name, plant, read, by] of mutants) {
          const clean = read({});
          const planted = read(plant);
          say(
            name,
            clean.length === 0 && planted.length > 0,
            clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${by} found nothing` : `${JSON.stringify(plant)} planted: ${by} names it — ${planted[0]}; the same request unplanted reads clean`,
            'issue #1371: a control nobody has seen fail is not a control — each way the density can be wrong is planted and caught by name',
          );
        }
      } else {
        say('IN46_MUTANTS', false, `a probe did not build, so no mutant ran: ${[...densePre, ...prereq].join('; ')}`, '');
      }
      rmSync(dense.work, { recursive: true, force: true });
      rmSync(flat.work, { recursive: true, force: true });
    }
    rmSync(patched.work, { recursive: true, force: true });
  }
  rmSync(probe.work, { recursive: true, force: true });
  rmSync(moved.work, { recursive: true, force: true });
  return bad;
}

export { runInspectSuite, inspectBuildView };
