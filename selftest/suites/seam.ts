import { PASS_PLATE, passThroughFixture } from '../../fixtures/public.ts';
import { seamContactControls } from '../../fixtures/seam_contact_controls.ts';
import { seamContactRenderControls } from '../../fixtures/seam_contact_render.ts';
import { seamCellControls } from '../../fixtures/seam_controls.ts';
import { seamGridControls } from '../../fixtures/seam_grid_controls.ts';
import { seamListControls, seamListFaults } from '../../fixtures/seam_list_controls.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { isRenderRunRecord } from '../../src/cli/run_stamp.ts';
import {
  type Piece,
  type Frame,
  PROTOCOL_FPS,
  type Viewport,
  renderFrame,
  posableFromText,
  spinePoser,
  sampleAnimation,
} from '../../src/render.ts';
import {
  type SeamPair,
  type SeamPairReading,
  type SeamKindReading,
  type SeamPlant,
  seamsOf,
  type SeamFile,
  SEAM_FILE,
  carry,
  readSeamPairs,
  seamGridOf,
  setupCellReader,
  SeamError,
} from '../../src/seam.ts';
import { Plate } from '../../tools/plate.ts';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * How far the seam probe turns the skirt, in degrees: the issue's figure, past
 * the 30° the probe's own `swing` reaches. Chosen, not measured.
 */
const SEAM_TURN = 40;

/** Both skirt interfaces and the two leg copies: the front copy hides the rear ghost and supplies the visible positive control. */
const SEAM_PROBE_PAIRS: readonly SeamPair[] = [
  { a: 'skirt', b: 'leg' },
  { a: 'leg_front', b: 'leg' },
  { a: 'skirt', b: 'leg_front' },
];

/** A world box `[minX, minY, maxX, maxY]`. */
type SeamProbeBox = [number, number, number, number];

/**
 * The probe's drawn rectangles, from `PASS_PLATE` alone: every plate is drawn one
 * texel to a world unit inside its transparent margin, so the cell the reading
 * grids by is one unit and a drawn rectangle is its plate's, inset by the margin.
 * The band is the rectangle both draw at the setup pose.
 */
function seamProbeRects(): { skirt: SeamProbeBox; leg: SeamProbeBox; band: SeamProbeBox } {
  const { skirt, leg, margin, hipY, thighX } = PASS_PLATE;
  const s: SeamProbeBox = [-skirt.width / 2 + margin, hipY - skirt.height + margin, skirt.width / 2 - margin, hipY - margin];
  const l: SeamProbeBox = [thighX - leg.width / 2 + margin, hipY - leg.height + margin, thighX + leg.width / 2 - margin, hipY - margin];
  return { skirt: s, leg: l, band: [Math.max(s[0], l[0]), Math.max(s[1], l[1]), Math.min(s[2], l[2]), Math.min(s[3], l[3])] };
}

/** The leg's shift on `shift`: its own drawn width to the left, which carries its band out past the skirt's side and nowhere else. */
const seamProbeShift = (): number => -(PASS_PLATE.leg.width - 2 * PASS_PLATE.margin);

/**
 * The mutant motion: the probe's own animations, and four more — `turn` holds the
 * hip at `SEAM_TURN`; `apart` holds the leg pulled down by its plate's height,
 * out of the skirt; `shift` holds the leg moved by `seamProbeShift`; `rigid`
 * turns the root, which carries every slot, by `SEAM_TURN` and back over the
 * swing's duration.
 */
function seamProbeMotion(motionText: string): string {
  const motion = JSON.parse(motionText) as { animations: Record<string, unknown> };
  const hold = (bone: string, property: string, v: number[]) => ({ duration: 1, loop: false, tracks: [{ bone, property, keys: [{ t: 0, v }, { t: 1, v }] }] });
  motion.animations.turn = hold('hip', 'rotate', [SEAM_TURN]);
  motion.animations.apart = hold('thigh', 'translate', [0, -PASS_PLATE.leg.height]);
  motion.animations.shift = hold('thigh', 'translate', [seamProbeShift(), 0]);
  const d = PASS_PLATE.duration;
  motion.animations.rigid = { duration: d, loop: false, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: d / 2, v: [SEAM_TURN] }, { t: d, v: [0] }] }] };
  return `${JSON.stringify(motion, null, 2)}\n`;
}

/** The SKIP rig: the probe with its thigh moved right by half the skirt and half the leg, so the two drawings share no cell. */
function seamProbeApartRig(rigText: string): string {
  const rig = JSON.parse(rigText) as { bones: Array<{ name: string; x?: number }> };
  const thigh = rig.bones.find((b) => b.name === 'thigh');
  if (thigh !== undefined) thigh.x = PASS_PLATE.skirt.width / 2 + PASS_PLATE.leg.width / 2;
  return `${JSON.stringify(rig, null, 2)}\n`;
}

/** Each set's frame count at `fps`. */
const seamProbeFrames = (set: string, fps: number): number => Math.round((set === 'rigid' || set === 'swing' || set === 'swing_behind' ? PASS_PLATE.duration : 1) * fps) + 1;

type SeamReadings = ReadonlyMap<string, readonly SeamPairReading[]>;

const seamPairOf = (readings: SeamReadings, set: string, a: string, b: string): SeamPairReading | undefined => readings.get(set)?.find((p) => p.a === a && p.b === b);

/** Whether `inner` lies inside `outer`, up to the rounding of a posed corner. */
const seamBoxInside = (inner: SeamProbeBox, outer: SeamProbeBox): boolean =>
  inner[0] >= outer[0] - 1e-6 && inner[1] >= outer[1] - 1e-6 && inner[2] <= outer[2] + 1e-6 && inner[3] <= outer[3] + 1e-6;

/** SE01's reading: what moves together, and what does not move, stays closed — read on every frame, and on none open. */
function seamClosedFaults(readings: SeamReadings, fps: number): string[] {
  const faults: string[] = [];
  for (const set of ['rest', 'rigid']) {
    const pair = seamPairOf(readings, set, 'skirt', 'leg');
    const n = seamProbeFrames(set, fps);
    if (pair === undefined) faults.push(`no reading of "skirt|leg" on "${set}"`);
    else if (pair.status !== 'read' || pair.banded !== n || pair.opens.length !== 0) faults.push(`"skirt|leg" on "${set}" reads ${JSON.stringify({ status: pair.status, banded: pair.banded, opens: pair.opens })}, required read on all ${n} frame(s) and open on none`);
  }
  for (const [set, list] of readings) {
    const pair = list.find((p) => p.a === 'leg_front' && p.b === 'leg');
    if (pair === undefined || pair.status !== 'read' || pair.opens.length !== 0) faults.push(`"leg_front|leg" on "${set}" reads ${JSON.stringify(pair && { status: pair.status, opens: pair.opens })} — one plate on one bone, which never opens`);
  }
  return faults;
}

