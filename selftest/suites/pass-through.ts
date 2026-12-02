import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OVERLAP_PLATE, PASS_PLATE, overlapFixture, passThroughFixture } from '../../fixtures/public.ts';
import { isRenderRunRecord } from '../../src/cli/run_stamp.ts';
import {
  type FrameDraw,
  OVERLAPS_FILE,
  type OverlapPlant,
  type OverlapPlatePlant,
  type OverlapReading,
  type OverlapsFile,
  PLATE_COLOURS,
  type PlateLabel,
  overlapPlateLabelled,
  overlapsFileOf,
  overlapsOf,
  overlapsPlateFile,
  overlapsText,
} from '../../src/overlaps.ts';
import {
  PASS_THROUGH_FILE,
  PASS_THROUGH_RUN,
  type PairReading,
  type PassPair,
  type PassPlant,
  PassThroughError,
  type PassThroughFile,
  passThroughOf,
  readPassPairs,
} from '../../src/passthrough.ts';
import {
  FRAMES_SIDECAR,
  type FramesSidecar,
  PROTOCOL_FPS,
  type Viewport,
  posableFromText,
  sampleAnimation,
  spinePoser,
} from '../../src/render.ts';
import { viewportOfFramesFile } from '../../src/viewportpin.ts';
import { drawText as drawGlyphs } from '../../tools/font5x7.ts';
import { Plate, type RGBA } from '../../tools/plate.ts';
import { PASS_PROBE_DURATIONS, PASS_PROBE_SETS } from '../support/pass-probe-poses.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';

// ---------------------------------------------------------------------------
// pass-through — where a cloth slot drawn over a leg slot passes through it (issue #1413)
// ---------------------------------------------------------------------------


/** The pairs the probe is read with: the planted one, the leg drawn over, the declaration swapped, and the skirt with itself. */
const PASS_PROBE_PAIRS: readonly PassPair[] = [
  { cloth: 'skirt', leg: 'leg' },
  { cloth: 'skirt', leg: 'leg_front' },
  { cloth: 'leg', leg: 'skirt' },
  { cloth: 'skirt', leg: 'skirt' },
];

/**
 * How far either boundary of the leg may move before the derivation below calls
 * a frame's run fragile: a hundredth of a unit, far above the rounding of a
 * region's corners and far below a step.
 */
const PASS_PROBE_EPSILON = 0.01;

/**
 * The longest run on one frame of the probe, derived from `PASS_PLATE` alone —
 * never read off a run. Every plate is drawn one texel to a unit inside its
 * transparent margin, so the skirt's outermost drawn cells have their centres
 * half a unit inside its drawn edges, on every row from its drawn bottom to its
 * drawn top (a rectangle: every row ties, so the corner is the bottom row and
 * every row is read). The hip turns the skirt by θ about its own origin, after
 * scaling its x by `sx` and before shifting it by `tx`; the leg is the drawn
 * rectangle of its plate, which the hip does not move. Each row steps outward
 * from that centre, one unit at a time along the posed outward direction —
 * normalised (world steps) or as the pose carries one setup cell (`cells`) — and
 * counts the steps inside the leg. `grow` moves every edge of the leg outward by
 * that much, which is how the ε design check asks whether a frame's run is
 * fragile.
 */
function passProbeRun(pose: { theta: number; sx: number; tx: number }, cells: boolean, grow = 0): number {
  const { skirt, leg, margin, hipY, thighX } = PASS_PLATE;
  const legBox = [thighX - leg.width / 2 + margin - grow, hipY - leg.height + margin - grow, thighX + leg.width / 2 - margin + grow, hipY - margin + grow];
  const inLeg = (x: number, y: number): boolean => x > legBox[0] && x < legBox[2] && y > legBox[1] && y < legBox[3];
  const c = Math.cos((pose.theta * Math.PI) / 180);
  const s = Math.sin((pose.theta * Math.PI) / 180);
  const turn = (x: number, y: number): [number, number] => [c * x - s * y, s * x + c * y];
  let most = 0;
  for (let row = hipY - skirt.height + margin + 0.5; row < hipY - margin; row++) {
    for (const side of [-1, 1]) {
      const [rx, ry] = turn(pose.sx * side * (skirt.width / 2 - margin - 0.5), row - hipY);
      const origin = [pose.tx + rx, hipY + ry];
      const [dx, dy] = turn(side * pose.sx, 0);
      const length = cells ? 1 : Math.hypot(dx, dy);
      let k = 0;
      while (inLeg(origin[0] + ((k + 1) * dx) / length, origin[1] + ((k + 1) * dy) / length)) k++;
      most = Math.max(most, k);
    }
  }
  return most;
}

/** One set's derived runs, frame by frame, and whether every one survives the leg's edges moving by ε either way. */
function passProbeRuns(set: keyof typeof PASS_PROBE_SETS, fps: number, cells = false): { runs: number[]; fragile: number[] } {
  const runs: number[] = [];
  const fragile: number[] = [];
  for (let i = 0; i <= Math.round(PASS_PROBE_DURATIONS[set] * fps); i++) {
    const pose = PASS_PROBE_SETS[set](i / fps);
    const run = passProbeRun(pose, cells);
    runs.push(run);
    if (passProbeRun(pose, cells, PASS_PROBE_EPSILON) !== run || passProbeRun(pose, cells, -PASS_PROBE_EPSILON) !== run) fragile.push(i);
  }
  return { runs, fragile };
}

/** The frames a derived run list passes on. */
const passingFrames = (runs: readonly number[]): number[] => runs.flatMap((run, i) => (run >= PASS_THROUGH_RUN ? [i] : []));

/** The frames of `swing_behind` the draw-order key puts the leg over the skirt on: from `behind[0]` up to, not including, `behind[1]`. */
function passProbeBehind(fps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= Math.round(PASS_PLATE.duration * fps); i++) if (i / fps >= PASS_PLATE.behind[0] && i / fps < PASS_PLATE.behind[1]) out.push(i);
  return out;
}

type PassReadings = ReadonlyMap<string, readonly PairReading[]>;

const pairOf = (readings: PassReadings, set: string, cloth: string, leg: string): PairReading | undefined =>
  readings.get(set)?.find((p) => p.cloth === cloth && p.leg === leg);

