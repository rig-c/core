import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { angleRangeLine } from '../../anglerange.ts';
import { boundaryComparison } from '../../boundary.ts';
import { environmentResponse } from '../../environment.ts';
import { extremesLine, extremesText } from '../../extremes.ts';
import { FOLDS_FILE, foldLine, foldsText, setupFaultLine } from '../../folds.ts';
import { OVERLAPS_FILE, overlapLine, overlapsPlateFile, overlapsText, staticLine } from '../../overlaps.ts';
import { PASS_THROUGH_FILE, passFrameLine, passSummaryLine, passThroughText } from '../../passthrough.ts';
import { LOOP_SEAM_FILE, LOOP_WRAP_FILE } from '../../render_loop_seam.ts';
import { BACKGROUND, type Candidate, contactSheet, FRAMES_SIDECAR, FRAMES_SPEC, frameSetDir, type FrameSet, type FramesSidecar, GEOMETRY_FILE, renderFrame, SETUP_POSE_DIR, SHEET_FILE, SHEET_TILE, sidecarViewport, type SlotSubset, type Viewport } from '../../render_shared.ts';
import { SEAM_FILE, seamLine, seamText } from '../../seam.ts';
import { SHEET_MANIFEST_FILE, sheetSidecarRecord } from '../../sheet.ts';
import { outsideLine, outsideViewport, pinnedRecord } from '../../viewportpin.ts';
import { type readEnvironmentFlag, type readGivenViewport, subsetFields } from '../render_options.ts';
import { overlapsRecord, PHYSICS_NONE_LINE, physicsSteppedOf, physicsLine } from '../render_report.ts';
import { filesWrittenUnder, RENDER_RUN_FILE } from '../run_stamp.ts';
import { STAGELESS_FRAMING } from '../shared.ts';
import type { poseRender } from './sample.ts';

