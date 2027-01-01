import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PASS_PLATE, passThroughFixture } from '../../fixtures/public.ts';
import { isRenderRunRecord } from '../../src/cli/run_stamp.ts';
import {
  PASS_THROUGH_FILE,
  PASS_THROUGH_RUN,
  type PairReading,
  type PassPlant,
  PassThroughError,
  type PassThroughFile,
  passThroughOf,
  readPassPairs,
} from '../../src/passthrough.ts';
import { PROTOCOL_FPS, posableFromText, sampleAnimation, spinePoser } from '../../src/render.ts';
import { PASS_PROBE_SETS } from '../support/pass-probe-poses.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import {
  PASS_PROBE_PAIRS,
  PASS_PROBE_EPSILON,
  passProbeRuns,
  passingFrames,
  passProbeBehind,
  passBar1Faults,
  passBar2Faults,
  passBar3Faults,
  passSquashFaults,
} from './pass-through/pass-probe.ts';
import { runPassBoundaryControls } from './pass-through/boundaries.ts';
import { runOverlapControls } from './pass-through/overlaps.ts';

// ---------------------------------------------------------------------------
// pass-through — where a cloth slot drawn over a leg slot passes through it (issue #1413)
// ---------------------------------------------------------------------------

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
  runPassBoundaryControls(say);
  runOverlapControls(say);

  return bad;
}

export { runPassThroughSuite };
