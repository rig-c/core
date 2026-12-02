import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type AngleFrame,
  type AnglePlant,
  AngleRangeError,
  type AngleRangeReading,
  type BonePair,
  angleRangesOf,
  readBonePairs,
} from '../../src/anglerange.ts';
import { isRenderRunRecord } from '../../src/cli/run_stamp.ts';
import { type BoneSnapshot, PROTOCOL_FPS, posableFromText, sampleAnimation, spinePoser } from '../../src/render.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { SPINE_PI_RELATIVE } from '../support/spine-pi-tolerance.ts';
import { writeProbeRig } from '../support/probe-rig.ts';

// ---------------------------------------------------------------------------
// angle-range — how far one bone turns against another (issue #1414)
// ---------------------------------------------------------------------------


/**
 * The angle probe's chosen numbers. `base` swings in the world, `link` hangs off
 * its tip and is keyed against it, `tail` hangs off the same tip and is moved by
 * a physics constraint alone, and `vane`, off the root, answers the wind (for the
 * geometry file's `environment` key). Every key falls on the protocol grid, so
 * the keyed range is reached on a frame.
 */
const ANGLE_PROBE = {
  base: { length: 40, turn: [[0, 0], [0.5, 40], [1, -25], [2, 0]] },
  link: { x: 40, length: 30, turn: [[0, 0], [0.5, 35], [1, -20], [1.5, 10], [2, 0]], spin: 200 },
  turnDuration: 2,
  spinDuration: 1,
  inertia: { low: 0.2, high: 0.8 },
} as const;

/** The probe rig and motion with the tail's `inertia`, built; the build directory, or why it is not there. */
function buildAngleProbe(inertia: number): { outDir: string; work: string; built: string[] } {
  const { base, link } = ANGLE_PROBE;
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'base', parent: 'root', x: 0, y: 0, length: base.length },
      { name: 'link', parent: 'base', x: link.x, y: 0, length: link.length },
      { name: 'tail', parent: 'base', x: link.x, y: 0, length: link.length },
      { name: 'vane', parent: 'root', x: -40, y: 0, length: 20 },
    ],
    slots: [
      { name: 'base', bone: 'base', attachment: 'block' },
      { name: 'link', bone: 'link', attachment: 'block' },
      { name: 'tail', bone: 'tail', attachment: 'marker' },
      { name: 'vane', bone: 'vane', attachment: 'marker' },
    ],
    skins: {
      default: {
        base: { block: { image: 'block.png' } },
        link: { block: { image: 'block.png' } },
        tail: { marker: { image: 'marker.png' } },
        vane: { marker: { image: 'marker.png' } },
      },
    },
  });
  const keys = (pairs: ReadonlyArray<readonly [number, number]>): Array<{ t: number; v: number[] }> => pairs.map(([t, v]) => ({ t, v: [v] }));
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify(
      {
        spec: 'rigc-motion/1',
        archetype: 'static_probe',
        cut: 'static_probe',
        easings: {},
        physics: {
          tail_swing: { bone: 'tail', rotate: 1, inertia, strength: 60, damping: 0.85, mass: 1, mix: 1 },
          vane_swing: { bone: 'vane', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, mass: 1, mix: 1, wind: 1 },
        },
        animations: {
          turn: {
            duration: ANGLE_PROBE.turnDuration,
            loop: false,
            tracks: [
              { bone: 'base', property: 'rotate', keys: keys(base.turn) },
              { bone: 'link', property: 'rotate', keys: keys(link.turn) },
            ],
          },
          spin: { duration: ANGLE_PROBE.spinDuration, loop: false, tracks: [{ bone: 'link', property: 'rotate', keys: keys([[0, 0], [ANGLE_PROBE.spinDuration, link.spin]]) }] },
        },
      },
      null,
      2,
    )}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the angle probe (inertia ${inertia}) did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/** A keyed track's lowest and highest value and the frame each is first reached on at `fps` — from the keys alone (linear between them). */
