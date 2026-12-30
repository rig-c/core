import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isRenderRunRecord } from '../../../src/cli/run_stamp.ts';
import { DEGENERATE_SHARE, FOLDS_FILE, type MeshFolds } from '../../../src/folds.ts';
import { GEOMETRY_FILE } from '../../../src/render.ts';
import { probeDetail } from '../../support/report.ts';
import { FOLD_PROBE, foldProbeFolds } from './probe.ts';
import { readFoldProbe } from './readings.ts';

/** FO01's reading: `sheet` folds triangle 0 alone, on exactly the frames the probe's numbers put it over. */
function foldSheetFaults(meshes: readonly MeshFolds[], fps: number): string[] {
  const want = foldProbeFolds(fps);
  const sheet = meshes.find((m) => m.slot === 'sheet');
  if (sheet === undefined) return ['the reading lists no mesh "sheet"'];
  const faults: string[] = [];
  const frames = sheet.frames.map((f) => f.index);
  if (JSON.stringify(frames) !== JSON.stringify(want)) faults.push(`"sheet" folds on frames [${frames.join(', ')}], the probe's numbers put triangle 0 over on [${want.join(', ')}]`);
  const wrong = sheet.frames.filter((f) => JSON.stringify(f.triangles) !== '[0]');
  if (wrong.length > 0) faults.push(`"sheet" frame ${wrong[0].index} names triangles [${wrong[0].triangles.join(', ')}], required [0]`);
  if (JSON.stringify(sheet.folded) !== (want.length === 0 ? '[]' : '[0]')) faults.push(`"sheet" folded [${sheet.folded.join(', ')}], required [0]`);
  if (sheet.worst === null || sheet.worst.index !== want[0] || sheet.worst.triangles.length !== 1) {
    faults.push(`"sheet" worst ${JSON.stringify(sheet.worst)}, required frame ${want[0]} (the earliest of a tie) with 1 triangle`);
  }
  return faults;
}

/** FO02's reading: `still` is listed, and never folds. */
function foldStillFaults(meshes: readonly MeshFolds[]): string[] {
  const still = meshes.find((m) => m.slot === 'still');
  if (still === undefined) return ['the reading lists no mesh "still"'];
  return still.frames.length === 0 && still.worst === null && still.folded.length === 0 ? [] : [`"still" reads ${JSON.stringify(still.frames)} — nothing moves it`];
}

/** FO03's reading: `odd`'s setup faults are named — 3 degenerate, 2 inverted — and none of its triangles is counted. */
function foldOddFaults(meshes: readonly MeshFolds[]): string[] {
  const odd = meshes.find((m) => m.slot === 'odd');
  if (odd === undefined) return ['the reading lists no mesh "odd"'];
  const faults: string[] = [];
  if (JSON.stringify(odd.setup) !== JSON.stringify({ degenerate: [3], inverted: [2] })) faults.push(`"odd" setup ${JSON.stringify(odd.setup)}, required degenerate [3] and inverted [2]`);
  if (odd.frames.length > 0) faults.push(`"odd" counts folds on ${odd.frames.length} frame(s), first ${JSON.stringify(odd.frames[0])} — its setup faults are never counted and its two good triangles hold no moving vertex`);
  return faults;
}

