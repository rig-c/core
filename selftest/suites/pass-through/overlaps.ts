import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { overlapFixture } from '../../../fixtures/public.ts';
import {
  OVERLAPS_FILE,
  type OverlapPlant,
  type OverlapsFile,
  overlapsFileOf,
  overlapsOf,
  overlapsPlateFile,
  overlapsText,
} from '../../../src/overlaps.ts';
import { FRAMES_SIDECAR, PROTOCOL_FPS, type Viewport, posableFromText, sampleAnimation, spinePoser } from '../../../src/render.ts';
import { viewportOfFramesFile } from '../../../src/viewportpin.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import {
  OVERLAP_PROBE_SETS,
  OVERLAP_PROBE_MAX,
  overlapProbeFrames,
  overlapProbeLine,
  type OverlapFiles,
  overlapCrossFaults,
  overlapStillFaults,
  overlapByteFaults,
  overlapTreeFiles,
  overlapNoFlagFaults,
  overlapRefusalFaults,
} from './overlap-probe.ts';
import { runLabelControls } from './labels.ts';
import { runOverlapNameControl } from './overlap-names.ts';

// ---------------------------------------------------------------------------
// overlaps — which slot a frame drew over which (issue #1480), run inside the pass-through suite
// ---------------------------------------------------------------------------

/** The OX controls: `render --overlaps` on the overlap probe, each control with the plant it is seen red under. */
export function runOverlapControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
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

  runLabelControls(say);
  runOverlapNameControl(say);
}