/** PX01's reading: `skirt` over `leg` on `swing` passes on exactly the derived frames, each with its derived run. */
function passBar1Faults(readings: PassReadings, fps: number): string[] {
  const { runs } = passProbeRuns('swing', fps);
  const want = passingFrames(runs);
  const pair = pairOf(readings, 'swing', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt:leg" on "swing"'];
  const faults: string[] = [];
  const got = pair.frames.map((f) => f.index);
  if (JSON.stringify(got) !== JSON.stringify(want)) faults.push(`"skirt:leg" on "swing" passes on [${got.join(', ')}], the probe's numbers put the hem through the leg on [${want.join(', ')}]`);
  for (const f of pair.frames) if (f.cells !== runs[f.index]) faults.push(`"swing" frame ${f.index} reads a run of ${f.cells}, the probe's numbers give ${runs[f.index]}`);
  if (pair.over !== runs.length) faults.push(`"skirt:leg" on "swing" read ${pair.over} frame(s), required all ${runs.length}`);
  return faults;
}

/** PX02's reading: the leg drawn over, the declaration swapped and the draw-order key each read nothing — the declared order, never both. */
function passBar2Faults(readings: PassReadings, fps: number): string[] {
  const faults: string[] = [];
  for (const set of Object.keys(PASS_PROBE_SETS)) {
    const front = pairOf(readings, set, 'skirt', 'leg_front');
    if (front === undefined || front.over !== 0 || front.frames.length !== 0) faults.push(`"skirt:leg_front" on "${set}" reads ${JSON.stringify(front && { over: front.over, frames: front.frames.map((f) => f.index) })} — "leg_front" draws over the skirt, so no frame is read`);
  }
  const swapped = pairOf(readings, 'swing', 'leg', 'skirt');
  if (swapped === undefined || swapped.over !== 0 || swapped.frames.length !== 0) faults.push(`"leg:skirt" on "swing" reads ${JSON.stringify(swapped && { over: swapped.over, frames: swapped.frames.map((f) => f.index) })} — declared "leg" over "skirt", which it never is there`);
  const behind = passProbeBehind(fps);
  const want = passingFrames(passProbeRuns('swing_behind', fps).runs).filter((i) => !behind.includes(i));
  const pair = pairOf(readings, 'swing_behind', 'skirt', 'leg');
  if (pair === undefined) faults.push('no reading of "skirt:leg" on "swing_behind"');
  else {
    const got = pair.frames.map((f) => f.index);
    if (JSON.stringify(got) !== JSON.stringify(want)) faults.push(`"skirt:leg" on "swing_behind" passes on [${got.join(', ')}], required [${want.join(', ')}] — "swing"'s frames less [${behind.join(', ')}], where the leg is drawn over the skirt`);
    const total = Math.round(PASS_PLATE.duration * fps) + 1;
    if (pair.over !== total - behind.length) faults.push(`"skirt:leg" on "swing_behind" read ${pair.over} frame(s), required ${total - behind.length}`);
  }
  return faults;
}

/** PX03's reading: nothing moves on `rest` and it reads 0, the setup pose's clearance, and a slot paired with itself is never read. */
function passBar3Faults(readings: PassReadings, fps: number): string[] {
  const faults: string[] = [];
  const want = passProbeRuns('rest', fps).runs[0];
  const rest = pairOf(readings, 'rest', 'skirt', 'leg');
  if (rest === undefined || rest.frames.length !== 0 || rest.deepest?.cells !== want) faults.push(`"skirt:leg" on "rest" reads ${JSON.stringify(rest && { frames: rest.frames.map((f) => f.index), deepest: rest.deepest?.cells })}, required no frame and a deepest run of ${want}`);
  for (const set of Object.keys(PASS_PROBE_SETS)) {
    const self = pairOf(readings, set, 'skirt', 'skirt');
    if (self === undefined || self.over !== 0 || self.frames.length !== 0) faults.push(`"skirt:skirt" on "${set}" reads ${JSON.stringify(self && { over: self.over, frames: self.frames.length })} — a slot does not draw over itself`);
  }
  return faults;
}

/** PX04's reading: the squashed skirt reads the run its world steps hold, which is below the line, on every frame. */
function passSquashFaults(readings: PassReadings, fps: number): string[] {
  const { runs } = passProbeRuns('squash', fps);
  const pair = pairOf(readings, 'squash', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt:leg" on "squash"'];
  const faults: string[] = [];
  const got = pair.frames.map((f) => f.index);
  const want = passingFrames(runs);
  if (JSON.stringify(got) !== JSON.stringify(want)) faults.push(`"skirt:leg" on "squash" passes on [${got.join(', ')}], the probe's numbers in world steps give [${want.join(', ')}]`);
  if (pair.deepest?.cells !== Math.max(...runs)) faults.push(`"skirt:leg" on "squash" reads a deepest run of ${String(pair.deepest?.cells)}, the probe's numbers in world steps give ${Math.max(...runs)}`);
  return faults;
}

function runPassThroughSuite(): number {
  console.log('\n── pass-through: where a cloth drawn over a leg passes through it (issue #1413) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const fps = PROTOCOL_FPS;
  const probe = passThroughFixture();
  const pre: string[] = [];
  const build = runCli(['build', '--rig', probe.rigPath, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', probe.outDir]);
  if (build.status !== 0) pre.push(`the probe did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  const dir = (name: string): string => join(probe.dir, name);
  const flag = PASS_PROBE_PAIRS.map((p) => `${p.cloth}:${p.leg}`).join(',');
  const render = (name: string, extra: string[]): ReturnType<typeof runCli> | null => (pre.length > 0 ? null : runCli(['render', '--candidate', probe.outDir, '--max', '64', ...extra, '--out', dir(name)]));
  const passed = render('pass', ['--pass-through', flag]);
  const spine = render('spine', ['--pass-through', flag, '--poser', 'spine']);
  const plain = render('plain', []);
  for (const [name, run] of [['--pass-through', passed], ['--pass-through --poser spine', spine], ['plain', plain]] as const) {
    if (run !== null && run.status !== 0) pre.push(`render ${name} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
  }
  const sets = Object.keys(PASS_PROBE_SETS);
  const fileOf = (root: string, set: string): PassThroughFile | null => {
    const path = join(root, set, PASS_THROUGH_FILE);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as PassThroughFile) : null;
  };
  const cli = new Map<string, readonly PairReading[]>();
  if (pre.length === 0) {
    for (const set of sets) {
      const file = fileOf(dir('pass'), set);
      if (file === null) pre.push(`render --pass-through wrote no ${PASS_THROUGH_FILE} for "${set}"`);
      else cli.set(set, file.pairs);
    }
  }
  // The design of the probe, checked before anything is read off it: some frames of `swing` pass and some do not,
  // one does not pass with a run of exactly 1 (what a line read as 0 would name), the squash reads 1 in world steps
  // and more than the line in setup cells, and no derived run moves when the leg's edges move by ε.
  {
    const swing = passProbeRuns('swing', fps);
    const squash = passProbeRuns('squash', fps);
    const squashCells = passProbeRuns('squash', fps, true);
    const passing = passingFrames(swing.runs);
    if (passing.length === 0 || passing.length === swing.runs.length) pre.push(`the probe's numbers pass "swing" on ${passing.length} of ${swing.runs.length} frame(s) — the control needs some frames through and some not`);
    if (!swing.runs.includes(1)) pre.push('no frame of "swing" has a run of exactly 1 — the line moved to 1 would change nothing there');
    if (passingFrames(squash.runs).length !== 0 || passingFrames(squashCells.runs).length !== squashCells.runs.length) {
      pre.push(`the squash reads [${squash.runs.join(', ')}] in world steps and [${squashCells.runs.join(', ')}] in setup cells — it needs every frame below the line in world steps and above it in cells`);
    }
    for (const [set, runs] of [['swing', swing], ['squash', squash], ['squash in cells', squashCells]] as const) {
      if (runs.fragile.length > 0) pre.push(`"${set}" frame(s) [${runs.fragile.join(', ')}] change their run when the leg's edges move by ${PASS_PROBE_EPSILON} — the probe's numbers sit on a boundary`);
    }
  }
  const lines = (passed?.stdout ?? '').split('\n');

  // The library over spine-core's poses of the same build: the reading recomputed, and the mutants planted, off the
  // pieces and the rest table a second poser hands it.
  const library = (plant: PassPlant = {}): Map<string, readonly PairReading[]> => {
    const out = new Map<string, readonly PairReading[]>();
    if (pre.length > 0) return out;
    const posable = posableFromText(readFileSync(join(probe.outDir, 'skeleton.json'), 'utf8'), readFileSync(join(probe.outDir, 'skeleton.atlas'), 'utf8'), probe.outDir);
    const poser = spinePoser(posable.data);
    for (const set of sets) {
      const frames = sampleAnimation(poser, set, fps, { geometry: true });
      const rest = poser.rest(undefined, frames.map((f) => f.attachments ?? []));
      const read = frames.map((f) => ({ index: f.index, time: f.time, pieces: f.pieces, attachments: f.attachments ?? [] }));
      out.set(set, passThroughOf(PASS_PROBE_PAIRS, rest, read, posable.pages, plant));
    }
    return out;
  };
  const clean = library();

  // PX01 — the planted hem is named on exactly the frames the probe's numbers put it through the leg.
  {
    const probes = pre.length > 0 ? [...pre] : passBar1Faults(cli, fps);
    const want = passingFrames(passProbeRuns('swing', fps).runs);
    if (pre.length === 0) {
      const line = lines.find((l) => l.includes('pass     "swing": cloth "skirt" over leg "leg" passes through on'));
      if (line === undefined) probes.push('render --pass-through printed no summary line for "swing" skirt over leg');
      else if (!line.includes(`passes through on ${want.length} of ${Math.round(PASS_PLATE.duration * fps) + 1} frame(s) read [${want[0]}-${want[want.length - 1]}]`)) probes.push(`the line ${JSON.stringify(line.trim())} does not say ${want.length} frame(s) [${want[0]}-${want[want.length - 1]}]`);
      const frameLines = lines.filter((l) => /pass {5}"swing" frame \d+ .*cloth "skirt" over leg "leg"/.test(l));
      if (frameLines.length !== want.length) probes.push(`render --pass-through printed ${frameLines.length} frame line(s) for "swing" skirt over leg, required ${want.length}`);
    }
    const ok = probes.length === 0;
    say(
      'PX01_THE_PLANTED_HEM_IS_NAMED_ON_EXACTLY_THE_FRAMES_IT_IS_THROUGH_THE_LEG',
      ok,
      probeDetail(ok, probes, `"skirt" over "leg" on "swing", posed by the core: frames [${want.join(', ')}] of ${Math.round(PASS_PLATE.duration * fps) + 1} at ${fps} fps, each with the run the probe's numbers give — the hip's angle turning the skirt's drawn side into the leg's drawn rectangle, computed here — and one summary line and one line per frame`),
      'issue #1413 Bar 1: a skirt swinging through a leg is silent on a build that passes everything; the reading is held to frames derived from the keys, not to a run',
    );
  }

  // PX02 — both sides: the leg drawn over, the declaration swapped and the draw-order key each read nothing.
  {
    const probes = pre.length > 0 ? [...pre] : passBar2Faults(cli, fps);
    if (pre.length === 0 && !lines.some((l) => l.includes('cloth "skirt" over leg "leg_front": the cloth draws over the leg on 0 of'))) probes.push('no line says "skirt" draws over "leg_front" on 0 frames');
    const ok = probes.length === 0;
    say(
      'PX02_A_LEG_DRAWN_OVER_THE_CLOTH_IS_NEVER_READ',
      ok,
      probeDetail(ok, probes, `"leg_front", the same plate drawn over the skirt, reads 0 frames on every set; "leg:skirt" reads the declared order — 0 frames, never "skirt:leg" turned round; on "swing_behind" the frames [${passProbeBehind(fps).join(', ')}] a draw-order key puts the leg over the skirt are not read`),
      'issue #1413 Bar 2: a skirt can only pass through a leg it is in front of; a reading of both orders would name the leg crossing the skirt as the skirt crossing the leg',
    );
  }

  // PX03 — the rig at rest reads 0, and a slot paired with itself is never read.
  {
    const probes = pre.length > 0 ? [...pre] : passBar3Faults(cli, fps);
    const ok = probes.length === 0;
    say(
      'PX03_THE_RIG_AT_REST_AND_A_SLOT_WITH_ITSELF_READ_ZERO',
      ok,
      probeDetail(ok, probes, `"rest" reads no frame and a deepest run of ${passProbeRuns('rest', fps).runs[0]} — the leg sits inside the skirt; "skirt:skirt" is read on no frame of any set and says why`),
      'issue #1413 Bar 3: the self-controls at 0 — a reading that fired on the setup pose would be reading the author, not the motion',
    );
  }

  // PX04 — a skirt squashed at a frame reads the run the picture holds, not the run its setup cells would count.
  {
    const probes = pre.length > 0 ? [...pre] : passSquashFaults(cli, fps);
    const ok = probes.length === 0;
    say(
      'PX04_A_SQUASHED_CLOTH_READS_ITS_RUN_IN_WORLD_STEPS',
      ok,
      probeDetail(ok, probes, `"squash" holds the hip at x scale ${PASS_PLATE.squash.scale}, shifted ${PASS_PLATE.squash.shift}: the skirt's side is inside the leg by ${Math.max(...passProbeRuns('squash', fps).runs)} world step(s) — under the line of ${PASS_THROUGH_RUN} — and by ${Math.max(...passProbeRuns('squash', fps, true).runs)} of its setup cells; it reads no frame`),
      'issue #1413: a run counted in setup cells printed a depth in units over a box narrower than that depth on a squashed cloth; the line claims world units, so the run is stepped in them',
    );
  }

  // PX05 — the CLI's file is the library's reading over a second poser's frames.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      for (const set of sets) {
        if (JSON.stringify(clean.get(set)) !== JSON.stringify(cli.get(set))) probes.push(`"${set}": passThroughOf over spine-core's poses is not render --pass-through's ${PASS_THROUGH_FILE}, posed by the core`);
        const spineFile = join(dir('spine'), set, PASS_THROUGH_FILE);
        if (!existsSync(spineFile) || !readFileSync(spineFile).equals(readFileSync(join(dir('pass'), set, PASS_THROUGH_FILE)))) probes.push(`"${set}": render --pass-through --poser spine wrote a ${PASS_THROUGH_FILE} that is not the core's bytes`);
      }
    }
    const ok = probes.length === 0;
    say(
      'PX05_THE_READING_IS_ONE_ON_BOTH_POSERS',
      ok,
      probeDetail(ok, probes, `every set's ${PASS_THROUGH_FILE}: the core's render, --poser spine's render and passThroughOf over spine-core's frames and rest table read the same, byte for byte`),
      'issue #1413: the reading reads render geometry, which both posers draw — two posers reading two answers would be a reading of the poser',
    );
  }

  // PX06 — the flag moves no other byte, and without it nothing is read.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const files = (root: string): string[] => readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort();
      const plainFiles = files(dir('plain'));
      const extra = files(dir('pass')).filter((f) => !plainFiles.includes(f));
      const want = sets.map((s) => `${s}/${PASS_THROUGH_FILE}`).sort();
      if (JSON.stringify(extra) !== JSON.stringify(want)) probes.push(`render --pass-through wrote [${extra.join(', ')}] beyond the plain render's files, required [${want.join(', ')}]`);
      for (const f of plainFiles) if (!readFileSync(join(dir('plain'), f)).equals(readFileSync(join(dir('pass'), f)))) probes.push(`${f} differs between the plain render and render --pass-through`);
      if (/\.\.\s+pass\s/.test(plain?.stdout ?? '') || plainFiles.some((f) => f.endsWith(PASS_THROUGH_FILE))) probes.push('a run without --pass-through printed a pass line or wrote a pass-through file');
    }
    const ok = probes.length === 0;
    say(
      'PX06_THE_FLAG_MOVES_NO_OTHER_BYTE',
      ok,
      probeDetail(ok, probes, `--pass-through adds one ${PASS_THROUGH_FILE} per set and every other file — frames, sheets, frames.json — is the plain render's bytes; without it no file and no line`),
      'issue #1413 Bar 6: no flag, no moved byte',
    );
  }

  // PX07 — a malformed list, an unknown slot, a pair named twice and a subset are refused by name, nothing written.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      let n = 0;
      for (const [value, extra, said] of [
        ['skirt:nope', [], 'names leg slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]'],
        ['skirt', [], 'entry 0 "skirt" has 0 ":"'],
        ['skirt:leg:leg', [], 'entry 0 "skirt:leg:leg" has no ":" where both sides are slots this skeleton has; its slots are [leg, skirt, leg_front]'],
        ['skirt:leg,,skirt:leg_front', [], 'entry 1 is empty'],
        [':leg', [], 'names no cloth slot'],
        ['skirt:leg,skirt:leg', [], 'entry 1 names "skirt:leg" again'],
        ['skirt:leg', ['--hide', 'leg_front'], '--pass-through takes no --hide'],
      ] as const) {
        const out = dir(`refused_${n++}`);
        const run = runCli(['render', '--candidate', probe.outDir, '--pass-through', value, ...extra, '--max', '64', '--out', out]);
        if (run.status !== 2 || !run.stderr.includes(said)) probes.push(`--pass-through ${value} ${extra.join(' ')}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${said}"`);
        if (existsSync(out)) probes.push(`--pass-through ${value} ${extra.join(' ')} was refused and still wrote ${out}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'PX07_A_MALFORMED_OR_UNKNOWN_PAIR_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, 'an unknown slot (with the slots there are), an entry with no ":" or no ":" split into two known slots, an empty entry, an empty name, a pair named twice and --hide beside the flag each exit 2 naming the entry, and write nothing'),
      'issue #1413: a pair the reading cannot read is refused rather than read as 0 — a typo would otherwise print a clean bill for a slot nobody asked about',
    );
  }

  // PX08–PX12 — each planted wrong reading goes red, by the control that reads it.
  for (const [code, plant, reader, what] of [
    ['PX08_A_READING_THAT_IGNORES_DRAW_ORDER_IS_RED', { ignoreDrawOrder: true }, passBar2Faults, 'PX02'],
    ['PX09_A_LINE_READ_AS_ONE_STEP_IS_RED', { run: 1 }, passBar1Faults, 'PX01'],
    ['PX10_A_READING_THAT_NEVER_FIRES_IS_RED', { run: Infinity }, passBar1Faults, 'PX01'],
    ['PX11_ROWS_READ_IN_THE_WORLD_NOT_THE_SETUP_POSE_ARE_RED', { rowsInWorld: true }, passBar1Faults, 'PX01'],
    ['PX12_A_RUN_STEPPED_IN_SETUP_CELLS_IS_RED', { cellSteps: true }, passSquashFaults, 'PX04'],
  ] as const) {
    const cleanFaults = pre.length > 0 ? pre : reader(clean, fps);
    const planted = pre.length > 0 ? [] : reader(library(plant), fps);
    say(
      code,
      cleanFaults.length === 0 && planted.length > 0,
      cleanFaults.length > 0 ? `the unplanted reading is already red: ${cleanFaults[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${what}'s reading found nothing` : `${JSON.stringify(plant)} planted: ${what}'s reading names it — ${planted[0]}; unplanted it reads clean`,
      code === 'PX10_A_READING_THAT_NEVER_FIRES_IS_RED'
        ? 'issue #1413 Bar 5: a definition that never fires cannot pass — the planted control is a positive-rate floor, not an agreement ratio'
        : 'issue #1413: a control nobody has seen fail is not a control — the plausible wrong readings are planted and caught by name',
    );
  }

  // PX13, PX14 — issue #1802: slot names carrying ":" resolve when the ":" split is unique, refuse when ambiguous, and keep one-colon unknown messages unchanged.
  {
    const colonDir = dir('colon_work');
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
    const colonMotion = JSON.parse(readFileSync(probe.motionPath, 'utf8')) as {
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
    if (colonBuild.status !== 0) {
      posProbes.push(`colon probe did not build (exit ${String(colonBuild.status)}): ${(colonBuild.stdout + colonBuild.stderr).trim().slice(-300)}`);
    } else {
      const parsed = readPassPairs('a:skirt:a:leg,a:skirt:a:leg_front', ['a:leg', 'a:skirt', 'a:leg_front']);
      if (JSON.stringify(parsed) !== JSON.stringify([{ cloth: 'a:skirt', leg: 'a:leg' }, { cloth: 'a:skirt', leg: 'a:leg_front' }])) {
        posProbes.push(`readPassPairs returned ${JSON.stringify(parsed)}`);
      }
      const wantFrames = passingFrames(passProbeRuns('swing', fps).runs);
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = join(colonDir, `render_${label}`);
        const run = runCli(['render', '--candidate', colonBuilt, '--animation', 'swing', '--pass-through', 'a:skirt:a:leg,a:skirt:a:leg_front', ...extra, '--max', '64', '--out', out]);
        if (run.status !== 0) {
          posProbes.push(`render (${label}) exited ${String(run.status)}: ${run.stderr.trim().slice(0, 240)}`);
          continue;
        }
        const file = fileOf(out, 'swing');
        const got = file?.pairs.find((p) => p.cloth === 'a:skirt' && p.leg === 'a:leg')?.frames.map((f) => f.index);
        if (JSON.stringify(got) !== JSON.stringify(wantFrames)) {
          posProbes.push(`render (${label}) read frames ${JSON.stringify(got)} for "a:skirt:a:leg", required ${JSON.stringify(wantFrames)}`);
        }
      }
    }
    say(
      'PX13_COLON_CARRYING_SLOT_NAMES_RESOLVE_ON_BOTH_POSERS',
      posProbes.length === 0,
      probeDetail(posProbes.length === 0, posProbes, '"a:skirt:a:leg,a:skirt:a:leg_front" resolves by unique ":" split into known slots and reads the derived swing frames on both posers'),
      'issue #1802: composed builds prefix slot names with "<character>:", so counting colons blocked reading them',
    );

    const negProbes: string[] = [];
    const expectPassErr = (raw: string, slots: readonly string[], exact: string): void => {
      try {
        readPassPairs(raw, slots);
        negProbes.push(`${JSON.stringify(raw)} resolved instead of throwing`);
      } catch (err) {
        const got = err instanceof PassThroughError ? err.message : `non-PassThroughError: ${(err as Error).message}`;
        if (got !== exact) negProbes.push(`${JSON.stringify(raw)} threw ${JSON.stringify(got)}, required ${JSON.stringify(exact)}`);
      }
    };
    expectPassErr(
      'skirt:nope',
      ['leg', 'skirt', 'leg_front'],
      '--pass-through: entry 0 names leg slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]',
    );
    expectPassErr(
      'nope:leg',
      ['leg', 'skirt', 'leg_front'],
      '--pass-through: entry 0 names cloth slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]',
    );
    expectPassErr(
      'a:b:c',
      ['a', 'b:c', 'a:b', 'c'],
      '--pass-through: entry 0 "a:b:c" is ambiguous — it matches 2 pairs of existing slots ["a" : "b:c", "a:b" : "c"]; a pair entry must have a single ":" split into known slots',
    );
    if (colonBuild.status === 0) {
      const ambOut = join(colonDir, 'ambiguous_out');
      const ambRun = runCli(['render', '--candidate', colonBuilt, '--animation', 'swing', '--pass-through', 'a:b:c', '--max', '64', '--out', ambOut]);
      if (ambRun.status !== 2 || !ambRun.stderr.includes('["a" : "b:c", "a:b" : "c"]') || existsSync(ambOut)) {
        negProbes.push(`CLI ambiguous "a:b:c": exit ${String(ambRun.status)}, stderr ${JSON.stringify(ambRun.stderr.trim())}`);
      }
      const missOut = join(colonDir, 'miss_out');
      const missRun = runCli(['render', '--candidate', colonBuilt, '--animation', 'swing', '--pass-through', 'a:skirt:a:nope', '--max', '64', '--out', missOut]);
      if (missRun.status !== 2 || !missRun.stderr.includes('entry 0 "a:skirt:a:nope" has no ":" where both sides are slots this skeleton has; its slots are [a:leg, a:skirt, a:leg_front, a, b:c, a:b, c]') || existsSync(missOut)) {
        negProbes.push(`CLI unmatched "a:skirt:a:nope": exit ${String(missRun.status)}, stderr ${JSON.stringify(missRun.stderr.trim())}`);
      }
    }
    say(
      'PX14_AMBIGUOUS_AND_UNMATCHED_COLON_ENTRIES_ARE_REFUSED_BY_NAME',
      negProbes.length === 0,
      probeDetail(negProbes.length === 0, negProbes, 'ambiguous "a:b:c" exits 2 naming ["a" : "b:c", "a:b" : "c"] with nothing written; unmatched multi-colon entry names the entry and slots; one-colon unknown refusal is unchanged'),
      'issue #1802: an ambiguous ":" split must never guess a pair, and one-colon unknown-name diagnostics stay byte-identical',
    );
  }

  // The overlap reading's controls (issue #1480) run here rather than as a suite of their own: they read the same
  // kind of thing — which slot a frame draws over which — and a suite of their own is dealt round-robin until the shard base is regenerated.
  runOverlapControls(say);

  return bad;
}

// ---------------------------------------------------------------------------
// overlaps — which slot a frame drew over which (issue #1480), run inside the pass-through suite
// ---------------------------------------------------------------------------


/** The overlap probe's sets and the arm's x at a time; every one is `OVERLAP_PLATE`'s numbers alone. */
const OVERLAP_PROBE_SETS = {
  cross: (t: number) => OVERLAP_PLATE.from + ((OVERLAP_PLATE.to - OVERLAP_PLATE.from) * t) / OVERLAP_PLATE.duration,
  cross_behind: (t: number) => OVERLAP_PLATE.from + ((OVERLAP_PLATE.to - OVERLAP_PLATE.from) * t) / OVERLAP_PLATE.duration,
  still: (_t: number) => OVERLAP_PLATE.from,
} as const;
const OVERLAP_PROBE_DURATIONS: Record<keyof typeof OVERLAP_PROBE_SETS, number> = { cross: OVERLAP_PLATE.duration, cross_behind: OVERLAP_PLATE.duration, still: 1 };

/** The probe's render size: big enough that the arm spans a dozen pixels and more. */
const OVERLAP_PROBE_MAX = 160;

/** One frame's derived covered area: the pixel count and box `[x0, y0, x1, y1]` (inclusive), or `null` box when nothing is covered. */
interface OverlapProbeFrame {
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
function overlapProbeFrames(set: keyof typeof OVERLAP_PROBE_SETS, fps: number, viewport: Viewport): OverlapProbeFrame[] {
  const out: OverlapProbeFrame[] = [];
  for (let i = 0; i <= Math.round(OVERLAP_PROBE_DURATIONS[set] * fps); i++) out.push(overlapProbeFrame(viewport, OVERLAP_PROBE_SETS[set](i / fps)));
  return out;
}

/** The line the derived frames say `render --overlaps` prints for one pair, built here rather than by `overlapLine`. */
function overlapProbeLine(set: string, under: string, over: string, frames: readonly OverlapProbeFrame[]): string {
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

type OverlapFiles = ReadonlyMap<string, OverlapsFile>;

/**
 * One crossing set's reading against the derived frames: exactly one moving
 * pair, `under` under `over`, on exactly the derived frames with each frame's
 * derived pixel count and box, the turned-round pair absent, and the two
 * backdrop pairs static.
 */
function overlapCrossFaults(files: OverlapFiles, set: 'cross' | 'cross_behind', under: string, over: string, want: readonly OverlapProbeFrame[]): string[] {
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
function overlapStillFaults(files: OverlapFiles): string[] {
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
function overlapByteFaults(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>, what: string): string[] {
  const faults: string[] = [];
  for (const set of Object.keys(OVERLAP_PROBE_SETS)) if (a.get(set) === undefined || a.get(set) !== b.get(set)) faults.push(`"${set}": ${what}`);
  return faults;
}

/** The files a render wrote under `root`, relative, sorted. */
const overlapTreeFiles = (root: string): string[] => (existsSync(root) ? readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort() : []);

/**
 * OX05's reading: a run without the flag (`plain`) beside one with it
 * (`flagged`): the flagged run adds exactly the overlap files, every other
 * file is the plain run's bytes — `frames.json` once each set's `overlaps`
 * record is taken off — and the plain run wrote no overlap file and printed
 * no overlap line.
 */
function overlapNoFlagFaults(plain: string, plainOut: string, flagged: string, wantExtra: readonly string[]): string[] {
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
function overlapRefusalFaults(runs: ReadonlyArray<{ args: string; status: number | null; stderr: string; said: string; wrote: boolean }>): string[] {
  const faults: string[] = [];
  for (const run of runs) {
    if (run.status !== 2 || !run.stderr.includes(run.said)) faults.push(`${run.args}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${run.said}"`);
    if (run.wrote) faults.push(`${run.args} was refused and still wrote its output directory`);
  }
  return faults;
}

/** The OX controls: `render --overlaps` on the overlap probe, each control with the plant it is seen red under. */
function runOverlapControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const fps = PROTOCOL_FPS;
  const probe = overlapFixture();
  const pre: string[] = [];
  const build = runCli(['build', '--rig', probe.rigPath, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', probe.outDir]);
  if (build.status !== 0) pre.push(`the probe did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  const dir = (name: string): string => join(probe.dir, name);
  const render = (name: string, extra: string[]): ReturnType<typeof runCli> | null => (pre.length > 0 ? null : runCli(['render', '--candidate', probe.outDir, '--max', String(OVERLAP_PROBE_MAX), ...extra, '--out', dir(name)]));
  const flagged = render('overlaps', ['--overlaps']);
  const again = render('again', ['--overlaps']);
  const spine = render('spine', ['--overlaps', '--poser', 'spine']);
  const plain = render('plain', []);
  for (const [name, run] of [['--overlaps', flagged], ['--overlaps again', again], ['--overlaps --poser spine', spine], ['plain', plain]] as const) {
    if (run !== null && run.status !== 0) pre.push(`render ${name} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
  }
  const sets = Object.keys(OVERLAP_PROBE_SETS) as Array<keyof typeof OVERLAP_PROBE_SETS>;
  const texts = (root: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const set of sets) {
      const path = join(root, set, OVERLAPS_FILE);
      if (existsSync(path)) out.set(set, readFileSync(path, 'utf8'));
    }
    return out;
  };
  const cliTexts = pre.length === 0 ? texts(dir('overlaps')) : new Map<string, string>();
  const cli = new Map<string, OverlapsFile>([...cliTexts].map(([set, text]) => [set, JSON.parse(text) as OverlapsFile]));
  if (pre.length === 0) for (const set of sets) if (!cli.has(set)) pre.push(`render --overlaps wrote no ${OVERLAPS_FILE} for "${set}"`);
  const viewport: Viewport | null = pre.length === 0 ? viewportOfFramesFile(JSON.parse(readFileSync(join(dir('overlaps'), FRAMES_SIDECAR), 'utf8')), FRAMES_SIDECAR) : null;
  const want = new Map(sets.map((set) => [set, viewport === null ? [] : overlapProbeFrames(set, fps, viewport)]));
  // The design of the probe, checked before anything is read off it: "cross" covers on some frames and not others,
  // "still" covers on none, and no derived pixel sits on a boundary the rounding of a texel point could move.
  if (viewport !== null) {
    const cross = want.get('cross') ?? [];
    const on = cross.filter((f) => f.px > 0).length;
    if (on === 0 || on === cross.length) pre.push(`the probe's numbers cover on ${on} of ${cross.length} frame(s) of "cross" — the control needs frames with a crossing and frames without`);
    if ((want.get('still') ?? []).some((f) => f.px > 0)) pre.push('the probe\'s numbers cover the body on "still" — the negative control needs the arm clear of it');
    for (const set of sets) {
      const fragile = (want.get(set) ?? []).flatMap((f, i) => (f.fragile > 0 ? [i] : []));
      if (fragile.length > 0) pre.push(`"${set}" frame(s) [${fragile.join(', ')}] have pixels whose drawn state moves when a texel point moves by 1e-4 — the probe's numbers sit on a boundary`);
    }
  }
  const lines = (flagged?.stdout ?? '').split('\n');

  // The library over spine-core's poses of the same build, on the CLI render's grid: the reading recomputed, and the
  // mutants planted, off the pieces a second poser hands it.
  const library = (plant: OverlapPlant = {}): Map<string, string> => {
    const out = new Map<string, string>();
    if (pre.length > 0 || viewport === null) return out;
    const posable = posableFromText(readFileSync(join(probe.outDir, 'skeleton.json'), 'utf8'), readFileSync(join(probe.outDir, 'skeleton.atlas'), 'utf8'), probe.outDir);
    const poser = spinePoser(posable.data);
    for (const set of sets) out.set(set, overlapsText(overlapsFileOf(set, fps, undefined, overlapsOf(sampleAnimation(poser, set, fps), posable.pages, viewport, plant))));
    return out;
  };
  const parsed = (m: ReadonlyMap<string, string>): Map<string, OverlapsFile> => new Map([...m].map(([set, text]) => [set, JSON.parse(text) as OverlapsFile]));
  const crossOf = (files: OverlapFiles): string[] => overlapCrossFaults(files, 'cross', 'body', 'arm', want.get('cross') ?? []);
  const behindOf = (files: OverlapFiles): string[] => overlapCrossFaults(files, 'cross_behind', 'arm', 'body', want.get('cross_behind') ?? []);
  const red = (reader: (files: OverlapFiles) => string[], plant: OverlapPlant): string[] => (pre.length > 0 ? [] : reader(parsed(library(plant))));
  const redLine = (faults: string[], plant: OverlapPlant): string => (faults.length === 0 ? `${JSON.stringify(plant)} planted and the reading found nothing` : `planted ${JSON.stringify(plant)}: ${faults[0]}`);

  // OX01 — the crossing is named on exactly the derived frames, with each frame's derived pixels, and its line.
  {
    const probes = pre.length > 0 ? [...pre] : crossOf(cli);
    const wantLine = pre.length > 0 ? '' : overlapProbeLine('cross', 'body', 'arm', want.get('cross') ?? []);
    if (pre.length === 0) {
      if (!lines.some((l) => l === `  ..    overlap  ${wantLine}`)) probes.push(`render --overlaps printed no line ${JSON.stringify(wantLine)}`);
      const plates = overlapTreeFiles(join(dir('overlaps'), 'cross')).filter((f) => f.startsWith('overlaps-f'));
      const wantPlates = (want.get('cross') ?? []).flatMap((f, i) => (f.px > 0 ? [overlapsPlateFile(i)] : []));
      if (JSON.stringify(plates) !== JSON.stringify(wantPlates)) probes.push(`"cross" has the outline plate(s) [${plates.join(', ')}], required one per covered frame [${wantPlates.join(', ')}]`);
    }
    const planted = [red(crossOf, { reverse: true }), red(crossOf, { anyAlpha: true })];
    const ok = probes.length === 0 && planted.every((p) => p.length > 0);
    say(
      'OX01_A_SLOT_SLID_ACROSS_ANOTHER_IS_NAMED_ON_EXACTLY_THE_FRAMES_IT_COVERS_IT',
      ok,
      probes.length > 0
        ? probeDetail(false, probes, '')
        : planted.some((p) => p.length === 0)
          ? `a plant went unseen: ${redLine(planted[0], { reverse: true })}; ${redLine(planted[1], { anyAlpha: true })}`
          : `${wantLine} — every frame's pixel count and box derived from the probe's numbers and the frame grid, one outline plate per covered frame; red under {"reverse":true} (${planted[0][0]}) and {"anyAlpha":true} (${planted[1][0]})`,
      'issue #1480 Bar 1: an arm crossing a body is silent on a build that passes everything; the reading is held to pixels derived from the keys, not to a reading',
    );
  }

  // OX02 — a draw-order key that puts the arm first names the turned-round pair, with the same frames and pixels.
  {
    const probes = pre.length > 0 ? [...pre] : behindOf(cli);
    const wantLine = pre.length > 0 ? '' : overlapProbeLine('cross_behind', 'arm', 'body', want.get('cross_behind') ?? []);
    if (pre.length === 0 && !lines.some((l) => l === `  ..    overlap  ${wantLine}`)) probes.push(`render --overlaps printed no line ${JSON.stringify(wantLine)}`);
    const planted = red(behindOf, { reverse: true });
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX02_A_DRAW_ORDER_KEY_TURNS_THE_PAIR_ROUND',
      ok,
      probes.length > 0 ? probeDetail(false, probes, '') : planted.length === 0 ? redLine(planted, { reverse: true }) : `${wantLine} — the same slide with a draw-order key putting the arm first; red under {"reverse":true} (${planted[0]})`,
      'issue #1480 Bar 3: the draw-order key is the author\'s remedy, so the reading has to follow it — a reading of the setup order would name the arm in front where the frames hide it',
    );
  }

  // OX03 — the arm held clear prints no OVERLAP line: only the static line, and no plate.
  {
    const probes = pre.length > 0 ? [...pre] : overlapStillFaults(cli);
    if (pre.length === 0) {
      if (lines.some((l) => l.includes('"still": OVERLAP'))) probes.push('render --overlaps printed an OVERLAP line for "still"');
      if (!lines.some((l) => l.startsWith('  ..    overlap  "still": 2 pair(s) cover on every frame'))) probes.push('render --overlaps printed no static line counting 2 pair(s) for "still"');
      const plates = overlapTreeFiles(join(dir('overlaps'), 'still')).filter((f) => f.startsWith('overlaps-f'));
      if (plates.length > 0) probes.push(`"still" has outline plate(s) [${plates.join(', ')}], required none`);
    }
    const planted = red(overlapStillFaults, { noStatic: true });
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX03_NO_CROSSING_PRINTS_NO_OVERLAP_LINE',
      ok,
      probes.length > 0 ? probeDetail(false, probes, '') : planted.length === 0 ? redLine(planted, { noStatic: true }) : `"still" holds the arm clear of the body: no OVERLAP line, no plate, the stage under each read as static layering; red under {"noStatic":true} (${planted[0]})`,
      'issue #1480 Bar 3: the positive control with no crossing prints nothing — a reading that printed every layered pair would bury the one that moved',
    );
  }

  // OX04 — two renders, and the two posers, write one byte sequence; and the library reads what the CLI wrote.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      probes.push(...overlapByteFaults(cliTexts, texts(dir('again')), `a second render --overlaps wrote another ${OVERLAPS_FILE}`));
      probes.push(...overlapByteFaults(cliTexts, texts(dir('spine')), `render --overlaps --poser spine wrote a ${OVERLAPS_FILE} that is not the core's bytes`));
      probes.push(...overlapByteFaults(cliTexts, library(), `overlapsOf over spine-core's poses is not render --overlaps's ${OVERLAPS_FILE}`));
      for (const set of sets) {
        for (const f of overlapTreeFiles(join(dir('overlaps'), set)).filter((p) => p.startsWith('overlaps-f'))) {
          for (const other of ['again', 'spine']) {
            const path = join(dir(other), set, f);
            if (!existsSync(path) || !readFileSync(path).equals(readFileSync(join(dir('overlaps'), set, f)))) probes.push(`"${set}" ${f} is not the same bytes in the ${other} render`);
          }
        }
      }
    }
    const planted = pre.length > 0 ? [] : overlapByteFaults(cliTexts, library({ reverse: true }), 'differs');
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX04_THE_READING_IS_ONE_BYTE_SEQUENCE_ACROSS_RUNS_AND_POSERS',
      ok,
      probes.length > 0 ? probeDetail(false, probes, '') : planted.length === 0 ? 'a reversed reading compared equal' : `every set's ${OVERLAPS_FILE} and outline plates: two core renders, --poser spine and overlapsOf over spine-core's frames read the same bytes; a reading planted {"reverse":true} is told apart (${planted[0]})`,
      'issue #1480 Bar 2 and Bar 4: A18-grade determinism, and one reading on both posers — two posers reading two answers would be a reading of the poser',
    );
  }

  // OX05 — without the flag nothing changes: no file, no line, every other byte the plain render's.
  {
    const probes = [...pre];
    const wantExtra =
      pre.length > 0 ? [] : sets.flatMap((set) => [join(set, OVERLAPS_FILE), ...(want.get(set) ?? []).flatMap((f, i) => (f.px > 0 ? [join(set, overlapsPlateFile(i))] : []))]);
    if (pre.length === 0) probes.push(...overlapNoFlagFaults(dir('plain'), plain?.stdout ?? '', dir('overlaps'), wantExtra));
    // Planted: the flagged run read as the run without the flag — it wrote the files and printed the lines.
    const planted = pre.length > 0 ? [] : overlapNoFlagFaults(dir('overlaps'), flagged?.stdout ?? '', dir('plain'), []);
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX05_THE_FLAG_MOVES_NO_OTHER_BYTE',
      ok,
      probes.length > 0 ? probeDetail(false, probes, '') : planted.length === 0 ? 'the flagged run read as the plain one found nothing' : `--overlaps adds one ${OVERLAPS_FILE} per set and its outline plates; every frame, sheet and frames.json (less each set's "overlaps" record) is the plain render's bytes; without it no file and no line — the flagged run read as unflagged is red (${planted[0]})`,
      'issue #1480: with no --overlaps nothing changes',
    );
  }

  // OX06 — a subset beside the flag is refused by name, nothing written.
  {
    const probes = [...pre];
    const attempt = (args: string[], said: string, n: number): { args: string; status: number | null; stderr: string; said: string; wrote: boolean } => {
      const out = dir(`overlaps_refused_${n}`);
      const run = runCli(['render', '--candidate', probe.outDir, ...args, '--max', '64', '--out', out]);
      return { args: args.join(' '), status: run.status, stderr: run.stderr, said, wrote: existsSync(out) };
    };
    if (pre.length === 0) {
      probes.push(
        ...overlapRefusalFaults([
          attempt(['--overlaps', '--hide', 'arm'], '--overlaps takes no --hide', 0),
          attempt(['--overlaps', '--slot', 'arm,body'], '--overlaps takes no --slot', 1),
        ]),
      );
    }
    // Planted: the same reader over a command that is not refused — the subset without the flag.
    const planted = pre.length > 0 ? [] : overlapRefusalFaults([attempt(['--hide', 'arm'], '--overlaps takes no --hide', 2)]);
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX06_A_SUBSET_BESIDE_THE_FLAG_IS_REFUSED_BY_NAME',
      ok,
      probes.length > 0 ? probeDetail(false, probes, '') : planted.length === 0 ? 'a command that is not refused read as refused' : `--overlaps with --hide and with --slot each exit 2 naming the flag, and write nothing; the reader is red on --hide without the flag (${planted[0]})`,
      'issue #1480: a subset of the drawn slots drops the pairs the slots left out are in, so a reading beside one would describe part of the rig',
    );
  }

  // OX07 — two slots whose contours touch, tops level, get disjoint label boxes, read off the writer's own list.
  {
    const slots = ['arm_b', 'torso'];
    const { reading, viewport: vp } = overlapLabelReading(64, 48, [
      { slot: 'arm_b', rect: [4, 10, 16, 25] },
      { slot: 'torso', rect: [16, 10, 30, 30] },
    ]);
    const labelsOf = (plant: OverlapPlatePlant): PlateLabel[] => overlapPlateLabelled(reading, 0, slots, vp, plant)?.labels ?? [];
    const placed = labelsOf({});
    const probes = overlapLabelBoxFaults(placed, vp.width, vp.height, slots);
    const planted = overlapLabelBoxFaults(labelsOf({ atTop: true }), vp.width, vp.height, slots);
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX07_A_CLOSE_PAIR_GETS_LABELS_THAT_DO_NOT_MEET',
      ok,
      probes.length > 0
        ? probeDetail(false, probes, '')
        : planted.length === 0
          ? 'placement planted off {"atTop":true} and the boxes still read disjoint — the pair does not crowd'
          : `"arm_b" and "torso" touch at x 16 with level tops: the writer's boxes ${placed.map((l) => `"${l.name}" ${JSON.stringify(l.box)}`).join(', ')} are disjoint and inside the plate; red under {"atTop":true} (${planted[0]})`,
      'issue #1484 Bar 1 and Bar 3: labels crowded where contours meet, and a plate the agent cannot read is noise; the bar is the writer\'s boxes, not an eye',
    );
  }

  // OX08 — a label spells the slot's name in the case it is given, glyph for glyph, and the font has lowercase of its own.
  {
    const slots = ['arm_b', 'torso'];
    const { reading, viewport: vp } = overlapLabelReading(96, 48, [
      { slot: 'arm_b', rect: [4, 16, 20, 40] },
      { slot: 'torso', rect: [56, 16, 80, 40] },
    ]);
    const colours = slots.map((_, i) => PLATE_COLOURS[i % PLATE_COLOURS.length]);
    const read = (plant: OverlapPlatePlant, draw: typeof drawGlyphs = drawGlyphs): string[] => {
      const out = overlapPlateLabelled(reading, 0, slots, vp, plant);
      return out === null ? ['the writer drew no plate'] : overlapLabelCaseFaults(out.plate, out.labels, slots, colours, draw);
    };
    const probes = read({});
    const plantedPlate = read({ upper: true });
    const plantedFont = read({}, (text, x, y, scale, plot) => drawGlyphs(text.toUpperCase(), x, y, scale, plot));
    const ok = probes.length === 0 && plantedPlate.length > 0 && plantedFont.some((f) => f.startsWith('the font draws'));
    say(
      'OX08_A_LABEL_SPELLS_THE_SLOT_NAME_IN_ITS_OWN_CASE',
      ok,
      probes.length > 0
        ? probeDetail(false, probes, '')
        : !ok
          ? `a plant went unseen: {"upper":true} ${plantedPlate[0] ?? 'found nothing'}; the font read through an upper-casing map ${plantedFont.find((f) => f.startsWith('the font draws')) ?? 'found nothing'}`
          : `"arm_b" and "torso" print as given, every pixel of each box the font's own; a–z each a glyph of its own; red under {"upper":true} (${plantedPlate[0]}) and under an upper-casing font (${plantedFont.find((f) => f.startsWith('the font draws'))})`,
      'issue #1484 Bar 1: the lines print arm_b and the plate printed ARM_B — the picture has to spell what the line says',
    );
  }

  // OX09 — a label every contour candidate of which is taken goes to the nearest free spot on a leader line; with no spot left it says so.
  {
    const slots = ['torso', 'arm'];
    const rects = (h: number): Array<{ slot: string; rect: [number, number, number, number] }> => [
      { slot: 'torso', rect: [0, 4, 29, h - 1] },
      { slot: 'arm', rect: [14, 4, 14, 4] },
    ];
    const roomy = overlapLabelReading(30, 16, rects(16));
    const cramped = overlapLabelReading(30, 12, rects(12));
    const read = (plant: OverlapPlatePlant): string[] => {
      const faults: string[] = [];
      const a = overlapPlateLabelled(roomy.reading, 0, slots, roomy.viewport, plant)?.labels ?? [];
      faults.push(...overlapLabelBoxFaults(a, 30, 16, slots).map((f) => `30x16: ${f}`));
      if (a[1] !== undefined && !a[1].leader) faults.push(`30x16: "arm" sits at ${JSON.stringify(a[1].box)} with no leader line — every candidate along its one-pixel contour crowds "torso"`);
      const b = overlapPlateLabelled(cramped.reading, 0, slots, cramped.viewport, plant)?.labels ?? [];
      if (b.length === 2 && labelBoxesMeet(b[0].box, b[1].box) && !b[1].crowded) faults.push(`30x12: "arm" ${JSON.stringify(b[1].box)} meets "torso" ${JSON.stringify(b[0].box)} and is not marked crowded`);
      if (b.length !== 2) faults.push(`30x12: the writer placed ${b.length} label(s), required 2`);
      return faults;
    };
    const probes = read({});
    const planted = read({ atTop: true });
    const ok = probes.length === 0 && planted.length > 0;
    say(
      'OX09_A_LABEL_WITH_NO_FREE_CANDIDATE_TAKES_A_LEADER_LINE_OR_SAYS_IT_IS_CROWDED',
      ok,
      probes.length > 0
        ? probeDetail(false, probes, '')
        : planted.length === 0
          ? 'placement planted off {"atTop":true} and the reader found nothing'
          : `a one-pixel "arm" inside "torso" on a 30x16 plate takes a leader line to a box clear of "torso"'s; on 30x12, with no free spot, its label is marked crowded; red under {"atTop":true} (${planted[0]})`,
      'issue #1484: the leader line is the rule\'s last resort, so it is held to a frame where nothing else fits — and a plate too small for its labels says so rather than overprinting in silence',
    );
  }
}