function keyedExtremes(pairs: ReadonlyArray<readonly [number, number]>, fps: number): { low: [number, number]; high: [number, number] } {
  let low: [number, number] = [pairs[0][1], Math.round(pairs[0][0] * fps)];
  let high: [number, number] = [...low];
  for (const [t, v] of pairs) {
    if (v < low[0]) low = [v, Math.round(t * fps)];
    if (v > high[0]) high = [v, Math.round(t * fps)];
  }
  return { low, high };
}

/** The line `render --angle-range` must print for a keyed pair, written out here from the keys — the format and the numbers both. */
function keyedAngleLine(set: string, bone: string, against: string, pairs: ReadonlyArray<readonly [number, number]>, duration: number, fps: number): string {
  const { low, high } = keyedExtremes(pairs, fps);
  return (
    `"${set}": bone "${bone}" against "${against}" ranges ${low[0].toFixed(4)}° to ${high[0].toFixed(4)}° (a span of ${(high[0] - low[0]).toFixed(4)}°) ` +
    `over ${Math.round(duration * fps) + 1} frame(s) at ${fps} fps; lowest at frame ${low[1]} (t=${(low[1] / fps).toFixed(4)}s), highest at frame ${high[1]} (t=${(high[1] / fps).toFixed(4)}s)`
  );
}

/** AR01's reading: `link` against `base` on `turn`, and on `spin` past half a turn, is the keyed range — numbers within spine-core's π (`SPINE_PI_RELATIVE`) and frames exactly. */
function angleKeyedFaults(readings: ReadonlyMap<string, readonly AngleRangeReading[]>, fps: number): string[] {
  const faults: string[] = [];
  const { link, turnDuration, spinDuration } = ANGLE_PROBE;
  for (const [set, pairs, duration] of [['turn', link.turn, turnDuration], ['spin', [[0, 0], [spinDuration, link.spin]], spinDuration]] as const) {
    const r = readings.get(set)?.find((p) => p.bone === 'link' && p.relativeTo === 'base');
    if (r === undefined) {
      faults.push(`no reading of "link:base" on "${set}"`);
      continue;
    }
    const { low, high } = keyedExtremes(pairs, fps);
    if (Math.abs(r.low.degrees - low[0]) > SPINE_PI_RELATIVE * Math.max(1, Math.abs(low[0])) || r.low.index !== low[1]) faults.push(`"${set}" "link:base" reads its lowest ${r.low.degrees}° at frame ${r.low.index}, the keys give ${low[0]}° at frame ${low[1]}`);
    if (Math.abs(r.high.degrees - high[0]) > SPINE_PI_RELATIVE * Math.max(1, Math.abs(high[0])) || r.high.index !== high[1]) faults.push(`"${set}" "link:base" reads its highest ${r.high.degrees}° at frame ${r.high.index}, the keys give ${high[0]}° at frame ${high[1]}`);
    if (r.frames !== Math.round(duration * fps) + 1) faults.push(`"${set}" "link:base" read ${r.frames} frame(s), required ${Math.round(duration * fps) + 1}`);
  }
  return faults;
}

/** AR02's reading: the physics link reads a range on both builds, the inertia moves it, and the keyed link does not move with it. */
function angleInertiaFaults(low: ReadonlyMap<string, readonly AngleRangeReading[]>, high: ReadonlyMap<string, readonly AngleRangeReading[]>): string[] {
  const faults: string[] = [];
  const span = (r: AngleRangeReading | undefined): number | null => (r === undefined ? null : r.high.degrees - r.low.degrees);
  const pick = (m: ReadonlyMap<string, readonly AngleRangeReading[]>, bone: string): AngleRangeReading | undefined => m.get('turn')?.find((p) => p.bone === bone && p.relativeTo === 'base');
  const [lowTail, highTail] = [span(pick(low, 'tail')), span(pick(high, 'tail'))];
  if (lowTail === null || highTail === null) return ['no reading of "tail:base" on "turn" on one of the two builds'];
  // At the printed precision: a range the line cannot show is not a range, and a move it cannot show is not a move.
  if (lowTail.toFixed(4) === '0.0000' || highTail.toFixed(4) === '0.0000') faults.push(`"tail:base" spans ${lowTail.toFixed(4)}° at inertia ${ANGLE_PROBE.inertia.low} and ${highTail.toFixed(4)}° at ${ANGLE_PROBE.inertia.high} — a physics link the base swings reads no range`);
  if (lowTail.toFixed(4) === highTail.toFixed(4)) faults.push(`"tail:base" spans ${lowTail.toFixed(4)}° at both inertias — the reading does not move with the value it is read to scale`);
  if (JSON.stringify(pick(low, 'link')) !== JSON.stringify(pick(high, 'link'))) faults.push('"link:base", keyed and on no physics constraint, reads differently on the two builds');
  return faults;
}

