import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PASS_PLATE, passThroughFixture } from '../../fixtures/public.ts';
import { corePoser } from '../../src/render_core.ts';
import { FORGED_SPINE_SHA256 } from '../support/model-document-forgery.ts';
import { indexRuns } from '../../src/folds.ts';
import {
  FRAMES_SIDECAR,
  type FramesSidecar,
  PROTOCOL_FPS,
  posableFromText,
  sampleAnimation,
  spinePoser,
  viewportFor,
} from '../../src/render.ts';
import { type OutsidePlant, type OutsideReading, SIDES, type Side, outsideViewport } from '../../src/viewportpin.ts';
import { contactSheet, type Frame, type Mesh, prerollTimes, renderFrame, viewportOfSize } from '../../src/render_shared.ts';
import { Plate } from '../../tools/plate.ts';
import { PASS_PROBE_DURATIONS, PASS_PROBE_SETS } from '../support/pass-probe-poses.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { checkSpineRenderInput } from './render-viewport/spine-input.ts';

// ---------------------------------------------------------------------------
// render-viewport — a box given rather than fitted (issue #1414)
// ---------------------------------------------------------------------------


/**
 * The box the outside controls pin the pass-through probe to — chosen, world
 * units, y up, `x,y` its bottom-left corner. It holds both legs and the skirt at
 * rest and squashed, and the skirt's swing carries its right and top corners past
 * it on some frames and not others. Every frame and every overhang the controls
 * expect is derived from `PASS_PLATE` and this box; nothing is read off a run.
 */
const VIEWPORT_PIN = { x: -40, y: 70, width: 90, height: 140 } as const;
/** The renders' long side: small, because no pixel here is looked at, only compared. */
const VIEWPORT_MAX = 64;
/** How near an edge a derived corner may sit before the expectation would be a rounding's — the design check's margin. */
const VIEWPORT_EPSILON = 1e-6;
/** The far slot candidate B adds to the probe: a bone the probe does not have, holding the leg plate, so its fitted box is not A's. */
const VIEWPORT_FAR = { x: 150, y: 100 } as const;

/** Each drawn region's four world corners at time `t` of `set` — the probe's numbers turned by the hip's pose. */
function viewportProbeCorners(set: keyof typeof PASS_PROBE_SETS, t: number): Map<string, Array<[number, number]>> {
  const { skirt, leg, hipY, thighX } = PASS_PLATE;
  const pose = PASS_PROBE_SETS[set](t);
  const c = Math.cos((pose.theta * Math.PI) / 180);
  const s = Math.sin((pose.theta * Math.PI) / 180);
  // The skirt hangs from the hip, its top edge on the bone: x ±width/2, y from −height to 0, scaled in x, turned, shifted.
  const local: Array<[number, number]> = [[-skirt.width / 2, -skirt.height], [skirt.width / 2, -skirt.height], [skirt.width / 2, 0], [-skirt.width / 2, 0]];
  const skirtCorners = local.map(([x, y]): [number, number] => [pose.tx + c * pose.sx * x - s * y, hipY + s * pose.sx * x + c * y]);
  // Both legs hang from the thigh, which the hip does not move.
  const legCorners: Array<[number, number]> = [[thighX - leg.width / 2, hipY - leg.height], [thighX + leg.width / 2, hipY - leg.height], [thighX + leg.width / 2, hipY], [thighX - leg.width / 2, hipY]];
  return new Map([['leg', legCorners], ['skirt', skirtCorners], ['leg_front', legCorners]]);
}

/** How far a point lies past each side of a box, world units — positive past it. */
function pastSides(box: { minX: number; minY: number; maxX: number; maxY: number }, [x, y]: [number, number]): Array<[Side, number]> {
  return [['left', box.minX - x], ['right', x - box.maxX], ['bottom', box.minY - y], ['top', y - box.maxY]];
}

interface DerivedOutside {
  /** `set \0 slot` → the frames past the box, the farthest overhang and the sides. */
  past: Map<string, { frames: number[]; most: number; sides: Side[] }>;
  /** Corners within `VIEWPORT_EPSILON` of an edge — where the expectation would be a rounding's. */
  fragile: string[];
  /** Frames of the probe read, all sets. */
  frames: number;
}