export function runFrameControls(reading: ReturnType<typeof readFoldProbe>, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { fps, dir, geometry, plain, pre, fileOf, bendFile, lines, geometryFile, fromGeometry, want } = reading;
  // FO01 — the bent triangle is named on exactly the frames the probe's numbers put it over.
  {
    const probes = [...pre];
    if (bendFile !== null) {
      probes.push(...foldSheetFaults(bendFile.meshes, fps));
      const line = lines.find((l) => l.includes('folds    "bend": mesh "sheet"'));
      const runs = `[${want[0]}-${want[want.length - 1]}]`;
      if (line === undefined) probes.push('render --folds printed no folds line for "bend" mesh "sheet"');
      else if (!line.includes(`folds on ${want.length} frame(s) ${runs}`) || !line.includes(`worst frame ${want[0]} (t=${(want[0] / fps).toFixed(4)}s): 1 of 2 triangle(s) [0]`)) {
        probes.push(`the line ${JSON.stringify(line.trim())} does not say ${want.length} frame(s) ${runs}, worst frame ${want[0]}, 1 of 2 triangle(s) [0]`);
      }
      if (want.length === 0 || want.length === Math.round(FOLD_PROBE.duration * fps) + 1) probes.push(`the probe's numbers put triangle 0 over on ${want.length} frame(s) — the control needs some frames folded and some not`);
    }
    const ok = probes.length === 0;
    say(
      'FO01_THE_BENT_TRIANGLE_IS_NAMED_ON_EXACTLY_THE_FRAMES_IT_IS_OVER',
      ok,
      probeDetail(ok, probes, `"sheet" read by render --folds, posed by the core: triangle 0 alone on frames [${want.join(', ')}] of ${Math.round(FOLD_PROBE.duration * fps) + 1} at ${fps} fps — the frames the probe's area formula turns negative, computed here — worst frame ${want[0]} with 1, and one printed line naming the animation, the mesh, the frames, the worst frame's count and [0]`),
      'issue #1383: a fold is silent on a build that passes everything; the reading is held to frames derived from the keys, not to a run',
    );
  }

  // FO02 — a mesh that never folds is listed in the file and printed nowhere.
  {
    const probes = [...pre];
    if (bendFile !== null) probes.push(...foldStillFaults(bendFile.meshes));
    const said = lines.filter((l) => l.includes('"still"'));
    if (pre.length === 0 && said.length > 0) probes.push(`render --folds printed ${said.length} line(s) naming "still": ${JSON.stringify(said[0].trim())}`);
    const ok = probes.length === 0;
    say(
      'FO02_A_MESH_THAT_NEVER_FOLDS_PRINTS_NOTHING',
      ok,
      probeDetail(ok, probes, `"still" is in ${FOLDS_FILE} with no frame, no worst and no triangle, and no line of the run names it`),
      'issue #1383: one line per mesh that folds — a line for a mesh that does not is noise an agent has to read past',
    );
  }

  // FO03 — the setup pose's degenerate and inverted triangles are said once, and never counted.
  {
    const probes = [...pre];
    if (bendFile !== null) probes.push(...foldOddFaults(bendFile.meshes));
    const setupLines = lines.filter((l) => l.includes('setup    mesh "odd"'));
    if (pre.length === 0) {
      if (setupLines.length !== 1) probes.push(`render --folds over two sets printed ${setupLines.length} setup line(s) for "odd", required 1`);
      else if (!setupLines[0].includes('1 degenerate [3]') || !setupLines[0].includes('1 inverted against the rest of the mesh [2]')) probes.push(`the setup line ${JSON.stringify(setupLines[0].trim())} does not name degenerate [3] and inverted [2]`);
      const restFile = fileOf(dir('folds'), 'rest');
      if (restFile === null) probes.push(`render --folds wrote no ${FOLDS_FILE} for "rest"`);
      else if (JSON.stringify(restFile.meshes.find((m) => m.slot === 'odd')?.setup) !== JSON.stringify({ degenerate: [3], inverted: [2] })) probes.push('"rest"\'s file does not carry "odd"\'s setup faults too');
    }
    const ok = probes.length === 0;
    say(
      'FO03_SETUP_FAULTS_ARE_SAID_ONCE_AND_NEVER_COUNTED',
      ok,
      probeDetail(ok, probes, `"odd": triangle 3 (v1 on v0–v2, in the world and the UVs) degenerate and triangle 2 (UVs mirrored) inverted, in both sets' files and on one printed line across the two; neither counted on any frame of "bend", where the nudge turns 2 over and gives 3 an area (degenerate share ${DEGENERATE_SHARE})`),
      'issue #1383: a triangle wrong at the setup pose has no setup orientation to keep, so counting it would report the author\'s mesh as the motion\'s fold, on every frame',
    );
  }

  // FO04 — the reading is the geometry export's, and the flag moves no other byte.
  {
    const probes = [...pre];
    if (bendFile !== null && geometryFile !== null) {
      if (JSON.stringify(fromGeometry()) !== JSON.stringify(bendFile.meshes)) probes.push(`foldsOf over render --geometry's ${GEOMETRY_FILE} is not render --folds's ${FOLDS_FILE}`);
      const files = (root: string): string[] => readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort();
      const plainFiles = files(dir('plain'));
      const foldFiles = files(dir('folds'));
      const extra = foldFiles.filter((f) => !plainFiles.includes(f));
      if (JSON.stringify(extra) !== JSON.stringify(['bend/folds.json', 'rest/folds.json'])) probes.push(`render --folds wrote [${extra.join(', ')}] beyond the plain render's files, required bend/folds.json and rest/folds.json`);
      for (const f of plainFiles) if (!readFileSync(join(dir('plain'), f)).equals(readFileSync(join(dir('folds'), f)))) probes.push(`${f} differs between the plain render and render --folds`);
      for (const f of files(dir('geometry'))) if (!readFileSync(join(dir('geometry'), f)).equals(readFileSync(join(dir('both'), f)))) probes.push(`${f} differs between render --geometry and render --geometry --folds`);
      if (files(dir('geometry')).some((f) => f.endsWith(FOLDS_FILE))) probes.push(`render --geometry alone wrote a ${FOLDS_FILE}`);
      if ((geometry?.stdout ?? '').includes('folds') || (plain?.stdout ?? '').includes('folds')) probes.push('a run without --folds printed a folds line');
    }
    const ok = probes.length === 0;
    say(
      'FO04_THE_READING_IS_THE_GEOMETRY_EXPORTS_AND_MOVES_NO_OTHER_BYTE',
      ok,
      probeDetail(ok, probes, `foldsOf over ${GEOMETRY_FILE}'s rest table and frames is ${FOLDS_FILE} exactly; --folds adds one ${FOLDS_FILE} per set and every other file — frames, sheets, frames.json — is the plain render's bytes; --geometry --folds writes the --geometry run's ${GEOMETRY_FILE} bytes; without --folds no fold file and no fold line`),
      'issue #1383: no flag, no moved byte — the fold record is a file of its own, so every geometry.json written before it stays the one written after',
    );
  }

  // FO05–FO07 — each planted reversion goes red, by the control that reads it.
  for (const [code, plant, reader, what] of [
    ['FO05_A_SIGN_TEST_THAT_COUNTS_THE_AGREEING_SIGN_IS_RED', { signFlipped: true }, (m: MeshFolds[]) => foldSheetFaults(m, fps), 'FO01'],
    ['FO06_A_READING_AGAINST_THE_PREVIOUS_FRAME_NOT_THE_SETUP_POSE_IS_RED', { againstPreviousFrame: true }, (m: MeshFolds[]) => foldSheetFaults(m, fps), 'FO01'],
    ['FO07_SETUP_FAULTS_COUNTED_AS_FOLDS_IS_RED', { countSetupFaults: true }, foldOddFaults, 'FO03'],
  ] as const) {
    const clean = pre.length > 0 ? pre : reader(fromGeometry());
    const planted = pre.length > 0 ? [] : reader(fromGeometry(plant));
    say(
      code,
      clean.length === 0 && planted.length > 0,
      clean.length > 0 ? `the unplanted reading is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${what}'s reading found nothing` : `${JSON.stringify(plant)} planted: ${what}'s reading names it — ${planted[0]}; unplanted it reads clean`,
      'issue #1383: a control nobody has seen fail is not a control — the plausible wrong readings are planted and caught by name',
    );
  }
}