/** SE02's reading: the skirt turned past its swing opens a gap on every frame, in the joint — inside the band's hull as both pieces carry it. */
function seamTurnFaults(readings: SeamReadings, fps: number): string[] {
  const pair = seamPairOf(readings, 'turn', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt|leg" on "turn"'];
  const faults: string[] = [];
  const n = seamProbeFrames('turn', fps);
  const got = pair.gap.frames.map((f) => f.index);
  if (got.length !== n) faults.push(`"skirt|leg" on "turn" opens a gap on [${got.join(', ')}], required every frame 0-${n - 1}: the skirt is held ${SEAM_TURN}° off the leg`);
  // The band's cell centres, carried by the leg (which does not move) and by the skirt (turned about the hip), bound the hull.
  const { band } = seamProbeRects();
  const c = Math.cos((SEAM_TURN * Math.PI) / 180);
  const s = Math.sin((SEAM_TURN * Math.PI) / 180);
  const corners = [
    [band[0] + 0.5, band[1] + 0.5],
    [band[2] - 0.5, band[1] + 0.5],
    [band[0] + 0.5, band[3] - 0.5],
    [band[2] - 0.5, band[3] - 0.5],
  ];
  const carried = [...corners, ...corners.map(([x, y]) => [c * x - s * (y - PASS_PLATE.hipY), PASS_PLATE.hipY + s * x + c * (y - PASS_PLATE.hipY)])];
  const hull: SeamProbeBox = [Math.min(...carried.map((p) => p[0])) - 0.5, Math.min(...carried.map((p) => p[1])) - 0.5, Math.max(...carried.map((p) => p[0])) + 0.5, Math.max(...carried.map((p) => p[1])) + 0.5];
  for (const f of pair.gap.frames) {
    // One texel to a unit, up to the rounding of the area ratio the texel is read off.
    if (!(f.px > 0) || Math.abs(f.cell - 1) > 1e-9) faults.push(`"turn" frame ${f.index} gap ${f.px} px at cell ${f.cell}, required some cells of one unit`);
    if (!seamBoxInside(f.box, hull)) faults.push(`"turn" frame ${f.index} gap box ${JSON.stringify(f.box)} reaches outside the band's hull ${JSON.stringify(hull)} — read outside the joint`);
  }
  return faults;
}

/** SE03's reading: the leg pulled out of the skirt opens a gap on every frame, where its top was, below the skirt's hem. */
function seamApartFaults(readings: SeamReadings, fps: number): string[] {
  const pair = seamPairOf(readings, 'apart', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt|leg" on "apart"'];
  const faults: string[] = [];
  const n = seamProbeFrames('apart', fps);
  const got = pair.gap.frames.map((f) => f.index);
  if (got.length !== n) faults.push(`"skirt|leg" on "apart" opens a gap on [${got.join(', ')}], required every frame 0-${n - 1}: the leg is held ${PASS_PLATE.leg.height} units down, out of the skirt`);
  const { skirt, leg } = seamProbeRects();
  const stub: SeamProbeBox = [leg[0], leg[1], leg[2], skirt[1]];
  for (const f of pair.gap.frames) {
    if (!(f.px > 0)) faults.push(`"apart" frame ${f.index} gap of ${f.px} px`);
    if (!seamBoxInside(f.box, stub)) faults.push(`"apart" frame ${f.index} gap box ${JSON.stringify(f.box)} is not inside ${JSON.stringify(stub)}, the leg's drawing below the hem where the skirt's view still finds it`);
  }
  return faults;
}

/** SE04's reading: the leg shifted shows its band past the skirt's side — a ghost of exactly that rectangle on every frame, and no gap. */
function seamShiftFaults(readings: SeamReadings, fps: number): string[] {
  const pair = seamPairOf(readings, 'shift', 'skirt', 'leg_front');
  if (pair === undefined) return ['no reading of "skirt|leg_front" on "shift"'];
  const faults: string[] = [];
  const n = seamProbeFrames('shift', fps);
  const { skirt, band } = seamProbeRects();
  const want: SeamProbeBox = [band[0] + seamProbeShift(), band[1], skirt[0], band[3]];
  const px = (want[2] - want[0]) * (want[3] - want[1]);
  if (pair.gap.frames.length !== 0) faults.push(`"skirt|leg_front" on "shift" opens a gap on [${pair.gap.frames.map((f) => f.index).join(', ')}] — the leg covers everything between the band's two places`);
  if (pair.ghost.frames.length !== n) faults.push(`"skirt|leg_front" on "shift" shows a ghost on [${pair.ghost.frames.map((f) => f.index).join(', ')}], required every frame 0-${n - 1}`);
  for (const f of pair.ghost.frames) {
    if (f.px !== px) faults.push(`"shift" frame ${f.index} ghost ${f.px} px, the probe's numbers give ${px} — the band's part past the skirt's side`);
    if (f.box.some((v, i) => Math.abs(v - want[i]) > 1e-6)) faults.push(`"shift" frame ${f.index} ghost box ${JSON.stringify(f.box)}, the probe's numbers give ${JSON.stringify(want)}`);
  }
  if (pair.maxPx !== (pair.ghost.frames.length === 0 ? 0 : px) || JSON.stringify(pair.opens) !== JSON.stringify(pair.ghost.frames.map((f) => f.index))) faults.push(`"skirt|leg_front" on "shift" carries opens ${JSON.stringify(pair.opens)} and maxPx ${pair.maxPx}, not its ghost frames' and their most`);
  return faults;
}

/** Owner hits partition the union exactly, including its box, and retain the kind's sparse summaries. */
function seamOwnerFaults(readings: SeamReadings): string[] {
  const faults: string[] = [];
  for (const [set, pairs] of readings) for (const p of pairs) {
    const where = `${set} ${p.a}|${p.b}`;
    for (const key of ['ghostA', 'ghostB'] as const) {
      const kind = p[key];
      const spans: SeamKindReading['spans'] = [];
      for (const f of kind.frames) {
        const union = p.ghost.frames.find((u) => u.index === f.index);
        if (union === undefined || f.time !== union.time || f.cell !== union.cell || f.px <= 0 || f.area !== f.px * f.cell * f.cell || !seamBoxInside(f.box, union.box)) faults.push(`${where} ${key} frame ${f.index}: invalid owner hit`);
        if (spans.length > 0 && f.index <= spans[spans.length - 1].frames[1]) faults.push(`${where} ${key}: hits not strictly ordered`);
        const previous = spans[spans.length - 1];
        if (previous !== undefined && previous.frames[1] + 1 === f.index) {
          previous.frames[1] = f.index;
          previous.times[1] = f.time;
          previous.maxPx = Math.max(previous.maxPx, f.px);
        } else spans.push({ frames: [f.index, f.index], times: [f.time, f.time], maxPx: f.px });
      }
      const peak = Math.max(0, ...kind.frames.map((f) => f.px));
      const firstPeak = kind.frames.find((f) => f.px === peak) ?? null;
      if (JSON.stringify(kind.spans) !== JSON.stringify(spans) || JSON.stringify(kind.worst) !== JSON.stringify(firstPeak)) faults.push(`${where} ${key}: spans or earliest worst differs from hits`);
    }
    for (const union of p.ghost.frames) {
      const owners = [p.ghostA, p.ghostB].flatMap((kind) => kind.frames.filter((f) => f.index === union.index));
      if (owners.reduce((n, f) => n + f.px, 0) !== union.px) faults.push(`${where} frame ${union.index}: owner counts do not sum to ghost`);
      if (owners.length > 0) {
        const box = [Math.min(...owners.map((f) => f.box[0])), Math.min(...owners.map((f) => f.box[1])), Math.max(...owners.map((f) => f.box[2])), Math.max(...owners.map((f) => f.box[3]))];
        if (JSON.stringify(box) !== JSON.stringify(union.box)) faults.push(`${where} frame ${union.index}: owner boxes do not bound ghost exactly`);
      }
    }
  }
  return faults;
}

/** Reversing the actual input pair must exchange complete owner readings; the derived strip anchors their names. */
function seamOwnerSwapFaults(forward: SeamReadings, reverse: SeamReadings, fps: number): string[] {
  const faults = [...seamOwnerFaults(forward), ...seamOwnerFaults(reverse), ...seamShiftFaults(forward, fps)];
  const empty: SeamKindReading = { frames: [], spans: [], worst: null };
  for (const [set, pairs] of forward) for (const p of pairs) {
    const q = seamPairOf(reverse, set, p.b, p.a);
    if (q === undefined) { faults.push(`${set}: no reversed ${p.b}|${p.a}`); continue; }
    for (const key of ['gap', 'ghost', 'drawn', 'banded', 'status', 'opens', 'maxPx'] as const) {
      if (JSON.stringify(p[key]) !== JSON.stringify(q[key])) faults.push(`${set} ${p.a}|${p.b}: reversal changed ${key}`);
    }
    if (JSON.stringify(p.ghostA) !== JSON.stringify(q.ghostB) || JSON.stringify(p.ghostB) !== JSON.stringify(q.ghostA)) faults.push(`${set} ${p.a}|${p.b}: reversal did not exchange owners`);
    if (set === 'shift' && p.a === 'skirt' && p.b === 'leg_front' && (JSON.stringify(p.ghostA) !== JSON.stringify(empty) || JSON.stringify(p.ghostB) !== JSON.stringify(p.ghost))) faults.push('shift: the visible derived strip is drawn by leg_front/B only');
  }
  return faults;
}

/** SE05's reading: two drawings that share no cell at the setup pose are a SKIP on every set — nothing measured, never a pass. */
function seamSkipFaults(readings: SeamReadings, fps: number): string[] {
  const faults: string[] = [];
  if (readings.size === 0) faults.push('no set read');
  for (const [set, list] of readings) {
    const pair = list.find((p) => p.a === 'skirt' && p.b === 'leg');
    const n = seamProbeFrames(set, fps);
    if (pair === undefined || pair.status !== 'skip' || pair.drawn !== n || pair.banded !== 0 || pair.opens.length !== 0) {
      faults.push(`"skirt|leg" on "${set}" with the leg beside the skirt reads ${JSON.stringify(pair && { status: pair.status, drawn: pair.drawn, banded: pair.banded })}, required skip — both draw on all ${n} frame(s), and share no cell`);
    }
  }
  return faults;
}

/** Each new kind retains sparse hits/summaries and the two kinds bound the unchanged gap exactly. */
function seamGapPartitionFaults(p: SeamPairReading): string[] {
  const faults: string[] = [];
  for (const kind of [p.gapOpen, p.gapCovered]) {
    let worst: typeof kind.worst = null;
    const spans: typeof kind.spans = [];
    for (const f of kind.frames) {
      const u = p.gap.frames.find((hit) => hit.index === f.index);
      if (u === undefined || f.px <= 0 || f.time !== u.time || f.cell !== u.cell || f.area !== f.px * f.cell * f.cell || !seamBoxInside(f.box, u.box)) faults.push(`frame ${f.index}: bad gap partition hit`);
      if (worst === null || f.px > worst.px) worst = f;
      const last = spans[spans.length - 1];
      if (last !== undefined && f.index <= last.frames[1]) faults.push('gap partition hits not ordered');
      if (last !== undefined && last.frames[1] + 1 === f.index) {
        last.frames[1] = f.index; last.times[1] = f.time; last.maxPx = Math.max(last.maxPx, f.px);
      } else spans.push({ frames: [f.index, f.index], times: [f.time, f.time], maxPx: f.px });
    }
    if (JSON.stringify(kind.worst) !== JSON.stringify(worst) || JSON.stringify(kind.spans) !== JSON.stringify(spans)) faults.push('gap partition summaries differ from hits');
  }
  for (const u of p.gap.frames) {
    const hits = [p.gapOpen, p.gapCovered].flatMap((kind) => kind.frames.filter((f) => f.index === u.index));
    if (hits.reduce((n, f) => n + f.px, 0) !== u.px) faults.push(`frame ${u.index}: gap partitions do not sum`);
    if (hits.length > 0 && JSON.stringify([Math.min(...hits.map((f) => f.box[0])), Math.min(...hits.map((f) => f.box[1])), Math.max(...hits.map((f) => f.box[2])), Math.max(...hits.map((f) => f.box[3]))]) !== JSON.stringify(u.box)) faults.push(`frame ${u.index}: gap partition boxes do not bound union`);
  }
  return faults;
}

/** An eight-cell hole derived from two rectangles, read against the actual transparent renderer as well. */
function runSeamCoverageControls(work: string): number {
  let bad = 0;
  const say = (name: string, faults: string[], clean: string): void => {
    bad += reportCase(name, faults.length === 0, probeDetail(faults.length === 0, faults, clean), 'issue #1556: gap is the pair reading; its partition asks for zero versus positive rendered alpha from every skeleton drawing');
  };
  const rect = (slot: string, x: number, width: number, page = slot): Piece => ({ kind: 'region', slot, page, world: [x, 0, x, 4, x + width, 4, x + width, 0], uvs: [0, 1, 0, 0, 1, 0, 1, 1], tint: [1, 1, 1, 1] });
  const plate = (width: number): Plate => { const p = new Plate(width, 4); for (let y = 0; y < 4; y++) for (let x = 0; x < width; x++) p.set(x, y, [255, 255, 255, 255]); return p; };
  const a = rect('a', 0, 4), b = rect('b', 6, 4), cover = rect('cover', 4, 2);
  const rest = [a, rect('b', 2, 4)].map((p) => ({ slot: p.slot, attachment: p.slot, kind: 'region' as const, vertices: p.world, triangles: [0, 1, 2, 2, 3, 0] }));
  const pages = new Map([['a', plate(4)], ['b', plate(4)], ['cover', plate(2)]]);
  const frameOf = (pieces: Piece[], index = 0): Frame => ({ index, time: index / PROTOCOL_FPS, pieces, attachments: pieces.map((p) => ({ slot: p.slot, attachment: p.slot, vertices: p.world, color: p.tint })) });
  const read = (pieces: Piece[], plant: SeamPlant = {}, art = pages): SeamPairReading => seamsOf([{ a: 'a', b: 'b' }], rest, [{ ...frameOf(pieces), attachments: frameOf(pieces).attachments ?? [] }], art, plant)[0];
  // A missing array element is different from selecting nonconsecutive frame indices.
  const pair = { a: 'a', b: 'b' };
  const frame = { ...frameOf([a, b]), attachments: frameOf([a, b]).attachments ?? [] };
  const refused = (name: string, cases: [string, () => unknown][]): void => {
    const faults: string[] = [];
    for (const [needle, run] of cases) {
      try {
        run();
        faults.push(`accepted malformed input requiring "${needle}"`);
      } catch (err) {
        if (!(err instanceof SeamError) || !err.message.includes(needle)) faults.push(`expected SeamError naming "${needle}", got ${String(err)}`);
      }
    }
    bad += reportCase(name, !faults.length, probeDetail(!faults.length, faults, cases.map(([key]) => key).join(', ')), 'issue #1950: malformed evidence must be refused before reporting a seam');
  };
  refused('SE64_DIRECT_PAIRS_REQUIRE_TWO_DISTINCT_SLOTS_ONCE', [
    ['first slot', () => seamsOf([{ ...pair, a: '' }], rest, [frame], pages)],
    ['itself', () => seamGridOf({ ...pair, b: 'a' }, rest, frame, pages)],
    ['again', () => seamsOf([pair, { a: 'b', b: 'a' }], rest, [frame], pages)],
    ['entry 0', () => seamsOf(new Array<SeamPair>(1), rest, [frame], pages)],
  ]);
  refused('SE65_MISSING_FRAME_OR_REST_EVIDENCE_IS_NAMED', [
    ['frames[0]', () => seamsOf([pair], rest, new Array<typeof frame>(1), pages)],
    ['rest[0]', () => seamsOf([pair], new Array<typeof rest[number]>(1), [frame], pages)],
    ['pieces[0]', () => seamsOf([pair], rest, [{ ...frame, pieces: new Array<Piece>(1) }], pages)],
    ['attachments[0]', () => seamGridOf(pair, rest, { ...frame, attachments: new Array<typeof frame.attachments[number]>(1) }, pages)],
    ['time', () => seamsOf([pair], rest, [{ ...frame, time: NaN }], pages)],
    ['index', () => seamsOf([pair], rest, [{ ...frame, index: Infinity }], pages)],
    ['no entry', () => seamsOf([pair], [], [frame], pages)],
    ['repeats', () => seamsOf([pair], [...rest, rest[0]], [frame], pages)],
  ]);
  refused('SE66_FRAME_AND_REST_MUST_DESCRIBE_THE_SAME_TRIANGLES', [
    ['triangles', () => seamsOf([pair], [{ ...rest[0], triangles: [] }, rest[1]], [frame], pages)],
    ['triangles', () => seamGridOf(pair, [{ ...rest[0], triangles: [0, 1, 2, 0, 1, 2] }, rest[1]], frame, pages)],
    ['vertices', () => seamGridOf(pair, [{ ...rest[0], vertices: a.world.slice(2) }, rest[1]], frame, pages)],
    ['no area', () => seamsOf([pair], [{ ...rest[0], vertices: a.world.map(() => 0) }, rest[1]], [frame], pages)],
    ['world[0]', () => seamGridOf(pair, rest, { ...frame, pieces: [{ ...a, world: [Infinity, ...a.world.slice(1)] }, b] }, pages)],
    ['uvs[1]', () => read([a, b, { ...cover, uvs: [0, NaN, ...Array.from(cover.uvs).slice(2)] }])],
  ]);
  const tri = [0, 1, 2], xy = a.world.slice(0, 6);
  refused('SE67_CARRY_REQUIRES_FINITE_CORRESPONDING_POINTS', [
    ['query', () => carry(tri, xy, xy, 0, NaN, 1)],
    ['mapped', () => carry(tri, xy, [Number.MAX_VALUE, 0, 0, 4, -Number.MAX_VALUE, 4], 0, 1, 1)],
    ['to[0]', () => carry(tri, xy, [Infinity, ...xy.slice(1)], 0, 1, 1)],
    ['to', () => carry(tri, xy, xy.slice(2), 0, 1, 1)],
    ['triangles[0]', () => carry(new Array<number>(3), xy, xy, 0, 1, 1)],
    ['triangles[2]', () => carry([0, 1, 3], xy, xy, 0, 1, 1)],
    ['id', () => carry(tri, xy, xy, 1, 1, 1)],
  ]);
  const layers = setupCellReader(() => [a], pages);
  const point = { x: 0.5, y: 0.5, setupTop: null, setupUnder: null };
  refused('SE68_SETUP_CELLS_REQUIRE_A_FINITE_POSITIVE_GRID', [
    ['side', () => layers([{ ...point }], NaN)],
    ['side', () => layers([{ ...point }], 0)],
    ['cells[0]', () => layers([{ ...point, x: Infinity }], 1)],
  ]);
  const collapsed = carry(tri, [0, 0, 0, 0, 4, 4], xy, 0, 1, 1);
  const identity = carry(tri, xy, xy, -1, 1, 1);
  bad += reportCase('SE69_COLLAPSED_CARRY_STAYS_UNAVAILABLE', collapsed === null && identity?.[0] === 1 && identity[1] === 1,
    `collapsed=${JSON.stringify(collapsed)}, identity=${JSON.stringify(identity)}`, 'a complete but collapsed triangle has no inverse, and a valid triangle still carries the point');
  const clipped: Piece = { ...cover, kind: 'mesh', world: [], uvs: [], triangles: [], source: { world: [], uvs: [] } };
  bad += reportCase('SE70_FULLY_CLIPPED_COVER_CONTRIBUTES_NOTHING', JSON.stringify(read([a, b, clipped])) === JSON.stringify(read([a, b])),
    'compared the complete reading with and without an empty clip result', 'a fully clipped third slot leaves the seam unchanged');
  const viewport: Viewport = { minX: 0, minY: 0, maxX: 10, maxY: 4, width: 10, height: 4, scale: 1 };
  // Independent geometry: A=[0,4], B(rest)=[2,6], B(frame)=[6,10]; the carried band spans x=2.5..7.5.
  const expected = (p: SeamPairReading, open: number, covered: number): string[] => {
    const faults = seamGapPartitionFaults(p);
    const box = p.gap.worst?.box;
    // The actual poser carries float transforms (cell 0.9999999999999999); only the
    // independently derived geometry uses the existing corner epsilon, never counts or partition identity.
    if (p.gap.worst?.px !== 8 || box === undefined || !seamBoxInside(box, [4, 0, 6, 4]) || !seamBoxInside([4, 0, 6, 4], box)) faults.push(`two rectangles do not read the derived eight-cell hole: ${JSON.stringify(p.gap.worst)}`);
    if ((p.gapOpen.worst?.px ?? 0) !== open || (p.gapCovered.worst?.px ?? 0) !== covered) faults.push(`gapOpen/gapCovered ${(p.gapOpen.worst?.px ?? 0)}/${(p.gapCovered.worst?.px ?? 0)}, required ${open}/${covered}`);
    return faults;
  };
  const oracle = (pieces: Piece[], open: number, art = pages): string[] => {
    const image = renderFrame(frameOf(pieces), art, viewport, [0, 0, 0, 0]);
    let zero = 0;
    for (let y = 0; y < 4; y++) for (const x of [4, 5]) if (image.get(x, y)[3] === 0) zero++;
    return zero === open ? [] : [`transparent renderFrame has ${zero} zero-alpha hole cells, required ${open}`];
  };
  {
    const faults = [...expected(read([a, b]), 8, 0), ...oracle([a, b], 8), ...expected(read([a, b, cover]), 0, 8), ...oracle([a, b, cover], 0), ...expected(read([cover, a, b]), 0, 8)];
    const half = rect('cover', 4, 1);
    faults.push(...expected(read([a, b, half]), 4, 4), ...oracle([a, b, half], 4));
    const p = read([a, b, half]);
    if (JSON.stringify(p.gapCovered.worst?.box) !== '[4,0,5,4]' || JSON.stringify(p.gapOpen.worst?.box) !== '[5,0,6,4]') faults.push('partial cover boxes are not the two derived columns');
    say('SE22_A_THIRD_DRAWING_PARTITIONS_AN_EIGHT_CELL_HOLE_PER_CELL', faults, 'derived hole: 8 open without art, 8 covered by an earlier or later third drawing, 4/4 under a one-column cover; actual transparent renderer agrees');
  }
  {
    const faults: string[] = [];
    for (const [alpha, open] of [[0, 8], [0.5 / 255, 8], [0.51 / 255, 0], [1 / 255, 0], [64 / 255, 0], [127 / 255, 0]] as const) {
      const faint: Piece = { ...cover, tint: [1, 1, 1, alpha] };
      faults.push(...expected(read([a, b, faint]), open, 8 - open), ...oracle([a, b, faint], open));
    }
    const transparent = new Map(pages); transparent.set('cover', new Plate(2, 4));
    faults.push(...expected(read([a, b, cover], {}, transparent), 8, 0), ...oracle([a, b, cover], 8, transparent));
    const holed = plate(2); for (let y = 0; y < 4; y++) holed.set(1, y, [255, 255, 255, 0]);
    const holes = new Map(pages); holes.set('cover', holed);
    faults.push(...expected(read([a, b, cover], {}, holes), 4, 4), ...oracle([a, b, cover], 4, holes));
    say('SE23_ANY_RENDERED_ALPHA_COVERS_BUT_ZERO_ALPHA_AND_TEXTURE_HOLES_DO_NOT', faults, '1..127 alpha covers; the renderer’s existing byte-zero boundary, zero tint and transparent texels remain open; texture holes are read per cell');
  }
  {
    // A faint last texel column still contributes alpha at x=5.5 after A stretches to width 6;
    // the rest band still has its opaque x=2.5 column. B's inverse map finds the opaque rest A.
    const faint = plate(4); for (let y = 0; y < 4; y++) faint.set(3, y, [255, 255, 255, 1]);
    const art = new Map(pages); art.set('a', faint);
    const stretched = rect('a', 0, 6);
    const p = read([stretched, b], {}, art);
    const faults = seamGapPartitionFaults(p);
    if (p.gap.worst?.px !== 4 || p.gapCovered.worst?.px !== 4 || p.gapOpen.worst !== null || JSON.stringify(p.gap.worst.box) !== '[5,0,6,4]') faults.push('the faint pair member did not cover the derived four-cell column');
    const image = renderFrame(frameOf([stretched, b]), art, viewport, [0, 0, 0, 0]);
    for (let y = 0; y < 4; y++) if (image.get(5, y)[3] !== 1) faults.push('faint pair member does not render alpha 1');
    say('SE24_A_PAIR_MEMBER_BELOW_HALF_OPACITY_CAN_COVER_ITS_OWN_GAP', faults, 'four cells below the pair’s outline threshold still have rendered alpha 1 from that pair member, with no third drawing');
  }
  {
    const page = join(work, 'coverage.png'); plate(4).writePng(page);
    const atlas = 'coverage.png\nsize: 4,4\nfilter: Linear,Linear\na\nbounds: 0,0,4,4\nb\nbounds: 0,0,4,4\ncover\nbounds: 0,0,4,4\n';
    const skeleton = { skeleton: { spine: '4.3.13' }, bones: [{ name: 'root' }, { name: 'b', parent: 'root', x: 2 }, { name: 'cover', parent: 'root', x: 4 }], slots: [{ name: 'a', bone: 'root', attachment: 'a' }, { name: 'b', bone: 'b', attachment: 'b' }, { name: 'mask', bone: 'cover', attachment: 'mask' }, { name: 'cover', bone: 'cover', attachment: 'cover' }], skins: [{ name: 'default', attachments: { a: { a: { x: 2, y: 2, width: 4, height: 4 } }, b: { b: { x: 2, y: 2, width: 4, height: 4 } }, mask: { mask: { type: 'clipping', end: 'cover', vertexCount: 4, vertices: [0, 0, 1, 0, 1, 4, 0, 4] } }, cover: { cover: { x: 1, y: 2, width: 2, height: 4 } } } }], animations: { apart: { bones: { b: { translate: [{ x: 4 }] } } } } };
    const posable = posableFromText(JSON.stringify(skeleton), atlas, work), poser = spinePoser(posable.data);
    const frames = sampleAnimation(poser, 'apart', PROTOCOL_FPS, { geometry: true });
    const posed = frames[0];
    const p = seamsOf([{ a: 'a', b: 'b' }], poser.rest(undefined, frames.map((f) => f.attachments ?? [])), frames.map((f) => ({ ...f, attachments: f.attachments ?? [] })), posable.pages)[0];
    const faults = [...expected(p, 4, 4), ...oracle(posed.pieces, 4, posable.pages)];
    if (!posed.pieces.some((q) => q.slot === 'cover' && q.kind === 'mesh' && q.source !== undefined)) faults.push('the actual poser did not hand over a clipped source mesh');
    if (raisedBy(expected(read([a, b, cover]), 4, 4), { at: 'gapOpen/gapCovered 0/8, required 4/4' }).length !== 1) faults.push('whole-unclipped-third mutant was not caught');
    say('SE25_A_CLIPPED_THIRD_DRAWING_COVERS_ONLY_WHAT_THE_POSER_RENDERS', faults, 'actual spine poser clips a region to one hole column and hands over a source-UV mesh: 4 covered/4 open; whole attachment would incorrectly cover 8');
  }
  {
    const faults: string[] = [];
    const faint: Piece = { ...cover, tint: [1, 1, 1, 1 / 255] };
    for (const [pieces, plant, open, covered] of [
      [[a, b, faint], { gapCoverage: 'half' }, 0, 8], [[a, b, cover], { gapCoverage: 'pair' }, 0, 8],
      [[a, b, cover], { gapCoverage: 'open' }, 0, 8], [[a, b], { gapCoverage: 'covered' }, 8, 0],
    ] as const) {
      const normal = expected(read([...pieces]), open, covered), planted = expected(read([...pieces], plant), open, covered);
      faults.push(...normal);
      if (raisedBy(planted, { was: normal, at: `gapOpen/gapCovered ${covered}/${open}, required ${open}/${covered}` }).length !== 1) faults.push(`${JSON.stringify(plant)} was not caught by its coverage counts: ${planted.join('; ')}`);
    }
    say('SE26_WRONG_ALPHA_PAIR_ONLY_AND_CONSTANT_COVERAGE_MUTANTS_ARE_RED', faults, 'half-opacity, pair-only, all-open and all-covered mutants retain a sum but fail the independently derived counts');
  }
  {
    const sparse = [0, 2, 3, 5].map((index) => ({ ...frameOf([a, b, cover], index), attachments: frameOf([a, b, cover], index).attachments ?? [] }));
    const p = seamsOf([{ a: 'a', b: 'b' }], rest, sparse, pages)[0], q = seamsOf([{ a: 'b', b: 'a' }], rest, sparse, pages)[0];
    const faults = seamGapPartitionFaults(p);
    if (JSON.stringify(p.gapCovered.spans.map((s) => s.frames)) !== '[[0,0],[2,3],[5,5]]' || p.gapCovered.worst?.index !== 0) faults.push('sparse/tied coverage summaries differ');
    if (JSON.stringify(p.gapOpen) !== JSON.stringify(q.gapOpen) || JSON.stringify(p.gapCovered) !== JSON.stringify(q.gapCovered)) faults.push('pair reversal changed coverage');
    for (const frames of [[], sparse.map((f) => ({ ...f, pieces: [] }))]) {
      const empty = seamsOf([{ a: 'a', b: 'b' }], rest, frames, pages)[0];
      faults.push(...seamGapPartitionFaults(empty)); if (empty.status !== 'skip' || empty.gapOpen.worst !== null || empty.gapCovered.worst !== null) faults.push('empty coverage is not SKIP');
    }
    say('SE27_COVERAGE_KEEPS_SPARSE_TIED_EMPTY_AND_REVERSED_READINGS', faults, 'sparse indices keep three spans and the earliest tied maximum; empty frames remain SKIP; pair reversal preserves both coverage kinds');
  }
  return bad;
}

function runSeamSuite(): number {
  console.log('\n── seam: where two slots that meet stop meeting (issue #1456) ──');
  let bad = 0;
  for (const row of seamGridControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1740: exact public pair grid, including no-band readings');
  for (const row of seamListControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1695: exact opt-in cells, setup layers and unchanged default bytes');
  for (const row of seamCellControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1656: visibility, local material correspondence and whole-slot background exposure');
  for (const row of seamContactControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1659: raw swept gaps do not establish material separation');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const fps = PROTOCOL_FPS;
  const probe = passThroughFixture();
  const work = mkdtempSync(join(harnessTemp(), 'rigc-seam-'));
  for (const row of seamContactRenderControls(join(work, 'contact'))) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1659: independent rectangular oracle over actual gated builds and both render posers');
  const pre: string[] = [];
  const motionPath = join(work, 'seam_probe.motion.json');
  writeFileSync(motionPath, seamProbeMotion(readFileSync(probe.motionPath, 'utf8')));
  const apartRigPath = join(work, 'seam_apart.rig.json');
  writeFileSync(apartRigPath, seamProbeApartRig(readFileSync(probe.rigPath, 'utf8')));
  const built = join(work, 'spine');
  const apartBuilt = join(work, 'spine-apart');
  for (const [rig, out] of [[probe.rigPath, built], [apartRigPath, apartBuilt]] as const) {
    const run = runCli(['build', '--rig', rig, '--motion', motionPath, '--images', probe.imagesDir, '--out', out]);
    if (run.status !== 0) pre.push(`${rig} did not build (exit ${String(run.status)}): ${(run.stdout + run.stderr).trim().slice(-400)}`);
  }
  const dir = (name: string): string => join(work, name);
  const flag = SEAM_PROBE_PAIRS.map((p) => `${p.a}:${p.b}`).join(',');
  const render = (candidate: string, name: string, extra: string[]): ReturnType<typeof runCli> | null =>
    pre.length > 0 ? null : runCli(['render', '--candidate', candidate, '--max', '64', ...extra, '--out', dir(name)]);
  const seamed = render(built, 'seam', ['--seam', flag]);
  const again = render(built, 'again', ['--seam', flag]);
  const spine = render(built, 'spine-poser', ['--seam', flag, '--poser', 'spine']);
  const listed = render(built, 'listed', ['--seam', flag, '--seam-cells']);
  const listedAgain = render(built, 'listed-again', ['--seam', flag, '--seam-cells']);
  const plain = render(built, 'plain', []);
  const skipped = render(apartBuilt, 'skip', ['--seam', 'skirt:leg']);
  for (const [name, run] of [['--seam', seamed], ['--seam again', again], ['--seam --poser spine', spine], ['--seam-cells', listed], ['--seam-cells again', listedAgain], ['plain', plain], ['--seam, the leg beside the skirt', skipped]] as const) {
    if (run !== null && run.status !== 0) pre.push(`render ${name} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
  }
  const sets = ['swing', 'swing_behind', 'rest', 'squash', 'turn', 'apart', 'shift', 'rigid'];
  const fileOf = (root: string, set: string): SeamFile | null => {
    const path = join(root, set, SEAM_FILE);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as SeamFile) : null;
  };
  const cli = new Map<string, readonly SeamPairReading[]>();
  const cliSkip = new Map<string, readonly SeamPairReading[]>();
  if (pre.length === 0) {
    for (const set of sets) {
      const file = fileOf(dir('seam'), set);
      if (file === null) pre.push(`render --seam wrote no ${SEAM_FILE} for "${set}"`);
      else cli.set(set, file.pairs);
      const skip = fileOf(dir('skip'), set);
      if (skip === null) pre.push(`render --seam on the leg beside the skirt wrote no ${SEAM_FILE} for "${set}"`);
      else cliSkip.set(set, skip.pairs);
    }
  }
  // The design of the probe, checked before anything is read off it: the shift moves the band clear of the skirt and
  // no more than its own width, and the SKIP rig's leg is beside the skirt.
  {
    const { skirt, band } = seamProbeRects();
    if (!(band[0] + seamProbeShift() < skirt[0] && band[2] + seamProbeShift() > skirt[0] - (band[2] - band[0]))) pre.push('the shift does not carry the band past the skirt\'s side by less than its width');
    if (!(band[0] < band[2] && band[1] < band[3])) pre.push(`the probe's band ${JSON.stringify(band)} is empty — the leg does not hang inside the skirt`);
    // The SKIP rig's leg is drawn from its thigh less half its plate, inside its margin.
    const legLeft = PASS_PLATE.skirt.width / 2 + PASS_PLATE.leg.width / 2 - PASS_PLATE.leg.width / 2 + PASS_PLATE.margin;
    if (!(legLeft > skirt[2])) pre.push(`the SKIP rig's leg is drawn from x ${legLeft}, not beside the skirt's drawn right edge ${skirt[2]}`);
  }
  const lines = (seamed?.stdout ?? '').split('\n');

  // The library over spine-core's poses of the same builds: the reading recomputed, and the mutants planted, off the
  // pieces and the rest table a second poser hands it.
  const library = (candidate: string, pairs: readonly SeamPair[], plant: SeamPlant = {}): Map<string, readonly SeamPairReading[]> => {
    const out = new Map<string, readonly SeamPairReading[]>();
    if (pre.length > 0) return out;
    const posable = posableFromText(readFileSync(join(candidate, 'skeleton.json'), 'utf8'), readFileSync(join(candidate, 'skeleton.atlas'), 'utf8'), candidate);
    const poser = spinePoser(posable.data);
    for (const set of sets) {
      const frames = sampleAnimation(poser, set, fps, { geometry: true });
      const rest = poser.rest(undefined, frames.map((f) => f.attachments ?? []));
      const read = frames.map((f) => ({ index: f.index, time: f.time, pieces: f.pieces, attachments: f.attachments ?? [] }));
      out.set(set, seamsOf(pairs, rest, read, posable.pages, plant));
    }
    return out;
  };
  const clean = library(built, SEAM_PROBE_PAIRS);
  const cleanSkip = library(apartBuilt, [{ a: 'skirt', b: 'leg' }]);
  bad += runSeamCoverageControls(work);
  {
    const faults = [...pre, ...[...cli.values(), ...cliSkip.values()].flatMap((pairs) => pairs.flatMap(seamGapPartitionFaults))];
    const ok = faults.length === 0;
    say('SE28_EVERY_PUBLIC_PROBE_GAP_IS_EXACTLY_PARTITIONED', ok, probeDetail(ok, faults, 'all sampled public-probe sets, including closed and no-band SKIP pairs, retain exact gap partitions and summaries'), 'issue #1556: sparse coverage hits partition the unchanged gap on every frame');
  }
  {
    // Issue #1568: the portable 96x128 contact fixtures (upper 64, lower 64, white 512 at t = 1) and stationary carry(q) = q.
    const faults: string[] = [];
    const body = new Plate(34, 82);
    for (let y = 1; y < 81; y++) for (let x = 1; x < 33; x++) body.set(x, y, [40, 100, 180, 255]);
    body.writePng(join(work, 'contact_topwear.png'));
    const skeleton = JSON.stringify({
      skeleton: { spine: '4.3.13', width: 96, height: 128 },
      bones: [{ name: 'root' }, { name: 'chest', parent: 'root', x: 0, y: 0 }, { name: 'sleeve_r0', parent: 'chest', x: 64, y: 104 }],
      slots: [{ name: 'topwear', bone: 'chest', attachment: 'topwear' }, { name: 'upperarm_r', bone: 'sleeve_r0', attachment: 'upperarm_r' }],
      skins: [{ name: 'default', attachments: { topwear: { topwear: { x: 40, y: 72, width: 34, height: 82 } }, upperarm_r: { upperarm_r: { x: -2, y: -32, width: 22, height: 66 } } } }],
      animations: { hold: { bones: { sleeve_r0: { translate: [{ time: 0 }, { time: 1 }] } } }, open: { bones: { sleeve_r0: { translate: [{ time: 0 }, { time: 1, x: 12 }] } } } },
    });
    for (const [variant, y0, y1, wantOpen] of [['upper', 1, 9, 64], ['lower', 57, 65, 64], ['white', 1, 65, 512]] as const) {
      const arm = new Plate(22, 66);
      for (let y = 1; y < 65; y++) for (let x = 1; x < 21; x++) if (x >= 9 || (y >= y0 && y < y1)) arm.set(x, y, [255, 255, 255, 255]);
      const armFile = `contact_arm_${variant}.png`;
      arm.writePng(join(work, armFile));
      const atlas = `contact_topwear.png\nsize: 34,82\nfilter: Linear,Linear\ntopwear\nbounds: 0,0,34,82\n\n${armFile}\nsize: 22,66\nfilter: Linear,Linear\nupperarm_r\nbounds: 0,0,22,66\n`;
      const posable = posableFromText(skeleton, atlas, work), poser = spinePoser(posable.data);
      const openFrames = sampleAnimation(poser, 'open', PROTOCOL_FPS, { geometry: true });
      const rest = poser.rest(undefined, openFrames.map((f) => f.attachments ?? []));
      const openPair = seamsOf([{ a: 'topwear', b: 'upperarm_r' }], rest, openFrames.map((f) => ({ ...f, attachments: f.attachments ?? [] })), posable.pages)[0];
      const holdFrames = sampleAnimation(poser, 'hold', PROTOCOL_FPS, { geometry: true });
      const holdPair = seamsOf([{ a: 'topwear', b: 'upperarm_r' }], rest, holdFrames.map((f) => ({ ...f, attachments: f.attachments ?? [] })), posable.pages)[0];
      faults.push(...seamGapPartitionFaults(openPair), ...seamGapPartitionFaults(holdPair));
      if (holdPair.opens.length !== 0 || openPair.ghost.frames.length !== 0 || openPair.gapCovered.frames.length !== 0) faults.push(`${variant}: unexpected hold opens or ghost/covered hits`);
      const t1 = openPair.gapOpen.frames.find((f) => f.index === 12);
      if (t1?.px !== wantOpen) faults.push(`${variant} open t=1 gapOpen reads ${t1?.px ?? 0} px, required ${wantOpen}`);
      if (variant === 'upper') {
        const topwearRest = rest.find((r) => r.slot === 'topwear')!.vertices;
        const cell = t1?.cell ?? (1 - 3 * Number.EPSILON);
        const minX = (Math.floor(Math.min(topwearRest[0], topwearRest[2]) / cell) - 1) * cell;
        const maxY = (Math.ceil(Math.max(topwearRest[1], topwearRest[3]) / cell) + 1) * cell;
        for (let px = 31; px <= 34; px++) {
          const qx = minX + (px + 0.5) * cell, qy = maxY - (17 + 0.5) * cell;
          const carried = carry([0, 1, 2, 2, 3, 0], topwearRest, topwearRest, 1, qx, qy);
          if (carried === null || carried[0] !== qx || carried[1] !== qy) faults.push(`stationary carry(${qx}, ${qy}) returned ${JSON.stringify(carried)}, required exact [${qx}, ${qy}]`);
        }
      }
    }
    const ok = faults.length === 0;
    say('SE29_STATIONARY_AND_TRANSLATED_CARRY_READS_THE_PORTABLE_CONTACT_FIXTURES_EXACTLY', ok, probeDetail(ok, faults, 'portable contact fixtures read 64/64/512 open GAP cells at t = 1 with 0 on hold, and stationary carry(q) = q is exact on every band cell'), 'issue #1568: carry must apply vertex displacements from (qx, qy) so stationary and translated pieces do not drift the carried hull');
  }

  // SE01 — the positive control: what does not move, and what moves together, reads closed on every frame.
  {
    const probes = pre.length > 0 ? [...pre] : seamClosedFaults(cli, fps);
    if (pre.length === 0 && !lines.some((l) => l.includes(`seam     "rest": seam "skirt" | "leg" stays closed on all ${seamProbeFrames('rest', fps)} frame(s) read`))) probes.push('no line says "skirt" | "leg" stays closed on "rest"');
    const ok = probes.length === 0;
    say(
      'SE01_A_SEAM_AT_REST_OR_MOVED_WHOLE_STAYS_CLOSED',
      ok,
      probeDetail(ok, probes, `"skirt|leg" on "rest" and on "rigid" — the root turning every slot ${SEAM_TURN}° and back — and "leg_front|leg" on every set read on every frame and open on none`),
      'issue #1456 Bar 1: a pair that stays closed reports 0 frames; a reading that compared the frame with the setup pose in the world would read a limb that swings whole as torn',
    );
  }

  // SE02 — a segment turned past its range opens a gap on every frame, over the joint.
  {
    const probes = pre.length > 0 ? [...pre] : seamTurnFaults(cli, fps);
    if (pre.length === 0 && !lines.some((l) => /seam {5}"turn": seam "skirt" \| "leg" opens on \d+ of \d+ frame\(s\) read .* gap on \d+ frame\(s\)/.test(l))) probes.push('no line says "skirt" | "leg" opens a gap on "turn"');
    const ok = probes.length === 0;
    say(
      'SE02_A_SEGMENT_TURNED_PAST_ITS_RANGE_OPENS_A_GAP_OVER_THE_JOINT',
      ok,
      probeDetail(ok, probes, `"turn" holds the skirt ${SEAM_TURN}° off the leg: a gap on every frame, each box inside the band's hull as the leg and the turned skirt carry it — derived from the probe's numbers, not read off a run`),
      'issue #1456 Bar 1: a mutant that rotates one segment 40° past its range reports gap frames with a box over the joint',
    );
  }

  // SE03 — a joint pulled apart opens a gap where the two still overlapped.
  {
    const probes = pre.length > 0 ? [...pre] : seamApartFaults(cli, fps);
    const ok = probes.length === 0;
    say(
      'SE03_A_JOINT_PULLED_APART_OPENS_A_GAP',
      ok,
      probeDetail(ok, probes, `"apart" holds the leg ${PASS_PLATE.leg.height} units down, out of the skirt: a gap on every frame, inside the leg's drawing below the skirt's hem`),
      'issue #1456: background appearing between two pieces pulled apart is the plainest tear; it is read from either piece\'s view, so the one that still finds the overlap there names it',
    );
  }

  // SE04 — the band shifted clear of its partner shows a ghost of exactly the part that cleared.
  {
    const probes = pre.length > 0 ? [...pre] : seamShiftFaults(cli, fps);
    const ok = probes.length === 0;
    say(
      'SE04_A_SHIFTED_BAND_SHOWS_A_GHOST_AND_NO_GAP',
      ok,
      probeDetail(ok, probes, `"shift" moves the leg ${seamProbeShift()} units: a ghost on every frame of exactly the band's part past the skirt's side — its cell count and box from the probe's numbers — and no gap`),
      'issue #1456 Bar 1: a mutant that shifts the overlap band reports ghost frames',
    );
  }

  // SE05 — no shared band is a SKIP, by name, never a pass.
  {
    const probes = pre.length > 0 ? [...pre] : seamSkipFaults(cliSkip, fps);
    if (pre.length === 0 && !(skipped?.stdout ?? '').includes('seam "skirt" | "leg": SKIP — the two drawings share no cell at the setup pose')) probes.push('no line says SKIP for "skirt" | "leg" with the leg beside the skirt');
    const ok = probes.length === 0;
    say(
      'SE05_TWO_DRAWINGS_THAT_NEVER_MEET_ARE_A_SKIP',
      ok,
      probeDetail(ok, probes, 'the probe with its leg moved beside the skirt: "skirt|leg" is skip on every set — both draw on every frame and share no cell — and its line says SKIP and why'),
      'CLAUDE.md: an assertion with nothing to measure reports SKIP, never a pass — a pair that never met cannot be said to have stayed closed',
    );
  }

  // SE06 — one reading on both posers, and the library's over a second poser's frames.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      for (const set of sets) {
        if (JSON.stringify(clean.get(set)) !== JSON.stringify(cli.get(set))) probes.push(`"${set}": seamsOf over spine-core's poses is not render --seam's ${SEAM_FILE}, posed by the core`);
        const spineFile = join(dir('spine-poser'), set, SEAM_FILE);
        if (!existsSync(spineFile) || !readFileSync(spineFile).equals(readFileSync(join(dir('seam'), set, SEAM_FILE)))) probes.push(`"${set}": render --seam --poser spine wrote a ${SEAM_FILE} that is not the core's bytes`);
        if (JSON.stringify(cleanSkip.get(set)) !== JSON.stringify(cliSkip.get(set))) probes.push(`"${set}": seamsOf over spine-core's poses of the SKIP rig is not render --seam's ${SEAM_FILE}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'SE06_THE_READING_IS_ONE_ON_BOTH_POSERS',
      ok,
      probeDetail(ok, probes, `every set's ${SEAM_FILE}: the core's render, --poser spine's render and seamsOf over spine-core's frames and rest table read the same, byte for byte`),
      'issue #1456 Bar 2: the figures come from the posed vertices and the atlas alpha, which both posers hand over — two answers would be a reading of the poser',
    );
  }

  {
    const faults = [...pre];
    let hits = 0;
    for (const set of sets) {
      const a = fileOf(dir('listed'), set), b = fileOf(dir('listed-again'), set);
      if (a === null || b === null) { faults.push(`${set}: missing listed sidecar`); continue; }
      if (!readFileSync(join(dir('listed'), set, SEAM_FILE)).equals(readFileSync(join(dir('listed-again'), set, SEAM_FILE)))) faults.push(`${set}: listed render bytes differ`);
      for (const pair of a.pairs) {
        faults.push(...seamListFaults(pair));
        hits += pair.gapOpen.frames.length + pair.gapCovered.frames.length;
      }
    }
    if (hits === 0) faults.push('no nonempty gap hits tested');
    say('SE57_RENDERED_LISTS_EQUAL_COUNTS_ON_EVERY_FRAME', faults.length === 0, probeDetail(faults.length === 0, faults, `${sets.length} sets, ${hits} partition hits checked; two flagged renders byte-identical`), 'issue #1695 bars 1 and 4: all rendered partition hits have exact sorted lists');
    const refused = runCli(['render', '--candidate', built, '--seam-cells', '--out', dir('list-refused')]);
    say('SE58_LIST_FLAG_REQUIRES_A_PAIR', refused.status === 2 && refused.stderr.includes('--seam-cells needs --seam') && !existsSync(dir('list-refused')), `exit ${refused.status}: ${refused.stderr.trim()}`, 'a detail flag without a pair is refused before output');
  }

  // SE07 — deterministic: a second run writes the same bytes.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      for (const set of sets) {
        const a = join(dir('seam'), set, SEAM_FILE);
        const b = join(dir('again'), set, SEAM_FILE);
        if (!existsSync(b) || !readFileSync(a).equals(readFileSync(b))) probes.push(`"${set}": a second render --seam wrote a ${SEAM_FILE} that is not the first's bytes`);
      }
      const strip = (out: string): string[] => out.split('\n').filter((l) => /\.\. {4}seam /.test(l));
      if (JSON.stringify(strip(seamed?.stdout ?? '')) !== JSON.stringify(strip(again?.stdout ?? ''))) probes.push('a second render --seam printed other seam lines');
    }
    const ok = probes.length === 0;
    say(
      'SE07_TWO_RUNS_ARE_BYTE_IDENTICAL',
      ok,
      probeDetail(ok, probes, `two renders of one build with one --seam: every ${SEAM_FILE} and every seam line the same, byte for byte`),
      'issue #1456 Bar 3: determinism is a contract — a consumer that diffs two runs must see the rig, not the reading',
    );
  }

  // SE08 — the flag moves no other byte, and without it nothing is read.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const files = (root: string): string[] => readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort();
      const plainFiles = files(dir('plain'));
      const extra = files(dir('seam')).filter((f) => !plainFiles.includes(f));
      const want = sets.map((s) => `${s}/${SEAM_FILE}`).sort();
      if (JSON.stringify(extra) !== JSON.stringify(want)) probes.push(`render --seam wrote [${extra.join(', ')}] beyond the plain render's files, required [${want.join(', ')}]`);
      for (const f of plainFiles) if (!readFileSync(join(dir('plain'), f)).equals(readFileSync(join(dir('seam'), f)))) probes.push(`${f} differs between the plain render and render --seam`);
      if (/\.\. {4}seam /.test(plain?.stdout ?? '') || plainFiles.some((f) => f.endsWith(SEAM_FILE))) probes.push('a run without --seam printed a seam line or wrote a seam file');
    }
    const ok = probes.length === 0;
    say(
      'SE08_THE_FLAG_MOVES_NO_OTHER_BYTE',
      ok,
      probeDetail(ok, probes, `--seam adds one ${SEAM_FILE} per set and every other file — frames, sheets, frames.json — is the plain render's bytes; without it no file and no line`),
      'issue #1456: no flag, no moved byte',
    );
  }

  // SE09 — a reading, never a gate: seams that open leave the exit status 0.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const opened = [...cli.values()].flat().filter((p) => p.opens.length > 0).length;
      if (opened === 0) probes.push('no pair opened on any set — the exit status was never put to the question');
      for (const [name, run] of [['--seam', seamed], ['--seam --poser spine', spine]] as const) if (run?.status !== 0) probes.push(`render ${name} exited ${String(run?.status)} with seams open`);
    }
    const ok = probes.length === 0;
    say(
      'SE09_AN_OPEN_SEAM_NEVER_MOVES_THE_EXIT_STATUS',
      ok,
      probeDetail(ok, probes, 'render --seam exits 0 on both posers with gaps and ghosts read on several sets'),
      "issue #1456: the owner's ruling — tearing can be intentional, so this is a warning and never a gate",
    );
  }

  // SE10 — a malformed list, an unknown slot, a slot with itself, a pair named twice, a slot that never draws and a
  // subset are refused by name, nothing written.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      let n = 0;
      for (const [value, extra, said] of [
        ['skirt:nope', [], 'names slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]'],
        ['skirt', [], 'entry 0 "skirt" has 0 ":"'],
        ['skirt:leg:leg', [], 'entry 0 "skirt:leg:leg" has no ":" where both sides are slots this skeleton has; its slots are [leg, skirt, leg_front]'],
        ['skirt:leg,,leg_front:leg', [], 'entry 1 is empty'],
        [':leg', [], 'names no first slot'],
        ['skirt:skirt', [], 'pairs slot "skirt" with itself'],
        ['skirt:leg,leg:skirt', [], 'entry 1 names "leg:skirt" again'],
        ['skirt:leg', ['--hide', 'leg_front'], '--seam takes no --hide'],
      ] as const) {
        const out = dir(`refused_${n++}`);
        const run = runCli(['render', '--candidate', built, '--seam', value, ...extra, '--max', '64', '--out', out]);
        if (run.status !== 2 || !run.stderr.includes(said)) probes.push(`--seam ${value} ${extra.join(' ')}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${said}"`);
        if (existsSync(out)) probes.push(`--seam ${value} ${extra.join(' ')} was refused and still wrote ${out}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'SE10_A_MALFORMED_OR_UNKNOWN_PAIR_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, 'an unknown slot (with the slots there are), an entry with no ":" or no ":" split into two known slots, an empty entry, an empty name, a slot with itself, a pair named twice the other way round and --hide beside the flag each exit 2 naming the entry, and write nothing'),
      'issue #1456: a pair the reading cannot read is an input error, not a finding — a typo would otherwise print a clean bill for a slot nobody asked about',
    );
  }

  // SE17–SE21 — owner attribution is additive; a sum alone cannot tell whose cells were counted.
  const reversedPairs = SEAM_PROBE_PAIRS.map(({ a, b }) => ({ a: b, b: a }));
  const reversed = library(built, reversedPairs);
  {
    const faults = [...pre, ...seamOwnerFaults(cli), ...seamOwnerFaults(cliSkip)];
    const ok = faults.length === 0;
    say('SE17_GHOST_OWNERS_PARTITION_EVERY_UNION_HIT', ok, probeDetail(ok, faults, 'every owner count, box, cell, area, sparse span and earliest worst partitions ghost; closed and SKIP pairs retain empty owner readings'), 'issue #1555: ghostA and ghostB are the existing ghost cells, partitioned by their drawing piece');
  }
  {
    const faults = [...pre, ...seamOwnerSwapFaults(clean, reversed, fps)];
    const ok = faults.length === 0;
    say('SE18_REVERSING_THE_PAIR_EXCHANGES_GHOST_OWNERS', ok, probeDetail(ok, faults, 'actual reversed pairs exchange complete owner readings; the independently derived shifted strip is leg_front/B only, and becomes A only'), 'issue #1555: a and b are input roles, independent of the pieces\' draw order');
  }
  {
    const mutant = library(built, SEAM_PROBE_PAIRS, { ghostOnlyA: true });
    const inverse = new Map([...clean].map(([set, pairs]) => [set, pairs.map((p) => ({ ...p, ghostA: p.ghostB, ghostB: p.ghostA }))]));
    const inverseReverse = new Map([...reversed].map(([set, pairs]) => [set, pairs.map((p) => ({ ...p, ghostA: p.ghostB, ghostB: p.ghostA }))]));
    const cleanFaults = [...pre, ...seamOwnerSwapFaults(clean, reversed, fps)];
    const fixedFaults = seamOwnerSwapFaults(mutant, reversed, fps);
    const inverseFaults = seamOwnerSwapFaults(inverse, inverseReverse, fps);
    const ok = cleanFaults.length === 0 && seamOwnerFaults(mutant).length === 0 && fixedFaults.length > 0 && inverseFaults.length > 0;
    say('SE19_WRONG_OWNER_MUTANTS_ARE_RED_WHILE_THE_SUM_STAYS_GREEN', ok, cleanFaults.length > 0 ? cleanFaults[0] : `all-to-A mutant: ${fixedFaults[0] ?? 'NOT CAUGHT'}; inverted labels on both pair orders: ${inverseFaults[0] ?? 'NOT CAUGHT'}`, 'issue #1555: partition alone admits an arbitrary owner, and swap alone admits two consistently inverted labels; the derived strip rejects both');
  }
  {
    const faults = [...pre];
    if (pre.length === 0) {
      const posable = posableFromText(readFileSync(join(built, 'skeleton.json'), 'utf8'), readFileSync(join(built, 'skeleton.atlas'), 'utf8'), built);
      const poser = spinePoser(posable.data);
      const sampled = sampleAnimation(poser, 'shift', fps, { geometry: true });
      const rest = poser.rest(undefined, sampled.map((f) => f.attachments ?? []));
      const frame = sampled[0];
      const sparse = [0, 2, 3, 5].map((index) => ({ index, time: index / fps, pieces: frame.pieces, attachments: frame.attachments ?? [] }));
      const pair = seamsOf([SEAM_PROBE_PAIRS[2]], rest, sparse, posable.pages)[0];
      faults.push(...seamOwnerFaults(new Map([['sparse', [pair]]])));
      if (JSON.stringify(pair.ghostB.spans.map((s) => s.frames)) !== JSON.stringify([[0, 0], [2, 3], [5, 5]]) || pair.ghostB.worst?.index !== 0) faults.push('sparse: missing spans or first tied maximum');
      for (const frames of [[], sparse.map((f) => ({ ...f, pieces: f.pieces.filter((p) => p.slot !== 'leg_front') }))]) {
        const p = seamsOf([SEAM_PROBE_PAIRS[2]], rest, frames, posable.pages)[0];
        if (p.status !== 'skip' || p.drawn !== 0 || p.ghostA.frames.length !== 0 || p.ghostB.frames.length !== 0) faults.push('empty or absent slot: owner reading is not empty SKIP');
        faults.push(...seamOwnerFaults(new Map([['empty', [p]]])));
      }
    }
    const ok = faults.length === 0;
    say('SE20_OWNER_READINGS_KEEP_EMPTY_SPARSE_AND_TIED_FRAMES', ok, probeDetail(ok, faults, 'indices 0,2,3,5 retain three spans and the first tied maximum; no frames or an absent slot has empty owner readings and SKIP'), 'issue #1555: owners have exactly the same frames/spans/worst contract as gap and ghost');
  }
  {
    const wide = library(built, SEAM_PROBE_PAIRS, { ghostAnyArt: true });
    const wideReverse = library(built, reversedPairs, { ghostAnyArt: true });
    // The band-only strip expectation deliberately does not apply to this existing mutant.
    const faults = [...pre, ...seamOwnerFaults(wide), ...seamOwnerFaults(wideReverse)];
    for (const [set, pairs] of wide) for (const p of pairs) {
      const q = seamPairOf(wideReverse, set, p.b, p.a);
      if (q === undefined || JSON.stringify(p.ghost) !== JSON.stringify(q.ghost) || JSON.stringify(p.ghostA) !== JSON.stringify(q.ghostB) || JSON.stringify(p.ghostB) !== JSON.stringify(q.ghostA)) faults.push(`${set}: ghostAnyArt does not exchange owner readings`);
    }
    if (seamShiftFaults(wide, fps).length === 0) faults.push('ghostAnyArt no longer widens the existing ghost predicate');
    const ok = faults.length === 0;
    say('SE21_GHOST_ANY_ART_PARTITIONS_THE_SAME_WIDENED_PREDICATE', ok, probeDetail(ok, faults, 'the existing ghostAnyArt mutant still widens ghost and both owner readings partition it and exchange on reversal'), 'issue #1555: ownership is counted only after the unchanged ghost predicate, including its existing mutant');
  }

  // SE11–SE16 — each planted wrong reading goes red, by the control that reads it.
  for (const [code, plant, reader, what, skip] of [
    ['SE11_A_SEAM_READ_IN_THE_WORLD_IS_RED', { world: true }, seamClosedFaults, 'SE01', false],
    ['SE12_A_GAP_READ_OUTSIDE_THE_BAND_HULL_IS_RED', { noHull: true }, seamTurnFaults, 'SE02', false],
    ['SE13_A_GAP_BOTH_VIEWS_MUST_FIND_IS_RED', { bothViews: true }, seamApartFaults, 'SE03', false],
    ['SE14_A_GHOST_READ_OFF_ANY_ART_IS_RED', { ghostAnyArt: true }, seamShiftFaults, 'SE04', false],
    ['SE15_A_PAIR_WITH_NO_BAND_READ_AS_CLOSED_IS_RED', { skipAsRead: true }, seamSkipFaults, 'SE05', true],
    ['SE16_A_READING_THAT_NEVER_FIRES_IS_RED', { never: true }, seamTurnFaults, 'SE02', false],
  ] as const) {
    const unplanted = skip ? cleanSkip : clean;
    const cleanFaults = pre.length > 0 ? pre : reader(unplanted, fps);
    const planted = pre.length > 0 ? [] : reader(skip ? library(apartBuilt, [{ a: 'skirt', b: 'leg' }], plant) : library(built, SEAM_PROBE_PAIRS, plant), fps);
    say(
      code,
      cleanFaults.length === 0 && planted.length > 0,
      cleanFaults.length > 0 ? `the unplanted reading is already red: ${cleanFaults[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${what}'s reading found nothing` : `${JSON.stringify(plant)} planted: ${what}'s reading names it — ${planted[0]}; unplanted it reads clean`,
      code === 'SE16_A_READING_THAT_NEVER_FIRES_IS_RED'
        ? 'issue #1456: a definition that never fires cannot pass — the planted control is a positive-rate floor'
        : 'issue #1456: a control nobody has seen fail is not a control — the plausible wrong readings are planted and caught by name',
    );
  }

  // SE62, SE63 — issue #1802: slot names carrying ":" resolve when unique, refuse when ambiguous, and keep one-colon unknown messages unchanged.
  {
    const colonDir = join(work, 'colon_seam');
    mkdirSync(colonDir, { recursive: true });
    const colonRig = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as {
      slots: Array<{ name: string; bone: string; attachment: string }>;
      skins: { default: Record<string, Record<string, unknown>> };
    };
    colonRig.slots = [
      ...colonRig.slots.map((s) => ({ ...s, name: `a:${s.name}` })),
      { name: 'a', bone: 'thigh', attachment: 'leg' },
      { name: 'b:c', bone: 'thigh', attachment: 'leg' },
      { name: 'a:b', bone: 'thigh', attachment: 'leg' },
      { name: 'c', bone: 'thigh', attachment: 'leg' },
    ];
    const oldSkin = colonRig.skins.default;
    colonRig.skins.default = {
      'a:leg': oldSkin.leg,
      'a:skirt': oldSkin.skirt,
      'a:leg_front': oldSkin.leg_front,
      a: oldSkin.leg,
      'b:c': oldSkin.leg,
      'a:b': oldSkin.leg,
      c: oldSkin.leg,
    };
    const colonMotion = JSON.parse(readFileSync(motionPath, 'utf8')) as {
      animations: { swing_behind: { drawOrder: Array<{ offsets?: Array<{ slot: string; offset: number }> }> } };
    };
    if (colonMotion.animations.swing_behind.drawOrder[0]?.offsets?.[0] !== undefined) {
      colonMotion.animations.swing_behind.drawOrder[0].offsets[0].slot = 'a:leg';
    }
    const colonRigPath = join(colonDir, 'colon.rig.json');
    const colonMotionPath = join(colonDir, 'colon.motion.json');
    const colonBuilt = join(colonDir, 'spine');
    writeFileSync(colonRigPath, `${JSON.stringify(colonRig, null, 2)}\n`);
    writeFileSync(colonMotionPath, `${JSON.stringify(colonMotion, null, 2)}\n`);
    const colonBuild = runCli(['build', '--rig', colonRigPath, '--motion', colonMotionPath, '--images', probe.imagesDir, '--out', colonBuilt]);

    const posProbes: string[] = [];
    const issueExample = readSeamPairs('a:x:a:y', ['a:x', 'a:y']);
    if (JSON.stringify(issueExample) !== JSON.stringify([{ a: 'a:x', b: 'a:y' }])) {
      posProbes.push(`readSeamPairs("a:x:a:y", ["a:x", "a:y"]) returned ${JSON.stringify(issueExample)}`);
    }
    if (colonBuild.status !== 0) {
      posProbes.push(`colon seam probe did not build (exit ${String(colonBuild.status)}): ${(colonBuild.stdout + colonBuild.stderr).trim().slice(-300)}`);
    } else {
      const baseTurn = cli.get('turn')?.find((p) => p.a === 'skirt' && p.b === 'leg');
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = join(colonDir, `render_${label}`);
        const run = runCli(['render', '--candidate', colonBuilt, '--animation', 'turn', '--seam', 'a:skirt:a:leg,a:leg_front:a:leg', ...extra, '--max', '64', '--out', out]);
        if (run.status !== 0) {
          posProbes.push(`render (${label}) exited ${String(run.status)}: ${run.stderr.trim().slice(0, 240)}`);
          continue;
        }
        const file = fileOf(out, 'turn');
        const got = file?.pairs.find((p) => p.a === 'a:skirt' && p.b === 'a:leg');
        if (got === undefined || baseTurn === undefined || JSON.stringify(got.gap) !== JSON.stringify(baseTurn.gap) || JSON.stringify(got.opens) !== JSON.stringify(baseTurn.opens)) {
          posProbes.push(`render (${label}) "a:skirt:a:leg" gap reading differs from unprefixed "skirt:leg"`);
        }
      }
    }
    say(
      'SE62_COLON_CARRYING_SLOT_NAMES_RESOLVE_ON_BOTH_POSERS',
      posProbes.length === 0,
      probeDetail(posProbes.length === 0, posProbes, '"a:x:a:y" over [a:x, a:y] resolves, and "a:skirt:a:leg,a:leg_front:a:leg" reads the same gap on "turn" on both posers'),
      'issue #1802: the observation opened on `a:x:a:y` over `<character>:<slot>` names',
    );

    const negProbes: string[] = [];
    const expectSeamErr = (raw: string, slots: readonly string[], exact: string): void => {
      try {
        readSeamPairs(raw, slots);
        negProbes.push(`${JSON.stringify(raw)} resolved instead of throwing`);
      } catch (err) {
        const got = err instanceof SeamError ? err.message : `non-SeamError: ${(err as Error).message}`;
        if (got !== exact) negProbes.push(`${JSON.stringify(raw)} threw ${JSON.stringify(got)}, required ${JSON.stringify(exact)}`);
      }
    };
    expectSeamErr(
      'skirt:nope',
      ['leg', 'skirt', 'leg_front'],
      '--seam: entry 0 names slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]',
    );
    expectSeamErr(
      'nope:leg',
      ['leg', 'skirt', 'leg_front'],
      '--seam: entry 0 names slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]',
    );
    expectSeamErr(
      'a:b:c',
      ['a', 'b:c', 'a:b', 'c'],
      '--seam: entry 0 "a:b:c" is ambiguous — it matches 2 pairs of existing slots ["a" : "b:c", "a:b" : "c"]; a pair entry must have a single ":" split into known slots',
    );
    expectSeamErr(
      'a:x:a:x',
      ['a:x', 'a:y'],
      '--seam: entry 0 pairs slot "a:x" with itself — a seam is between two slots\' drawings',
    );
    expectSeamErr(
      'a:x:a:y,a:y:a:x',
      ['a:x', 'a:y'],
      '--seam: entry 1 names "a:y:a:x" again — entry 0 already reads "a:x:a:y", and the reading is the same both ways',
    );
    if (colonBuild.status === 0) {
      const ambOut = join(colonDir, 'ambiguous_out');
      const ambRun = runCli(['render', '--candidate', colonBuilt, '--animation', 'turn', '--seam', 'a:b:c', '--max', '64', '--out', ambOut]);
      if (ambRun.status !== 2 || !ambRun.stderr.includes('["a" : "b:c", "a:b" : "c"]') || existsSync(ambOut)) {
        negProbes.push(`CLI ambiguous "a:b:c": exit ${String(ambRun.status)}, stderr ${JSON.stringify(ambRun.stderr.trim())}`);
      }
      const missOut = join(colonDir, 'miss_out');
      const missRun = runCli(['render', '--candidate', colonBuilt, '--animation', 'turn', '--seam', 'a:skirt:a:nope', '--max', '64', '--out', missOut]);
      if (missRun.status !== 2 || !missRun.stderr.includes('entry 0 "a:skirt:a:nope" has no ":" where both sides are slots this skeleton has; its slots are [a:leg, a:skirt, a:leg_front, a, b:c, a:b, c]') || existsSync(missOut)) {
        negProbes.push(`CLI unmatched "a:skirt:a:nope": exit ${String(missRun.status)}, stderr ${JSON.stringify(missRun.stderr.trim())}`);
      }
    }
    say(
      'SE63_AMBIGUOUS_AND_UNMATCHED_COLON_ENTRIES_ARE_REFUSED_BY_NAME',
      negProbes.length === 0,
      probeDetail(negProbes.length === 0, negProbes, 'ambiguous "a:b:c" exits 2 naming ["a" : "b:c", "a:b" : "c"] with nothing written; self-pair and symmetric duplicate hold on colon names; one-colon unknown refusal is unchanged'),
      'issue #1802: ambiguous ":" splits are refused naming each reading, and one-colon unknown diagnostics stay byte-identical',
    );
  }

  return bad;
}

export { runSeamSuite };