/** The slots past `VIEWPORT_PIN` on every frame of every set at `fps`, from the probe's numbers alone. */
function viewportProbeOutside(fps: number): DerivedOutside {
  const box = { minX: VIEWPORT_PIN.x, minY: VIEWPORT_PIN.y, maxX: VIEWPORT_PIN.x + VIEWPORT_PIN.width, maxY: VIEWPORT_PIN.y + VIEWPORT_PIN.height };
  const past = new Map<string, { frames: number[]; most: number; sides: Side[] }>();
  const fragile: string[] = [];
  let frames = 0;
  for (const set of Object.keys(PASS_PROBE_SETS) as Array<keyof typeof PASS_PROBE_SETS>) {
    for (let i = 0; i <= Math.round(PASS_PROBE_DURATIONS[set] * fps); i++) {
      frames++;
      for (const [slot, corners] of viewportProbeCorners(set, i / fps)) {
        for (const corner of corners) {
          for (const [side, by] of pastSides(box, corner)) {
            if (Math.abs(by) < VIEWPORT_EPSILON) fragile.push(`"${set}" frame ${i} slot "${slot}" ${side}`);
            if (!(by > 0)) continue;
            const key = `${set}\u0000${slot}`;
            const entry = past.get(key) ?? { frames: [], most: 0, sides: [] };
            if (!entry.frames.includes(i)) entry.frames.push(i);
            entry.most = Math.max(entry.most, by);
            if (!entry.sides.includes(side)) entry.sides.push(side);
            past.set(key, entry);
          }
        }
      }
    }
  }
  for (const entry of past.values()) entry.sides = SIDES.filter((side) => entry.sides.includes(side));
  return { past, fragile, frames };
}

/**
 * How far a reading over spine-core's poses may sit from the probe's numbers.
 * spine-core turns degrees with its own π, `MathUtils.PI = 3.1415927`
 * (`spine-core/dist/Utils.js`), a relative error of 2.8e-8 against `Math.PI`:
 * measured here, 6.3e-7 world units on the skirt's overhang and 1.1e-6° on a
 * 35° key. The bounds sit above those and far below anything printed — the
 * lines print hundredths of a unit and ten-thousandths of a degree, and those
 * are compared exactly.
 */
const SPINE_PI_UNITS = 1e-5;

/** A reading of what reaches past the pin against the derived one — frames always; the overhang and sides where the reading carries them. */
function viewportOutsideFaults(read: ReadonlyArray<{ set: string; slot: string; frames: number[]; most?: number; sides?: readonly Side[] }>, fps: number): string[] {
  const want = viewportProbeOutside(fps).past;
  const faults: string[] = [];
  const got = new Map(read.map((r) => [`${r.set}\u0000${r.slot}`, r]));
  for (const [key, w] of want) {
    const [set, slot] = key.split('\u0000');
    const r = got.get(key);
    if (r === undefined) {
      faults.push(`"${set}" slot "${slot}" reaches past the box on frames [${indexRuns(w.frames)}] by the probe's numbers, and the reading names nothing`);
      continue;
    }
    if (JSON.stringify(r.frames) !== JSON.stringify(w.frames)) faults.push(`"${set}" slot "${slot}" is read past the box on [${indexRuns(r.frames)}], the probe's numbers give [${indexRuns(w.frames)}]`);
    if (r.most !== undefined && Math.abs(r.most - w.most) > SPINE_PI_UNITS) faults.push(`"${set}" slot "${slot}" reaches ${r.most} past the box, the probe's numbers give ${w.most}`);
    if (r.sides !== undefined && JSON.stringify(r.sides) !== JSON.stringify(w.sides)) faults.push(`"${set}" slot "${slot}" is past the [${r.sides.join(', ')}] side(s), the probe's numbers give [${w.sides.join(', ')}]`);
  }
  for (const [key, r] of got) if (!want.has(key)) faults.push(`"${r.set}" slot "${r.slot}" is read past the box on [${indexRuns(r.frames)}], and by the probe's numbers it is inside on every frame`);
  return faults;
}