/** Write either the observation-only output or the frames that the sidecar indexes. */
export function writeRender({
  posed, skeletonText, facts, pages, fps, outRoot, physicsDeclared, physicsMode, given, environment,
  preroll, extremesOnly, skin, subset, framesAt, stampRun,
}: Pick<Candidate, 'facts' | 'pages'> & {
  posed: ReturnType<typeof poseRender>;
  skeletonText: string;
  fps: number;
  outRoot: string;
  physicsDeclared: readonly string[];
  physicsMode: 'off' | undefined;
  given: ReturnType<typeof readGivenViewport>;
  environment: ReturnType<typeof readEnvironmentFlag>;
  preroll: number | undefined;
  extremesOnly: boolean;
  skin: string | undefined;
  subset: SlotSubset | undefined;
  framesAt: number[] | undefined;
  stampRun: (outputs: readonly string[]) => void;
}): { sets: FrameSet[]; sidecar: FramesSidecar } | undefined {
  const { viewport, fitted, sampled, seamSamples, extremeReadings, geometryTexts, foldReadings, passReadings, seamReadings, angleReadings, overlapReadings, sheetPacks } = posed.value;
  console.log(`  ..    poser    ${posed.note}`);
  if (environment !== undefined) {
    const response = environmentResponse(skeletonText);
    console.log(
      `  ..    world    ${environment.steps.length} step(s) from ${environment.path} (x right, y down; the runtime's wind [1, 0] and gravity [0, 1] before the first) — ` +
        `wind answered by ${response.wind.join(', ') || 'none'}; gravity by ${response.gravity.join(', ') || 'none'}`,
    );
  }
  if (preroll !== undefined) {
    console.log(
      `  ..    preroll  ${preroll} loop(s) of each set walked on a looping track before the loop recorded, drawn by no frame — ` +
        'the physics carried across every wrap, as a player\'s looping track carries it',
    );
  }
  console.log(`  ..    ${viewport.width}x${viewport.height}px at ${fps} fps, ${sampled.size} set(s) -> ${outRoot}`);
  // Whether physics ran (issue #1467): said once for a rig with nothing to step, and per set below for one with.
  if (physicsDeclared.length === 0) console.log(`  ..    ${PHYSICS_NONE_LINE}`);
  if (!facts.declaresStage) console.log(`  ..    ${STAGELESS_FRAMING.render}`);
  // A given box (issue #1414): said with the box it replaced, and every slot it leaves part of out, by set and frame.
  const outside = given === undefined ? [] : outsideViewport(sampled, viewport);
  if (given !== undefined) {
    const f = (n: number): string => String(Number(n.toFixed(4)));
    const box = (v: Viewport): string => `world x ${f(v.minX)}..${f(v.maxX)}, y ${f(v.minY)}..${f(v.maxY)}`;
    console.log(
      `  ..    viewport given by ${given.by}${given.by === '--viewport-from' ? ` ${given.path}` : ''}: ${box(viewport)} at ${f(viewport.scale)} px per unit, y up ` +
        `(fitted, the box would be ${box(fitted)}) — ${outside.length === 0 ? 'every drawn piece of every frame is inside it' : `${outside.length} slot(s) reach past it, named below`}`,
    );
    for (const reading of outside) console.log(`  ..    outside  ${outsideLine(reading, fps)}`);
  }

  mkdirSync(outRoot, { recursive: true });
  // An earlier receipt cannot describe this render: removed before the first write, so a render that stops leaves none.
  rmSync(join(outRoot, RENDER_RUN_FILE), { force: true });
  // A prior observation cannot describe the new frames, including an observation-only render.
  rmSync(join(outRoot, 'boundary.json'), { force: true });
  if (extremesOnly) {
    // Reuse the same posed grid and plates; selecting extremes needs no ordinary pixels.
    // Clear only the selected sets, just as the ordinary render does. No frames.json
    // is written: this output is an observation, not a frame set consumable by check.
    for (const [name, extreme] of extremeReadings) {
      const dir = join(outRoot, frameSetDir(name, fps));
      if (existsSync(dir)) rmSync(dir, { recursive: true });
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'extremes.json'), extremesText(extreme.reading));
      if (extreme.plate !== null) extreme.plate.writePng(join(dir, 'extremes.png'));
      console.log(`  ..    ${extremesLine(extreme.reading)}`);
    }
    // A prior ordinary render's index would falsely advertise now-removed frames.
    rmSync(join(outRoot, FRAMES_SIDECAR), { force: true });
    stampRun([...extremeReadings.keys()].flatMap((name) => filesWrittenUnder(join(outRoot, frameSetDir(name, fps)))));
    return;
  }
  const sets: FrameSet[] = [];
  // A mesh's setup faults are a property of the mesh, not of an animation: said once, the first time a set shows it.
  const faultsSaid = new Set<string>();
  for (const [name, frames] of sampled) {
    // Same naming as a reference render: the protocol rate says nothing, any
    // other rate says itself, so two rates of one animation sit side by side.
    const dirName = frameSetDir(name, fps);
    const dir = join(outRoot, dirName);
    // Cleared rather than written over: a shorter animation would otherwise leave
    // the tail of a longer previous run on disk, and stale frames in a frame set
    // are indistinguishable from real ones.
    if (existsSync(dir)) rmSync(dir, { recursive: true });
    mkdirSync(dir, { recursive: true });
    const seamSample = seamSamples.get(name);
    const indicesToWrite = framesAt ?? frames.map((_, idx) => idx);
    for (const i of indicesToWrite) {
      const frame = frames[i];
      const file = join(dir, `f${String(frame.index).padStart(4, '0')}.png`);
      if (frame.index === 0 && seamSample?.first !== undefined) writeFileSync(file, seamSample.first);
      else renderFrame(frame, pages, viewport, BACKGROUND).writePng(file);
    }
    if (seamSample !== undefined) {
      if (seamSample.wrap !== undefined) writeFileSync(join(dir, LOOP_WRAP_FILE), seamSample.wrap);
      else console.log(`  ..    LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)} SKIP (see ${LOOP_SEAM_FILE})`);
      writeFileSync(join(dir, LOOP_SEAM_FILE), `${seamSample.text}\n`);
    }
    // One frame has nothing to compare itself against, so it gets no sheet — it
    // would be the same picture with a border and a "0" on it. Under `--frames-at`
    // the sheet is likewise omitted (issue #1831): `check` reads `contact.png`
    // as a full `sampled`-tile grid whenever fewer stills sit on disk.
    const sheet = framesAt === undefined && frames.length > 1;
    if (sheet) contactSheet(frames, pages, viewport, SHEET_TILE).writePng(join(dir, SHEET_FILE));
    const geometryOut = geometryTexts.get(name);
    if (geometryOut !== undefined) writeFileSync(join(dir, GEOMETRY_FILE), geometryOut);
    const foldReading = foldReadings.get(name);
    if (foldReading !== undefined) writeFileSync(join(dir, FOLDS_FILE), foldsText(foldReading));
    const passReading = passReadings.get(name);
    if (passReading !== undefined) writeFileSync(join(dir, PASS_THROUGH_FILE), passThroughText(passReading));
    const extreme = extremeReadings.get(name);
    if (extreme !== undefined) {
      writeFileSync(join(dir, 'extremes.json'), extremesText(extreme.reading));
      if (extreme.plate === null) rmSync(join(dir, 'extremes.png'), { force: true });
      else extreme.plate.writePng(join(dir, 'extremes.png'));
      console.log(`  ..    ${extremesLine(extreme.reading)}`);
    }
    const seamReading = seamReadings.get(name);
    if (seamReading !== undefined) writeFileSync(join(dir, SEAM_FILE), seamText(seamReading));
    const overlapReading = overlapReadings.get(name);
    if (overlapReading !== undefined) {
      writeFileSync(join(dir, OVERLAPS_FILE), overlapsText(overlapReading.file));
      for (const [index, plate] of overlapReading.plates) plate.writePng(join(dir, overlapsPlateFile(index)));
    }
    const sheetPack = sheetPacks.get(name);
    if (sheetPack !== undefined) {
      for (const page of sheetPack.pages) {
        page.plate.writePng(join(dir, page.image));
        writeFileSync(join(dir, page.table), page.jsonText);
      }
      writeFileSync(join(dir, SHEET_MANIFEST_FILE), sheetPack.manifestText);
    }
    const duration = frames[frames.length - 1].time;
    const physics = physicsDeclared.length === 0 ? undefined : physicsSteppedOf(frames, fps);
    const selectedFrames =
      framesAt === undefined
        ? undefined
        : framesAt.map((i) => ({ index: frames[i].index, time: frames[i].time }));
    sets.push({
      dir: dirName,
      animation: name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name,
      fps,
      sampled: frames.length,
      written: selectedFrames === undefined ? frames.length : selectedFrames.length,
      stride: 1,
      duration,
      ...(selectedFrames === undefined ? {} : { frames: selectedFrames }),
      ...(seamSample?.selectedPreroll === undefined ? {} : { preroll: seamSample.selectedPreroll }),
      ...(physics === undefined ? {} : { physics: { stepped: physics.stepped.length, fps } }),
      ...(overlapReading === undefined ? {} : { overlaps: overlapsRecord(overlapReading.file, overlapReading.plates.size) }),
      ...(sheetPack === undefined ? {} : { sheet: sheetSidecarRecord(sheetPack) }),
    });
    const how = frames.length === 1 ? 'a single pose' : `${duration.toFixed(3)}s`;
    const countSaid = selectedFrames === undefined ? `${frames.length} frame(s)` : `${selectedFrames.length} of ${frames.length} frame(s)`;
    const folding = foldReading?.meshes.filter((m) => m.worst !== null).length ?? 0;
    const foldNote = foldReading === undefined ? '' : ` + ${FOLDS_FILE} (${folding} of ${foldReading.meshes.length} mesh(es) fold)`;
    const passing = passReading?.pairs.filter((p) => p.frames.length > 0).length ?? 0;
    const passNote = passReading === undefined ? '' : ` + ${PASS_THROUGH_FILE} (${passing} of ${passReading.pairs.length} pair(s) pass through)`;
    const opening = seamReading?.pairs.filter((p) => p.opens.length > 0).length ?? 0;
    const seamNote = seamReading === undefined ? '' : ` + ${SEAM_FILE} (${opening} of ${seamReading.pairs.length} pair(s) open)`;
    const overlapNote =
      overlapReading === undefined
        ? ''
        : ` + ${OVERLAPS_FILE} (${overlapReading.file.pairs.filter((p) => p.varies).length} moving pair(s), ${overlapReading.plates.size} outline plate(s))`;
    const sheetNote =
      sheetPack === undefined
        ? ''
        : ` + ${sheetPack.pages.map((p) => `${p.image} + ${p.table}`).join(' + ')} + ${SHEET_MANIFEST_FILE} (${sheetPack.pages.length} page(s), ${sheetPack.pageEdges})`;
    const extras = `${sheet ? ` + ${SHEET_FILE}` : ''}${sheetNote}${geometryOut === undefined ? '' : ` + ${GEOMETRY_FILE}`}${foldNote}${passNote}${seamNote}${overlapNote}`;
    console.log(`  ..    ${name.padEnd(16)} ${countSaid}, ${how}${extras} -> ${dir}`);
    if (physics !== undefined) console.log(`  ..    ${physicsLine(physics.stepped, physicsDeclared, fps, frames.length, physicsMode)}`);
    for (const mesh of foldReading?.meshes ?? []) {
      const key = `${mesh.slot}\u0000${mesh.attachment}`;
      const fault = faultsSaid.has(key) ? null : setupFaultLine(mesh);
      faultsSaid.add(key);
      if (fault !== null) console.log(`  ..    setup    ${fault}`);
      const line = foldLine(foldReading?.animation ?? null, fps, mesh);
      if (line !== null) console.log(`  ..    folds    ${line}`);
    }
    for (const pair of passReading?.pairs ?? []) {
      console.log(`  ..    pass     ${passSummaryLine(passReading?.animation ?? null, fps, pair)}`);
      for (const frame of pair.frames) console.log(`  ..    pass     ${passFrameLine(passReading?.animation ?? null, pair, frame)}`);
    }
    for (const pair of seamReading?.pairs ?? []) console.log(`  ..    seam     ${seamLine(seamReading?.animation ?? null, fps, pair)}`);
    if (overlapReading !== undefined) {
      const still = staticLine(overlapReading.file.animation, overlapReading.file.pairs);
      if (still !== null) console.log(`  ..    overlap  ${still}`);
      for (const pair of overlapReading.file.pairs) if (pair.varies) console.log(`  ..    overlap  ${overlapLine(overlapReading.file.animation, pair)}`);
    }
    for (const reading of angleReadings.get(name) ?? []) {
      console.log(`  ..    angle    ${angleRangeLine(name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name, fps, reading)}`);
    }
  }

  // The sidecar is what makes this a frame SET rather than a pile of pictures:
  // the world box every frame is a picture of, so a distance measured in pixels
  // converts back to the units the rig is authored in — and so `rigc check` can
  // render something else into the same grid later.
  const sidecar: FramesSidecar = {
    spec: FRAMES_SPEC,
    // Written only when a skin was asked for: absent says "no skin was set",
    // which is both what this run did and what every frame set written before
    // #571 did. See `FramesSidecar.skin`.
    ...(skin === undefined ? {} : { skin }),
    // Written only when a subset was asked for, for the same reason: a render of
    // every slot says nothing and stays the bytes it always was (issue #835).
    ...subsetFields(subset),
    // Written only when a schedule was given (issue #1416): a render without one says nothing and stays the bytes it was.
    ...(environment === undefined ? {} : { environment: environment.steps }),
    // Written only when a pre-roll was asked for (issue #1684), for the same reason.
    ...(preroll === undefined ? {} : { preroll }),
    ...(physicsMode === undefined ? {} : { physicsMode }),
    // Written only when the box was given (issue #1414): a fitted render says nothing and stays the bytes it was.
    ...(given === undefined ? {} : { pinned: pinnedRecord(given.by, outside) }),
    background: BACKGROUND,
    // The one spelling `geometry.json` repeats, so the two files cannot state
    // two boxes for one grid.
    viewport: sidecarViewport(viewport),
    sets: [...sets].sort((a, b) => a.dir.localeCompare(b.dir)),
  };
  writeFileSync(join(outRoot, FRAMES_SIDECAR), `${JSON.stringify(sidecar, null, 2)}\n`);
  console.log(`rigc: wrote ${join(outRoot, FRAMES_SIDECAR)}`);
  return { sets, sidecar };
}

export function writeBoundary(from: string, outRoot: string, sidecar: FramesSidecar): void {
  const reading = boundaryComparison(resolve(from), outRoot, sidecar);
  writeFileSync(join(outRoot, 'boundary.json'), `${JSON.stringify(reading, null, 2)}\n`);
  const detail = 'reason' in reading ? reading.reason : `max ${String(reading.maxPixels)} L-infinity px over ${reading.frames.length} frame(s)`;
  console.log(`  ..    boundary ${reading.status}: ${detail}`);
  console.log(`rigc: wrote ${join(outRoot, 'boundary.json')}`);
}