function runAngleRangeSuite(): number {
  console.log('\n── angle-range: how far one bone turns against another, per animation (issue #1414) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const fps = PROTOCOL_FPS;
  const lowProbe = buildAngleProbe(ANGLE_PROBE.inertia.low);
  const highProbe = buildAngleProbe(ANGLE_PROBE.inertia.high);
  const pre = [...lowProbe.built, ...highProbe.built];
  const pairs: BonePair[] = [{ bone: 'link', relativeTo: 'base' }, { bone: 'tail', relativeTo: 'base' }];
  const flag = pairs.map((p) => `${p.bone}:${p.relativeTo}`).join(',');
  const render = (outDir: string, out: string, extra: string[]): ReturnType<typeof runCli> | null => (pre.length > 0 ? null : runCli(['render', '--candidate', outDir, '--max', '64', ...extra, '--out', out]));
  const lowRun = render(lowProbe.outDir, join(lowProbe.work, 'r_angle'), ['--angle-range', flag]);
  const lowSpine = render(lowProbe.outDir, join(lowProbe.work, 'r_spine'), ['--angle-range', flag, '--poser', 'spine']);
  const lowPlain = render(lowProbe.outDir, join(lowProbe.work, 'r_plain'), []);
  const highRun = render(highProbe.outDir, join(highProbe.work, 'r_angle'), ['--angle-range', flag]);
  for (const [name, run] of [['low', lowRun], ['low --poser spine', lowSpine], ['low plain', lowPlain], ['high', highRun]] as const) {
    if (pre.length === 0 && (run === null || run.status !== 0)) pre.push(`render ${name} exited ${String(run?.status)}: ${(run?.stderr ?? '').trim().slice(0, 300)}`);
  }
  // The design of the probe: every key time is a frame of the grid, so the keyed extremes are on frames; and the spin
  // turns past half a turn, so a reading that does not follow its angle from frame to frame would read it otherwise.
  for (const [t] of [...ANGLE_PROBE.link.turn, ...ANGLE_PROBE.base.turn]) if (!Number.isInteger(t * fps)) pre.push(`key time ${t} is not a frame at ${fps} fps`);
  if (ANGLE_PROBE.link.spin <= 180) pre.push(`the spin turns ${ANGLE_PROBE.link.spin}° — the follow control needs more than half a turn`);
  if ((ANGLE_PROBE.link.spin / (ANGLE_PROBE.spinDuration * fps)) >= 180) pre.push('the spin turns half a turn or more between two frames, which no following can read');

  /** The reading over spine-core's poses of a build, per set, planted. */
  const library = (outDir: string, plant: AnglePlant = {}): Map<string, AngleRangeReading[]> => {
    const out = new Map<string, AngleRangeReading[]>();
    if (pre.length > 0) return out;
    const posable = posableFromText(readFileSync(join(outDir, 'skeleton.json'), 'utf8'), readFileSync(join(outDir, 'skeleton.atlas'), 'utf8'), outDir);
    const poser = spinePoser(posable.data);
    for (const set of ['turn', 'spin']) {
      const frames: AngleFrame[] = sampleAnimation(poser, set, fps, { bones: true }).map((f) => ({ index: f.index, time: f.time, bones: f.bones ?? [] }));
      out.set(set, angleRangesOf(pairs, frames, JSON.stringify(set), plant));
    }
    return out;
  };
  const clean = library(lowProbe.outDir);
  const lines = (run: ReturnType<typeof runCli> | null): string[] => (run?.stdout ?? '').split('\n').filter((l) => /\.\.\s+angle\s/.test(l)).map((l) => l.replace(/^\s*\.\.\s+angle\s+/, ''));

  // AR01 — Bar 3a: the keyed relative rotation reads the keyed range, exactly, printed and computed.
  {
    const probes = pre.length > 0 ? [...pre] : angleKeyedFaults(clean, fps);
    if (pre.length === 0) {
      const { link, turnDuration, spinDuration } = ANGLE_PROBE;
      for (const want of [keyedAngleLine('turn', 'link', 'base', link.turn, turnDuration, fps), keyedAngleLine('spin', 'link', 'base', [[0, 0], [spinDuration, link.spin]], spinDuration, fps)]) {
        if (!lines(lowRun).includes(want)) probes.push(`render --angle-range printed no line ${JSON.stringify(want)}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'AR01_A_KEYED_RELATIVE_ROTATION_READS_THE_KEYED_RANGE',
      ok,
      probeDetail(ok, probes, `"link" keyed against "base" while "base" itself swings ${ANGLE_PROBE.base.turn.map(([, v]) => v).join(' → ')}°: on "turn" the line prints the keys' ${keyedExtremes(ANGLE_PROBE.link.turn, fps).low[0]}° to ${keyedExtremes(ANGLE_PROBE.link.turn, fps).high[0]}° on the keys' frames, and on "spin" 0° to ${ANGLE_PROBE.link.spin}° — the line written out here from the keys, and the reading over spine-core's poses within ${SPINE_PI_RELATIVE} of them relative, the error of spine-core's own π`),
      'issue #1414 Bar 3a: a reading is held to a range the keys state, not to a run of itself',
    );
  }

  // AR02 — Bar 3b: a physics link reads a range, and the inertia moves it.
  const highClean = library(highProbe.outDir);
  {
    const probes = pre.length > 0 ? [...pre] : angleInertiaFaults(clean, highClean);
    const tail = (m: ReadonlyMap<string, readonly AngleRangeReading[]>): string => {
      const r = m.get('turn')?.find((p) => p.bone === 'tail');
      return r === undefined ? '?' : `${r.low.degrees.toFixed(4)}° to ${r.high.degrees.toFixed(4)}° (span ${(r.high.degrees - r.low.degrees).toFixed(4)}°)`;
    };
    if (pre.length === 0) {
      const cliTail = (run: ReturnType<typeof runCli> | null): string | undefined => lines(run).find((l) => l.startsWith('"turn": bone "tail" against "base"'));
      if (cliTail(lowRun) === undefined || cliTail(lowRun) === cliTail(highRun)) probes.push(`the CLI's "tail:base" line is ${JSON.stringify(cliTail(lowRun))} at both inertias`);
    }
    const ok = probes.length === 0;
    say(
      'AR02_A_PHYSICS_LINK_READS_A_RANGE_THE_INERTIA_MOVES',
      ok,
      probeDetail(ok, probes, `"tail", moved by its physics constraint alone, against "base" on "turn": ${tail(clean)} at inertia ${ANGLE_PROBE.inertia.low}, ${tail(highClean)} at ${ANGLE_PROBE.inertia.high}; the keyed "link" reads the same on both builds`),
      'issue #1414 Bar 3b: the reading exists to give a physics value a scale, so a change of the value has to show as a change of the range — and only on the link it drives',
    );
  }

  // AR03 — Bar 3c: a pair the reading cannot read is refused by name, nothing written.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      let n = 0;
      for (const [value, said] of [
        ['link:nope', 'names relative-to bone "nope", which this skeleton does not have; its bones are [root, base, link, tail, vane]'],
        ['nope:base', 'names bone "nope", which this skeleton does not have'],
        ['link', 'entry 0 "link" has 0 ":"'],
        ['link:base:root', 'entry 0 "link:base:root" has no ":" where both sides are bones this skeleton has; its bones are [root, base, link, tail, vane]'],
        ['link:base,,tail:base', 'entry 1 is empty'],
        [':base', 'names no bone'],
        ['link:link', 'reads bone "link" against itself'],
        ['link:base,link:base', 'entry 1 names "link:base" again'],
      ] as const) {
        const out = join(lowProbe.work, `refused_${n++}`);
        const run = runCli(['render', '--candidate', lowProbe.outDir, '--angle-range', value, '--max', '64', '--out', out]);
        if (run.status !== 2 || !run.stderr.includes(said)) probes.push(`--angle-range ${value}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${said}"`);
        if (existsSync(out)) probes.push(`--angle-range ${value} was refused and still wrote ${out}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'AR03_AN_UNKNOWN_BONE_OR_A_MALFORMED_PAIR_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, 'an unknown bone on either side (with the bones there are), an entry with no ":" or no ":" split into two known bones, an empty entry, an empty name, a bone against itself and a pair named twice each exit 2 naming the entry, and write nothing'),
      'issue #1414 Bar 3c: a typo read as 0° would print a clean bill for a bone nobody asked about',
    );
  }

  // AR04, AR05 — Bar 3d and the follow: each planted wrong reading goes red, by the control that reads it.
  for (const [code, plant, what] of [
    ['AR04_A_READING_OF_WORLD_ANGLES_NOT_RELATIVE_ONES_IS_RED', { worldAngle: true }, 'Bar 3d: the bone\'s own world direction, which carries the base\'s swing, read as the angle against the base'],
    ['AR05_A_READING_THAT_DOES_NOT_FOLLOW_ITS_ANGLE_IS_RED', { noFollow: true }, 'each frame\'s difference left in (−180°, 180°], so a link that sweeps 200° reads a jump'],
  ] as const) {
    const cleanFaults = pre.length > 0 ? pre : angleKeyedFaults(clean, fps);
    const planted = pre.length > 0 ? [] : angleKeyedFaults(library(lowProbe.outDir, plant), fps);
    say(
      code,
      cleanFaults.length === 0 && planted.length > 0,
      cleanFaults.length > 0 ? `the unplanted reading is already red: ${cleanFaults[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and AR01's reading found nothing` : `${JSON.stringify(plant)} planted: AR01's reading names it — ${planted[0]}; unplanted it reads clean`,
      `issue #1414: ${what} — a plausible wrong reading, planted and caught by name`,
    );
  }

  // AR06 — a bone with no direction is refused by name rather than read as 0°.
  {
    const probes: string[] = [];
    const bone = (name: string, scale: number): BoneSnapshot => ({ name, worldX: 0, worldY: 0, a: scale, b: 0, c: 0, d: scale, rotationX: 0, rotationY: 90, scaleX: scale, scaleY: scale });
    const frames = (scale: number): AngleFrame[] => [0, 1].map((index) => ({ index, time: index / fps, bones: [bone('a', 1), bone('b', index === 1 ? scale : 1)] }));
    try {
      angleRangesOf([{ bone: 'a', relativeTo: 'b' }], frames(1), '"probe"');
    } catch (err) {
      probes.push(`two posed bones were refused: ${(err as Error).message}`);
    }
    try {
      angleRangesOf([{ bone: 'a', relativeTo: 'b' }], frames(0), '"probe"');
      probes.push('a bone whose world matrix is zero at frame 1 was read, not refused');
    } catch (err) {
      const said = 'frame 1 (t=0.0833s): bone "b" has no direction — its world matrix is zero';
      if (!(err instanceof AngleRangeError) || !err.message.includes(said)) probes.push(`refused as ${JSON.stringify((err as Error).message)}, required an AngleRangeError saying "${said}"`);
    }
    const ok = probes.length === 0;
    say(
      'AR06_A_BONE_WITH_NO_DIRECTION_IS_REFUSED_NOT_READ_AS_ZERO',
      ok,
      probeDetail(ok, probes, 'two frames of two posed bones read; the same frames with the second bone\'s world matrix zero on frame 1 — what an unposed bone\'s snapshot is — are refused naming the bone and the frame'),
      'issue #1414: an unposed bone\'s snapshot is all zeros, and its rotationX of 0 is not an angle; read, it would put 0° into every range it touched',
    );
  }

  // AR07 — one reading on both posers, and the CLI's line is the library's over a second poser.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const sorted = (run: ReturnType<typeof runCli> | null): string => [...lines(run)].sort().join('\n');
      if (sorted(lowRun) !== sorted(lowSpine)) probes.push('render --angle-range under the core and under --poser spine print different lines');
      if (lines(lowRun).length !== pairs.length * 2) probes.push(`render --angle-range printed ${lines(lowRun).length} angle line(s), required ${pairs.length * 2} — one per pair per set`);
    }
    const ok = probes.length === 0;
    say(
      'AR07_THE_READING_IS_ONE_ON_BOTH_POSERS',
      ok,
      probeDetail(ok, probes, `the core's render and --poser spine's render print the same ${pairs.length * 2} line(s), one per pair per set`),
      'issue #1414: the reading reads the bones the frames were posed with, which both posers pose — two answers would be a reading of the poser',
    );
  }

  // AR08 — the flag moves no byte, and without it nothing is read.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const files = (root: string): string[] => readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort();
      const plainRoot = join(lowProbe.work, 'r_plain');
      const angleRoot = join(lowProbe.work, 'r_angle');
      if (JSON.stringify(files(plainRoot)) !== JSON.stringify(files(angleRoot))) probes.push(`render --angle-range wrote [${files(angleRoot).join(', ')}], the plain render [${files(plainRoot).join(', ')}]`);
      for (const f of files(plainRoot)) if (existsSync(join(angleRoot, f)) && !readFileSync(join(plainRoot, f)).equals(readFileSync(join(angleRoot, f)))) probes.push(`${f} differs between the plain render and render --angle-range`);
      if (lines(lowPlain).length > 0) probes.push('a render without --angle-range printed an angle line');
    }
    const ok = probes.length === 0;
    say(
      'AR08_THE_FLAG_MOVES_NO_BYTE',
      ok,
      probeDetail(ok, probes, 'render --angle-range writes the plain render\'s files, byte for byte, and nothing more; without the flag no line is printed'),
      'issue #1414: a reading is printed, not written — no flag, no moved byte',
    );
  }

  // AR09 — AR02's reading can fire: one inertia read twice moves nothing, and it is named.
  {
    const cleanFaults = pre.length > 0 ? pre : angleInertiaFaults(clean, highClean);
    const planted = pre.length > 0 ? [] : angleInertiaFaults(clean, library(lowProbe.outDir));
    say(
      'AR09_ONE_INERTIA_READ_TWICE_IS_RED',
      cleanFaults.length === 0 && planted.length > 0,
      cleanFaults.length > 0 ? `the unplanted reading is already red: ${cleanFaults[0]}` : planted.length === 0 ? 'the low build read against itself and AR02\'s reading found nothing' : `the low build read against itself: AR02's reading names it — ${planted[0]}`,
      'issue #1414: a control nobody has seen fail is not a control — AR02 must be able to say the inertia moved nothing',
    );
  }

  // AR10, AR11 — issue #1802: bone names carrying ":" resolve when unique, refuse when ambiguous, and keep one-colon unknown messages unchanged.
  {
    const { base, link } = ANGLE_PROBE;
    const colonDirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'a:base', parent: 'root', x: 0, y: 0, length: base.length },
        { name: 'a:link', parent: 'a:base', x: link.x, y: 0, length: link.length },
        { name: 'a:tail', parent: 'a:base', x: link.x, y: 0, length: link.length },
        { name: 'a', parent: 'root', x: -40, y: 0, length: 20 },
        { name: 'b:c', parent: 'root', x: -40, y: 10, length: 20 },
        { name: 'a:b', parent: 'root', x: -40, y: 20, length: 20 },
        { name: 'c', parent: 'root', x: -40, y: 30, length: 20 },
      ],
      slots: [
        { name: 'base', bone: 'a:base', attachment: 'block' },
        { name: 'link', bone: 'a:link', attachment: 'block' },
        { name: 'tail', bone: 'a:tail', attachment: 'marker' },
        { name: 's_a', bone: 'a', attachment: 'marker' },
        { name: 's_bc', bone: 'b:c', attachment: 'marker' },
        { name: 's_ab', bone: 'a:b', attachment: 'marker' },
        { name: 's_c', bone: 'c', attachment: 'marker' },
      ],
      skins: {
        default: {
          base: { block: { image: 'block.png' } },
          link: { block: { image: 'block.png' } },
          tail: { marker: { image: 'marker.png' } },
          s_a: { marker: { image: 'marker.png' } },
          s_bc: { marker: { image: 'marker.png' } },
          s_ab: { marker: { image: 'marker.png' } },
          s_c: { marker: { image: 'marker.png' } },
        },
      },
    });
    const keys = (ps: ReadonlyArray<readonly [number, number]>): Array<{ t: number; v: number[] }> => ps.map(([t, v]) => ({ t, v: [v] }));
    const colonMotionPath = join(colonDirs.dir, 'colon.motion.json');
    writeFileSync(
      colonMotionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          physics: {
            tail_swing: { bone: 'a:tail', rotate: 1, inertia: ANGLE_PROBE.inertia.low, strength: 60, damping: 0.85, mass: 1, mix: 1 },
          },
          animations: {
            turn: {
              duration: ANGLE_PROBE.turnDuration,
              loop: false,
              tracks: [
                { bone: 'a:base', property: 'rotate', keys: keys(base.turn) },
                { bone: 'a:link', property: 'rotate', keys: keys(link.turn) },
              ],
            },
            spin: { duration: ANGLE_PROBE.spinDuration, loop: false, tracks: [{ bone: 'a:link', property: 'rotate', keys: keys([[0, 0], [ANGLE_PROBE.spinDuration, link.spin]]) }] },
          },
        },
        null,
        2,
      )}\n`,
    );
    const colonBuild = runCli(['build', '--rig', colonDirs.rigPath, '--motion', colonMotionPath, '--images', colonDirs.dir, '--out', colonDirs.outDir]);

    const posProbes: string[] = [];
    const parsed = readBonePairs('a:link:a:base,a:tail:a:base', ['root', 'a:base', 'a:link', 'a:tail']);
    if (JSON.stringify(parsed) !== JSON.stringify([{ bone: 'a:link', relativeTo: 'a:base' }, { bone: 'a:tail', relativeTo: 'a:base' }])) {
      posProbes.push(`readBonePairs returned ${JSON.stringify(parsed)}`);
    }
    if (colonBuild.status !== 0) {
      posProbes.push(`colon angle probe did not build (exit ${String(colonBuild.status)}): ${(colonBuild.stdout + colonBuild.stderr).trim().slice(-300)}`);
    } else {
      const wantTurn = keyedAngleLine('turn', 'a:link', 'a:base', link.turn, ANGLE_PROBE.turnDuration, fps);
      const wantSpin = keyedAngleLine('spin', 'a:link', 'a:base', [[0, 0], [ANGLE_PROBE.spinDuration, link.spin]], ANGLE_PROBE.spinDuration, fps);
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = join(colonDirs.dir, `r_${label}`);
        const run = runCli(['render', '--candidate', colonDirs.outDir, '--angle-range', 'a:link:a:base,a:tail:a:base', ...extra, '--max', '64', '--out', out]);
        if (run.status !== 0) {
          posProbes.push(`render (${label}) exited ${String(run.status)}: ${run.stderr.trim().slice(0, 240)}`);
          continue;
        }
        const gotLines = lines(run);
        for (const want of [wantTurn, wantSpin]) {
          if (!gotLines.includes(want)) posProbes.push(`render (${label}) missing line ${JSON.stringify(want)} in ${JSON.stringify(gotLines)}`);
        }
      }
    }
    say(
      'AR10_COLON_CARRYING_BONE_NAMES_RESOLVE_ON_BOTH_POSERS',
      posProbes.length === 0,
      probeDetail(posProbes.length === 0, posProbes, '"a:link:a:base,a:tail:a:base" resolves by unique ":" split into known bones and prints the keyed ranges on both posers'),
      'issue #1802: composed builds prefix bone names with "<character>:", so counting colons blocked reading them',
    );

    const negProbes: string[] = [];
    const expectBoneErr = (raw: string, bones: readonly string[], exact: string): void => {
      try {
        readBonePairs(raw, bones);
        negProbes.push(`${JSON.stringify(raw)} resolved instead of throwing`);
      } catch (err) {
        const got = err instanceof AngleRangeError ? err.message : `non-AngleRangeError: ${(err as Error).message}`;
        if (got !== exact) negProbes.push(`${JSON.stringify(raw)} threw ${JSON.stringify(got)}, required ${JSON.stringify(exact)}`);
      }
    };
    expectBoneErr(
      'link:nope',
      ['root', 'base', 'link', 'tail', 'vane'],
      '--angle-range: entry 0 names relative-to bone "nope", which this skeleton does not have; its bones are [root, base, link, tail, vane]',
    );
    expectBoneErr(
      'nope:base',
      ['root', 'base', 'link', 'tail', 'vane'],
      '--angle-range: entry 0 names bone "nope", which this skeleton does not have; its bones are [root, base, link, tail, vane]',
    );
    expectBoneErr(
      'a:b:c',
      ['root', 'a', 'b:c', 'a:b', 'c'],
      '--angle-range: entry 0 "a:b:c" is ambiguous — it matches 2 pairs of existing bones ["a" : "b:c", "a:b" : "c"]; a pair entry must have a single ":" split into known bones',
    );
    expectBoneErr(
      'a:link:a:link',
      ['root', 'a:base', 'a:link'],
      '--angle-range: entry 0 reads bone "a:link" against itself, which is 0° on every frame — name a second bone',
    );
    expectBoneErr(
      'a:link:a:base,a:link:a:base',
      ['root', 'a:base', 'a:link'],
      '--angle-range: entry 1 names "a:link:a:base" again — entry 0 already reads it',
    );
    if (colonBuild.status === 0) {
      const ambOut = join(colonDirs.dir, 'ambiguous_out');
      const ambRun = runCli(['render', '--candidate', colonDirs.outDir, '--angle-range', 'a:b:c', '--max', '64', '--out', ambOut]);
      if (ambRun.status !== 2 || !ambRun.stderr.includes('["a" : "b:c", "a:b" : "c"]') || existsSync(ambOut)) {
        negProbes.push(`CLI ambiguous "a:b:c": exit ${String(ambRun.status)}, stderr ${JSON.stringify(ambRun.stderr.trim())}`);
      }
      const missOut = join(colonDirs.dir, 'miss_out');
      const missRun = runCli(['render', '--candidate', colonDirs.outDir, '--angle-range', 'a:link:a:nope', '--max', '64', '--out', missOut]);
      if (missRun.status !== 2 || !missRun.stderr.includes('entry 0 "a:link:a:nope" has no ":" where both sides are bones this skeleton has; its bones are [root, a:base, a:link, a:tail, a, b:c, a:b, c]') || existsSync(missOut)) {
        negProbes.push(`CLI unmatched "a:link:a:nope": exit ${String(missRun.status)}, stderr ${JSON.stringify(missRun.stderr.trim())}`);
      }
    }
    say(
      'AR11_AMBIGUOUS_AND_UNMATCHED_COLON_ENTRIES_ARE_REFUSED_BY_NAME',
      negProbes.length === 0,
      probeDetail(negProbes.length === 0, negProbes, 'ambiguous "a:b:c" exits 2 naming ["a" : "b:c", "a:b" : "c"] with nothing written; self-pair and duplicate hold on colon names; one-colon unknown refusal is unchanged'),
      'issue #1802: ambiguous ":" splits are refused naming each reading, and one-colon unknown diagnostics stay byte-identical',
    );
  }

  return bad;
}

export { runAngleRangeSuite, ANGLE_PROBE, buildAngleProbe };