/** Two frame sets on one grid: the same `viewport` in `frames.json`, the same set directories, and every file under them the same bytes. */
function sameGridFaults(aRoot: string, bRoot: string, label: string): string[] {
  const faults: string[] = [];
  const read = (root: string): FramesSidecar => JSON.parse(readFileSync(join(root, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
  const a = read(aRoot);
  const b = read(bRoot);
  if (JSON.stringify(a.viewport) !== JSON.stringify(b.viewport)) faults.push(`${label}: frames.json records viewport ${JSON.stringify(b.viewport)} against A's ${JSON.stringify(a.viewport)}`);
  // A world point through each file's own stated transform — px = (x − vx)·scale, py = (vy + vh − y)·scale — on the leg's
  // corners, which neither candidate moves: the same pixel in both, or the grids are two.
  for (const [x, y] of viewportProbeCorners('rest', 0).get('leg') ?? []) {
    const at = (v: FramesSidecar['viewport']): string => `${(x - v.x) * v.scale},${(v.y + v.height - y) * v.scale}`;
    if (at(a.viewport) !== at(b.viewport)) faults.push(`${label}: world point (${x}, ${y}) lands on pixel (${at(b.viewport)}), on A's (${at(a.viewport)})`);
  }
  const dirs = (s: FramesSidecar): string => s.sets.map((set) => set.dir).join(',');
  if (dirs(a) !== dirs(b)) faults.push(`${label}: sets [${dirs(b)}] against A's [${dirs(a)}]`);
  for (const set of a.sets) {
    const aDir = join(aRoot, set.dir);
    const bDir = join(bRoot, set.dir);
    if (!existsSync(bDir)) continue;
    const pngs = readdirSync(aDir).filter((f) => f.endsWith('.png')).sort();
    const differ = pngs.filter((f) => !existsSync(join(bDir, f)) || !readFileSync(join(aDir, f)).equals(readFileSync(join(bDir, f))));
    if (differ.length > 0) faults.push(`${label}: "${set.dir}" ${differ.length} of ${pngs.length} PNG(s) differ from A's (${differ.slice(0, 3).join(', ')}${differ.length > 3 ? ', …' : ''})`);
  }
  return faults;
}

function runRenderViewportSuite(): number {
  console.log('\n── render-viewport: a box given rather than fitted, and what it leaves out (issue #1414) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  // Exercise the library directly. CLI flag validation cannot protect these calls.
  const refusal = (name: string, run: () => unknown, expected: string, issue = 1922): void => {
    let found = 'accepted';
    try { run(); } catch (err) { found = err instanceof Error ? err.message : String(err); }
    say(name, found === expected, found, `issue #${issue}: expected ${expected}`);
  };
  const view = viewportFor(0, 0, 1, 1, 2);
  const frame: Frame = { index: 0, time: 0, pieces: [] };
  const pages = new Map([['page', new Plate(1, 1)]]);
  const mesh: Mesh = { kind: 'mesh', slot: 'ink', page: 'page', tint: [1, 1, 1, 1], world: [], uvs: [], triangles: [] };
  const draw = (piece: Mesh): Plate => renderFrame({ ...frame, pieces: [piece] }, pages, view, [1, 2, 3, 255]);
  refusal('VP07_POINT_HAS_NO_SCALE', () => viewportFor(2, 3, 2, 3, 8),
    'viewport world extent is 0 by 0, expected finite non-negative spans with a positive long side');
  refusal('VP08_INFINITE_SCALE', () => renderFrame(frame, pages, { ...view, scale: Infinity }, [0, 0, 0, 0]),
    'viewport scale is Infinity, expected a finite positive number');
  refusal('VP09_NAN_WIDTH', () => renderFrame(frame, pages, { ...view, width: NaN }, [0, 0, 0, 0]),
    'viewport pixel width is NaN, expected a positive safe integer');
  refusal('VP10_FRACTIONAL_PIXELS', () => viewportOfSize(0, 0, 1, 1, 2, 2, 1.5),
    'viewport pixel height is 1.5, expected a positive safe integer');
  refusal('VP11_EMPTY_SHEET', () => contactSheet([], pages, view, 2),
    'contact sheet has 0 frames, expected at least one');
  refusal('VP12_BACKGROUND_CHANNEL', () => renderFrame(frame, pages, view, [256, 2, 3, 255]),
    'fill RGBA[0] is 256, expected a finite channel in 0..255');
  refusal('VP13_ALPHA', () => draw({ ...mesh, tint: [1, 1, 1, NaN] }),
    'slot "ink" tint[3] is NaN, expected a finite channel in 0..1');
  refusal('VP14_WORLD', () => draw({ ...mesh, world: [0, -Infinity] }),
    'slot "ink" world[1] is -Infinity, expected a finite coordinate');
  refusal('VP15_PREROLL_RATE', () => prerollTimes(1, NaN, 1),
    'preroll fps is NaN, expected a finite positive rate');
  refusal('VP16_PREROLL_DURATION', () => prerollTimes(Infinity, 12, 1),
    'preroll duration is Infinity, expected a finite non-negative number');
  refusal('VP17_PREROLL_LENGTH', () => prerollTimes(2 ** 32, 1, 0),
    'preroll walk length is 4294967297, expected at most 4294967295 points');
  const line = viewportFor(0, 0, 0, 2, 3.5);
  const pixel = draw(mesh).get(0, 0);
  say('VP18_LINE_AND_EMPTY_MESH', line.width === 1 && line.height === 4 && pixel.join() === '1,2,3,255',
    `${line.width}x${line.height}, RGBA ${pixel.join()}`, 'a line has extent and an empty mesh leaves the background untouched');
  // Finite input fields alone cannot guarantee finite snapshots or UVs (#1962).
  // Keep the bone probes independent of the raw walk's drawn-vertex refusal.
  {
    const base = {
      spec: 'rigc-compiled/2', referenceScale: 100, bones: [{ name: 'root' }], slots: [], skins: [], pages: [],
      constraints: [], animations: [], events: [], images: [], pageGrids: [], droppedStates: [], absentParts: [],
      meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    };
    const bare = (fields: object) => corePoser(JSON.stringify({ ...base, bones: [{ name: 'root', ...fields }] }), '').setup(undefined);
    refusal('VP19_NAN_WORLD_MATRIX', () => bare({ rotation: 1e308, shearX: 1e308 }).bones(),
      'bone "root" snapshot a is NaN, expected a finite number', 1962);
    refusal('VP20_INFINITE_DERIVED_SCALE', () => bare({ scaleX: 1e200 }).bones(),
      'bone "root" snapshot scaleX is Infinity, expected a finite number', 1962);

    const atlas = { width: 2, height: 2, offsetX: 0, offsetY: 0, originalWidth: 2, originalHeight: 2 };
    const tile = { kind: 'region', width: 2, height: 2, atlas };
    const drawOptions = { subset: undefined, unclipped: false, texture: true };
    const region = (width: number, originalWidth: number) => corePoser(JSON.stringify({
      ...base,
      slots: [{ name: 'ink', bone: 'root', setup: 'tile' }],
      skins: [{ name: 'default', bones: [], constraints: {}, attachments: { ink: { tile } } }],
      pages: [{ name: 'sheet', width, height: 2, regions: [{ name: 'tile', x: 0, y: 0, ...atlas, originalWidth, degrees: 0, index: -1 }] }],
    }), '').setup(undefined).pieces(drawOptions)[0];
    refusal('VP21_PAGE_UV_OVERFLOWS_FLOAT32', () => region(1e-40, 2),
      'slot "ink" region "tile" page UV[4] is Infinity, expected a finite coordinate', 1962);
    refusal('VP22_ART_UV_OVERFLOWS_DOUBLE', () => region(2, Number.MIN_VALUE),
      'slot "ink" region "tile" art UV[4] is Infinity, expected a finite coordinate', 1962);
    const mirrored = bare({ scaleX: -2 });
    const outside = region(1, 1);
    const valid = mirrored.bones()[0].a === -2 && mirrored.pieces(drawOptions).length === 0 &&
      outside.uvs[4] === 2 && outside.texture?.artUvs[4] === 2;
    say('VP23_FINITE_MIRROR_EMPTY_DRAW_AND_OUTSIDE_UVS', valid,
      `matrix a=${mirrored.bones()[0].a}, pieces=${mirrored.pieces(drawOptions).length}, page u=${outside.uvs[4]}, art u=${outside.texture?.artUvs[4]}`,
      'issue #1962: a mirrored transform, an empty draw order and finite coordinates outside the unit square retain their values');
  }
  const fps = PROTOCOL_FPS;
  const probe = passThroughFixture();
  checkSpineRenderInput(join(probe.dir, 'viewport_spine_input'), say);
  const pre: string[] = [];
  const dir = (name: string): string => join(probe.dir, `viewport_${name}`);
  const aBuild = dir('a_build');
  const bBuild = dir('b_build');
  const built = runCli(['build', '--rig', probe.rigPath, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', aBuild]);
  if (built.status !== 0) pre.push(`the probe did not build (exit ${String(built.status)}): ${(built.stdout + built.stderr).trim().slice(-400)}`);
  // Candidate B: the same probe and one more slot far to the right, on a bone of its own — another build, whose fitted box is not A's.
  const rig = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as { bones: unknown[]; slots: unknown[]; skins: { default: Record<string, unknown> } };
  rig.bones.push({ name: 'far', parent: 'root', x: VIEWPORT_FAR.x, y: VIEWPORT_FAR.y });
  rig.slots.push({ name: 'far', bone: 'far', attachment: 'far' });
  rig.skins.default.far = { far: { image: 'leg.png', y: -PASS_PLATE.leg.height / 2 } };
  const bRig = join(probe.dir, 'viewport_b.rig.json');
  writeFileSync(bRig, `${JSON.stringify(rig, null, 2)}\n`);
  if (pre.length === 0) {
    const b = runCli(['build', '--rig', bRig, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', bBuild]);
    if (b.status !== 0) pre.push(`candidate B did not build (exit ${String(b.status)}): ${(b.stdout + b.stderr).trim().slice(-400)}`);
  }
  const render = (candidate: string, name: string, extra: string[], max = true): ReturnType<typeof runCli> | null =>
    pre.length > 0 ? null : runCli(['render', '--candidate', candidate, ...(max ? ['--max', String(VIEWPORT_MAX)] : []), ...extra, '--out', dir(name)]);
  const aFit = render(aBuild, 'a_fit', []);
  const bFit = render(bBuild, 'b_fit', []);
  const bFrom = render(bBuild, 'b_from', ['--viewport-from', dir('a_fit'), '--hide', 'far'], false);
  const aSheet = (): FramesSidecar['viewport'] | null => (existsSync(join(dir('a_fit'), FRAMES_SIDECAR)) ? (JSON.parse(readFileSync(join(dir('a_fit'), FRAMES_SIDECAR), 'utf8')) as FramesSidecar).viewport : null);
  const av = pre.length === 0 ? aSheet() : null;
  const bBox = av === null ? null : render(bBuild, 'b_box', ['--viewport', `${av.x},${av.y},${av.width},${av.height}`, '--hide', 'far']);
  const bWhole = render(bBuild, 'b_whole', ['--viewport-from', join(dir('a_fit'), FRAMES_SIDECAR)], false);
  const aPin = render(aBuild, 'a_pin', ['--viewport', `${VIEWPORT_PIN.x},${VIEWPORT_PIN.y},${VIEWPORT_PIN.width},${VIEWPORT_PIN.height}`]);
  for (const [name, run] of [['A fitted', aFit], ['B fitted', bFit], ['B --viewport-from', bFrom], ['B --viewport', bBox], ['B --viewport-from, far drawn', bWhole], ['A pinned', aPin]] as const) {
    if (pre.length === 0 && (run === null || run.status !== 0)) pre.push(`render ${name} exited ${String(run?.status)}: ${(run?.stderr ?? '').trim().slice(0, 300)}`);
  }
  // The design of the probe, checked before anything is read off it: some frames of the swing reach past the box and some
  // do not, no derived corner sits within ε of an edge, and B's fitted grid is not A's — or the same-grid control proves nothing.
  {
    const derived = viewportProbeOutside(fps);
    const skirt = derived.past.get('swing\u0000skirt');
    const swingFrames = Math.round(PASS_PLATE.duration * fps) + 1;
    if (skirt === undefined || skirt.frames.length === swingFrames) pre.push(`the probe's numbers put the skirt past the box on ${skirt?.frames.length ?? 0} of ${swingFrames} "swing" frame(s) — the control needs some past it and some not`);
    for (const slot of ['leg', 'leg_front']) if ([...derived.past.keys()].some((k) => k.endsWith(`\u0000${slot}`))) pre.push(`the probe's numbers put "${slot}" past the box — the control needs a slot inside it on every frame`);
    if (derived.fragile.length > 0) pre.push(`derived corners within ${VIEWPORT_EPSILON} of the box's edge: ${derived.fragile.slice(0, 3).join('; ')}`);
  }
  const lines = (aPin?.stdout ?? '').split('\n');
  const pinFile = pre.length === 0 && existsSync(join(dir('a_pin'), FRAMES_SIDECAR)) ? (JSON.parse(readFileSync(join(dir('a_pin'), FRAMES_SIDECAR), 'utf8')) as FramesSidecar) : null;

  // The library over spine-core's poses of the same build: the reading recomputed, and the plant planted, off a second poser's frames.
  const library = (plant: OutsidePlant = {}): OutsideReading[] => {
    if (pre.length > 0) return [];
    const posable = posableFromText(readFileSync(join(aBuild, 'skeleton.json'), 'utf8'), readFileSync(join(aBuild, 'skeleton.atlas'), 'utf8'), aBuild);
    const poser = spinePoser(posable.data);
    const sets = new Map(Object.keys(PASS_PROBE_SETS).map((set) => [set, sampleAnimation(poser, set, fps)] as const));
    const { x, y, width, height } = VIEWPORT_PIN;
    return outsideViewport(sets, viewportFor(x, y, x + width, y + height, VIEWPORT_MAX), plant);
  };

  // VP01 — Bar 1a: a second candidate under the first one's box draws on its pixel grid, to the byte.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      probes.push(...sameGridFaults(dir('a_fit'), dir('b_from'), 'B under --viewport-from A, far hidden'));
      probes.push(...sameGridFaults(dir('a_fit'), dir('b_box'), "B under --viewport <A's box> --max 64, far hidden"));
      const said = (bFrom?.stdout ?? '').split('\n').find((l) => l.includes('viewport given by --viewport-from'));
      if (said === undefined || !said.includes('every drawn piece of every frame is inside it')) probes.push(`B under A's box printed ${JSON.stringify(said?.trim())}, required the given box and that nothing drawn reaches past it`);
    }
    const ok = probes.length === 0;
    say(
      'VP01_A_SECOND_CANDIDATE_UNDER_THE_FIRST_ONES_BOX_LANDS_ON_ITS_PIXELS',
      ok,
      probeDetail(ok, probes, "candidate B — the probe plus a slot of its own far to the right — under A's box, read off A's frames.json and stated as --viewport with --max: frames.json's viewport is A's, the leg's world corners land on A's pixels through each file's stated transform, and every PNG of every set is A's bytes with that slot hidden"),
      'issue #1414 Bar 1a: two candidates auto-fit to two grids, and a comparison needed a transform written by hand; one box given is one grid, measured to the byte rather than asserted',
    );
  }

  // VP02 — Bar 1b: every slot past the box is named by set and frame, the line says what happens to it, and frames.json records it.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const derived = viewportProbeOutside(fps).past;
      for (const [key, w] of derived) {
        const [set, slot] = key.split('\u0000');
        const want = `outside  ${JSON.stringify(set)}: slot ${JSON.stringify(slot)} reaches past the box on ${w.frames.length} frame(s) [${indexRuns(w.frames)}] at ${fps} fps`;
        const line = lines.find((l) => l.includes(want));
        if (line === undefined) probes.push(`no line ${JSON.stringify(want)}`);
        else if (!line.includes('what lies past the box is not drawn')) probes.push(`the line for "${set}" "${slot}" does not say what happens to what lies past the box`);
      }
      const outsideLines = lines.filter((l) => /\.\.\s+outside\s/.test(l)).length;
      if (outsideLines !== derived.size) probes.push(`${outsideLines} outside line(s) printed, the probe's numbers give ${derived.size}`);
      if (pinFile?.pinned === undefined) probes.push('frames.json of the pinned render records no `pinned`');
      else {
        if (pinFile.pinned.by !== '--viewport') probes.push(`frames.json records the box given by ${JSON.stringify(pinFile.pinned.by)}, required "--viewport"`);
        probes.push(...viewportOutsideFaults(pinFile.pinned.outside, fps).map((f) => `frames.json: ${f}`));
      }
      // B under A's box with its far slot drawn: the slot no frame of A's box holds is named on every frame of every set.
      const whole = existsSync(join(dir('b_whole'), FRAMES_SIDECAR)) ? (JSON.parse(readFileSync(join(dir('b_whole'), FRAMES_SIDECAR), 'utf8')) as FramesSidecar) : null;
      const aView = aSheet();
      if (whole === null || aView === null) probes.push('B under A\'s box with its far slot drawn wrote no frames.json');
      else {
        const bySet = (a: { set: string }, b: { set: string }): number => (a.set < b.set ? -1 : a.set > b.set ? 1 : 0);
        const want = whole.sets.map((s) => ({ set: s.dir, frames: Array.from({ length: s.sampled }, (_, i) => i) })).sort(bySet);
        const far = (whole.pinned?.outside ?? []).filter((o) => o.slot === 'far').map((o) => ({ set: o.set, frames: o.frames })).sort(bySet);
        if (JSON.stringify(far) !== JSON.stringify(want)) probes.push(`B's "far" is recorded past A's box on ${JSON.stringify(far)}, required every frame of every set`);
        const { leg } = PASS_PLATE;
        const farMost = Math.max(VIEWPORT_FAR.x + leg.width / 2 - (aView.x + aView.width), aView.y - (VIEWPORT_FAR.y - leg.height));
        const farLine = (bWhole?.stdout ?? '').split('\n').find((l) => l.includes('slot "far" reaches past the box'));
        if (farLine === undefined || !farLine.includes(`by up to ${farMost.toFixed(2)} units (right, bottom)`)) probes.push(`B's "far" line ${JSON.stringify(farLine?.trim())} does not say ${farMost.toFixed(2)} units past the right and bottom sides`);
        if ((whole.pinned?.outside ?? []).some((o) => o.slot !== 'far')) probes.push('B under A\'s box names a slot other than "far" past it');
      }
    }
    const ok = probes.length === 0;
    say(
      'VP02_EVERY_SLOT_PAST_A_GIVEN_BOX_IS_NAMED_BY_SET_AND_FRAME',
      ok,
      probeDetail(ok, probes, `the probe pinned to x ${VIEWPORT_PIN.x}, y ${VIEWPORT_PIN.y}, ${VIEWPORT_PIN.width} × ${VIEWPORT_PIN.height}: the skirt is named past it on exactly the frames, by the overhang and on the sides the hip's angle derives (frames.json's \`pinned\` the same list), the legs are inside and named nowhere; and B's far slot under A's box is named on every frame of every set, past the right and bottom sides by the distance its numbers give`),
      'issue #1414 Bar 1b: a fitted box is measured over the rig\'s own poses, a given one is not — so what it leaves out is named and recorded rather than cropped in silence',
    );
  }

  // VP03 — the library's reading is the CLI's: spine-core's poses read the same slots past the box.
  {
    const probes = [...pre];
    if (pre.length === 0) probes.push(...viewportOutsideFaults(library(), fps).map((f) => `outsideViewport over spine-core's poses: ${f}`));
    const ok = probes.length === 0;
    say(
      'VP03_THE_READING_IS_THE_PROBES_ON_A_SECOND_POSER',
      ok,
      probeDetail(ok, probes, "outsideViewport over spine-core's poses of the probe reads the derived frames, overhangs and sides — the positive control VP04 plants against"),
      'issue #1414: the reading reads drawn geometry, which both posers pose alike; a plant is only red against a clean reading that is green',
    );
  }

  // VP04 — Bar 1c: a reading that ignores the box, and a render that ignores it, each go red.
  {
    const clean = pre.length > 0 ? pre : viewportOutsideFaults(library(), fps);
    const planted = pre.length > 0 ? [] : viewportOutsideFaults(library({ ownBox: true }), fps);
    const fitted = pre.length > 0 ? [] : sameGridFaults(dir('a_fit'), dir('b_fit'), 'B fitted to its own box');
    const ok = clean.length === 0 && planted.length > 0 && fitted.length > 0;
    say(
      'VP04_A_READING_OR_A_RENDER_THAT_IGNORES_THE_BOX_IS_RED',
      ok,
      clean.length > 0
        ? `the unplanted reading is already red: ${clean[0]}`
        : planted.length === 0
          ? '{"ownBox":true} planted and VP02\'s reading found nothing'
          : fitted.length === 0
            ? 'B rendered with no box given lands on A\'s grid, so VP01 would pass on a render that ignored the box'
            : `{"ownBox":true} planted: VP02's reading names it — ${planted[0]}; and B fitted to its own box is named by VP01's reading — ${fitted[0]}`,
      'issue #1414 Bar 1c: the reading measured against the box its own frames fill finds nothing outside, and a render that ignores the box lands on another grid; both are the plausible wrong answers, and both are caught',
    );
  }

  // VP05 — refused by name, nothing written.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const badSpec = join(probe.dir, 'viewport_bad_spec.json');
      writeFileSync(badSpec, `${JSON.stringify({ spec: 'rigc-frames/0', viewport: {} })}\n`);
      const badPixels = join(probe.dir, 'viewport_bad_pixels.json');
      const sheet = JSON.parse(readFileSync(join(dir('a_fit'), FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
      writeFileSync(badPixels, `${JSON.stringify({ ...sheet, viewport: { ...sheet.viewport, pixelWidth: 51.5 } })}\n`);
      let n = 0;
      for (const [args, said] of [
        [['--viewport', '0,0,10,10', '--viewport-from', dir('a_fit')], '--viewport and --viewport-from both give the box'],
        [['--viewport-from', dir('a_fit'), '--max', '64'], '--viewport-from takes no --max'],
        [['--viewport', '0,0,10'], '--viewport takes four numbers'],
        [['--viewport', '0,0,0,10'], '--viewport width and height must be positive'],
        [['--viewport-from', join(probe.dir, 'nowhere')], `no ${FRAMES_SIDECAR} at`],
        [['--viewport-from', badSpec], 'spec is "rigc-frames/0"'],
        [['--viewport-from', badPixels], 'viewport.pixelWidth is 51.5; it must be a whole number of pixels above 0'],
      ] as const) {
        const out = dir(`refused_${n++}`);
        const run = runCli(['render', '--candidate', aBuild, ...args, '--out', out]);
        if (run.status !== 2 || !run.stderr.includes(said)) probes.push(`${args.join(' ')}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${said}"`);
        if (existsSync(out)) probes.push(`${args.join(' ')} was refused and still wrote ${out}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'VP05_A_BOX_THAT_CANNOT_BE_USED_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, 'the two flags together, --max beside --viewport-from, a box of three numbers, a box of width 0, a path with no frames.json, a file of another spec and a pixel width that is not whole each exit 2 naming what is wrong, and write nothing'),
      'issue #1414: a box that cannot be the grid asked for is refused rather than replaced by one that can — a fitted box drawn in its place would be the silent answer',
    );
  }

  // VP06 — no box given, nothing said and nothing recorded: the fitted render is the bytes it was.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const sheet = JSON.parse(readFileSync(join(dir('a_fit'), FRAMES_SIDECAR), 'utf8')) as Record<string, unknown>;
      if ('pinned' in sheet) probes.push('a render with no box given records `pinned` in frames.json');
      if (/viewport given by|\.\.\s+outside\s/.test(aFit?.stdout ?? '')) probes.push('a render with no box given printed a viewport or outside line');
    }
    const ok = probes.length === 0;
    say(
      'VP06_WITH_NO_BOX_GIVEN_NOTHING_IS_SAID_OR_RECORDED',
      ok,
      probeDetail(ok, probes, 'a fitted render prints no viewport or outside line and its frames.json carries no `pinned` — the render-hashes base, read with `bun tools/render_hashes.ts base --check`, is what holds every fitted frame to its bytes'),
      'issue #1414 Bar 1d: no flag, no moved byte',
    );
  }

  return bad;
}

export { runRenderViewportSuite };