/**
 * A hand-made frame for the plate's label controls: slots as inclusive pixel
 * rectangles `[x0, y0, x1, y1]`, drawn in the order given, on a `width` ×
 * `height` plate — a reading with no poser, so the label rule is read on
 * contours whose every pixel is known.
 */
function overlapLabelReading(width: number, height: number, rects: ReadonlyArray<{ slot: string; rect: [number, number, number, number] }>): { reading: OverlapReading; viewport: Viewport } {
  const lists: Array<number[] | null> = new Array<number[] | null>(width * height).fill(null);
  rects.forEach(({ rect: [x0, y0, x1, y1] }, id) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const at = y * width + x;
        lists[at] = [...(lists[at] ?? []), id];
      }
    }
  });
  const draw: FrameDraw = { slots: rects.map((r) => r.slot), lists };
  return { reading: { frames: [], pairs: [], plated: new Map([[0, draw]]) }, viewport: { minX: 0, minY: 0, maxX: width, maxY: height, scale: 1, width, height } };
}

/** Whether two inclusive boxes `[x0, y0, x1, y1]` share a pixel. */
const labelBoxesMeet = (a: readonly number[], b: readonly number[]): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** OX07's reading: every pair of label boxes the writer returned is disjoint, every box inside the plate, none marked crowded, one per slot. */
function overlapLabelBoxFaults(labels: readonly PlateLabel[], width: number, height: number, slots: readonly string[]): string[] {
  const faults: string[] = [];
  if (JSON.stringify(labels.map((l) => l.name)) !== JSON.stringify(slots)) faults.push(`the writer placed labels [${labels.map((l) => l.name).join(', ')}], required one per slot [${slots.join(', ')}]`);
  for (let i = 0; i < labels.length; i++) {
    const [x0, y0, x1, y1] = labels[i].box;
    if (x0 < 0 || y0 < 0 || x1 >= width || y1 >= height) faults.push(`"${labels[i].name}"'s box ${JSON.stringify(labels[i].box)} leaves the ${width}x${height} plate`);
    if (labels[i].crowded) faults.push(`"${labels[i].name}" is marked crowded`);
    for (let j = i + 1; j < labels.length; j++) if (labelBoxesMeet(labels[i].box, labels[j].box)) faults.push(`"${labels[i].name}" ${JSON.stringify(labels[i].box)} and "${labels[j].name}" ${JSON.stringify(labels[j].box)} intersect`);
  }
  return faults;
}

/** The pixels `text` lights at (x0, y0) through `draw`, as `x,y` keys. */
function glyphPixels(text: string, x0: number, y0: number, draw: typeof drawGlyphs = drawGlyphs): Set<string> {
  const lit = new Set<string>();
  draw(text, x0, y0, 1, (x, y) => lit.add(`${x},${y}`));
  return lit;
}

/**
 * OX08's reading: each label is the slot's name as given, and the plate's ink
 * of the label's colour inside its box is exactly the pixels that name lights
 * in the font there (the labels sit on the white background, clear of every
 * contour, so no other ink is in the box); and the font itself draws every
 * lowercase letter as a glyph of its own — not the capital's, not the
 * unknown-character block.
 */
function overlapLabelCaseFaults(plate: Plate, labels: readonly PlateLabel[], slots: readonly string[], colours: readonly RGBA[], draw: typeof drawGlyphs = drawGlyphs): string[] {
  const faults: string[] = [];
  labels.forEach((label, i) => {
    if (label.name !== slots[i]) faults.push(`label ${i} reads ${JSON.stringify(label.name)}, the slot is ${JSON.stringify(slots[i])}`);
    const want = glyphPixels(slots[i], label.box[0], label.box[1]);
    const colour = colours[i].join();
    let wrong = 0;
    for (let y = label.box[1]; y <= label.box[3]; y++) for (let x = label.box[0]; x <= label.box[2]; x++) if ((plate.get(x, y).join() === colour) !== want.has(`${x},${y}`)) wrong++;
    if (wrong > 0) faults.push(`"${slots[i]}"'s box ${JSON.stringify(label.box)} has ${wrong} pixel(s) whose ink is not the font's "${slots[i]}" there`);
  });
  const block = [...glyphPixels('\u0001', 0, 0, draw)].sort().join(' ');
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    const lower = [...glyphPixels(letter, 0, 0, draw)].sort().join(' ');
    if (lower === [...glyphPixels(letter.toUpperCase(), 0, 0, draw)].sort().join(' ')) faults.push(`the font draws "${letter}" as "${letter.toUpperCase()}"`);
    else if (lower === block) faults.push(`the font draws "${letter}" as the unknown-character block`);
  }
  return faults;
}

export { runPassThroughSuite };
