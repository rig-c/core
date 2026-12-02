import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { checkExtremes } from '../support/check-extremes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { threadedModel, validate } from '../support/supplier-journal.ts';
import { type CheckReport, type FrameChange, checkAgainstFrames } from '../../src/check.ts';
import { compile } from '../../src/compile.ts';
import type { CompileResult } from '../../src/types.ts';

/** The rung-6 transcription and the frames it is measured against. */
const MESH_TRANSCRIPTION = resolve(ROOT, 'bench/transcriptions/6-arcs');
const MESH_FRAMES = resolve(ROOT, 'bench/reference/6-arcs');
const MESH_IMAGES = resolve(ROOT, 'examples/6-arcs/images');
/** The slots whose attachments are meshes, which is what these two controls are about. */
const MESH_SLOTS = ['ball', 'tail'];

/** Compile the rung-6 transcription, optionally through a rewritten spec. */
function compileMeshTranscription(
  rigText: string | null,
  motionText?: string,
): {
  skeletonText: string;
  atlasText: string;
  atlasDir: string;
  rig: CompileResult['rig'];
  modelText: string | undefined;
} {
  const outDir = mkdtempSync(join(harnessTemp(), 'rigc-mesh-'));
  let rigPath = join(MESH_TRANSCRIPTION, '6-arcs-pro.rig.json');
  if (rigText !== null) {
    rigPath = join(outDir, 'rewritten.rig.json');
    writeFileSync(rigPath, rigText);
  }
  let motionPath = join(MESH_TRANSCRIPTION, '6-arcs-pro.motion.json');
  if (motionText !== undefined) {
    motionPath = join(outDir, 'rewritten.motion.json');
    writeFileSync(motionPath, motionText);
  }
  const result = compile({ rigPath, motionPath, outDir, imagesDir: MESH_IMAGES });
  return { skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: outDir, rig: result.rig, modelText: threadedModel(result, result.atlasText) };
}

/** The rung-6 motion spec as text, which the two change-fidelity mutants rewrite. */
function meshMotionText(): string {
  return readFileSync(join(MESH_TRANSCRIPTION, '6-arcs-pro.motion.json'), 'utf8');
}

/** How many degrees the plateau mutant tilts a held segment by. */
const PLATEAU_NUDGE = 6;

/**
 * The same motion with its busiest rotation carried on past its last key.
 *
 * This is rung 6's own defect, reproduced (LOOP.md §10): greedy key reduction is
 * allowed to slope a line through a plateau while every individual key stays
 * inside its tolerance, so the held tail keeps drifting across frames the
 * reference holds pixel-identical. One key appended **at the animation's own
 * duration** does the same thing — nothing between the old last key and the end
 * holds still any more — and it keeps `A09` satisfied, which matters because a
 * control has to be a rig the gate passes.
 *
 * Structural, with no measured number in it: the track is chosen as the rotation
 * with the most keys, and the nudge is a delta in degrees rather than a value read
 * off this shot.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function slopeThroughAPlateau(motionText: string): string | null {
  const motion = JSON.parse(motionText);
  for (const animation of Object.values(motion.animations) as any[]) {
    const rotations = (animation.tracks as any[])
      .filter((t: any) => t.property === 'rotate' && Array.isArray(t.keys) && t.keys.length > 0)
      .sort((a: any, b: any) => b.keys.length - a.keys.length);
    if (rotations.length === 0) return null;
    const keys = rotations[0].keys as any[];
    const last = keys[keys.length - 1];
    if (!(last.t < animation.duration)) return null;
    keys.push({ t: animation.duration, v: [last.v[0] + PLATEAU_NUDGE] });
  }
  return `${JSON.stringify(motion, null, 2)}\n`;
}

/**
 * The same motion with its one-frame attachment reveal never firing.
 *
 * The other half of LOOP.md §10: the reveal's key landed a fraction of a
 * millisecond past the animation's last sample, so the attachment never appeared.
 * Reproduced here by keying `null` at the same moment instead of moving the time,
 * because moving it past the duration is a compile error and a control has to be a
 * rig the gate passes. What lands in the frames is identical: the last frame does
 * not change, where the reference's does.
 */
function dropAOneFrameReveal(motionText: string): string | null {
  const motion = JSON.parse(motionText);
  let dropped = 0;
  for (const animation of Object.values(motion.animations) as any[]) {
    for (const track of animation.tracks as any[]) {
      if (track.property !== 'attachment') continue;
      for (const key of track.keys as any[]) {
        if (key.v === null) continue;
        key.v = null;
        dropped++;
      }
    }
  }
  return dropped === 0 ? null : `${JSON.stringify(motion, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Every frame whose own change from the frame before it disagrees with the reference's. */
function changeDisagreements(report: CheckReport): Array<{ dir: string; index: number; change: FrameChange }> {
  const out: Array<{ dir: string; index: number; change: FrameChange }> = [];
  for (const anim of report.animations) {
    for (const frame of anim.frames) {
      if (frame.change && frame.change.verdict !== 'agrees') {
        out.push({ dir: anim.dir, index: frame.index, change: frame.change });
      }
    }
  }
  return out;
}

/** Adjacent pairs across which the REFERENCE itself holds pixel-identical, or moves. */
function referenceRhythm(report: CheckReport): { held: number; moved: number; smallest: number } {
  let held = 0;
  let moved = 0;
  let smallest = Infinity;
  for (const anim of report.animations) {
    for (const frame of anim.frames) {
      if (!frame.change) continue;
      if (frame.change.reference === 0) held++;
      else {
        moved++;
        smallest = Math.min(smallest, frame.change.reference);
      }
    }
  }
  return { held, moved, smallest: Number.isFinite(smallest) ? smallest : 0 };
}

/** The median and worst drift of the mesh-bearing slots, over every frame compared. */
function meshDrift(report: CheckReport): { median: number; worst: number; samples: number } {
  const drifts: number[] = [];
  for (const anim of report.animations) {
    for (const frame of anim.frames) {
      for (const slot of frame.slots) {
        if (slot.drift !== null && MESH_SLOTS.includes(slot.slot)) drifts.push(slot.drift);
      }
    }
  }
  drifts.sort((a, b) => a - b);
  return {
    median: drifts.length ? drifts[drifts.length >> 1] : Infinity,
    worst: drifts.length ? drifts[drifts.length - 1] : Infinity,
    samples: drifts.length,
  };
}

/**
 * Rewrite a rig spec's by-name mesh `weights` back into Spine's raw index run,
 * with every bone index shifted by one.
 *
 * ⚠️ This is the break issue #45 named, in the form it used to arrive in. An
 * authored mesh's weights used to bind bones by **index into the emitted bone
 * array** — the one place a rig spec did not resolve by name — so inserting a
 * bone anywhere ahead of the meshes did exactly this, in silence, on a rig
 * nobody meant to change. The gate stayed green because every index was still in
 * range and every vertex's weights still summed to 1, which is all A04 and A20
 * can ask of a number with no name attached to it.
 *
 * `flag` decides which half of the fix is under test:
 *   * `false` — the run arrives with no `boneIndexing`, and the compiler must
 *     refuse it. That is MR06 now.
 *   * `true`  — the spec says `"boneIndexing": "raw"` and gets the index form it
 *     asked for, silence included. That escape hatch still has its old cost, and
 *     MR07 holds the line there the way MR06 used to: gate green, `check` loud.
 */
function rawShiftedMeshWeights(rigText: string, flag: boolean): string {
  interface Binding {
    bone: string;
    x: number;
    y: number;
    weight: number;
  }
  interface Att {
    type?: string;
    uvs?: number[];
    weights?: Binding[][];
    vertices?: number[];
    boneIndexing?: string;
  }
  const rig = JSON.parse(rigText) as {
    bones: Array<{ name: string }>;
    skins: Record<string, Record<string, Record<string, Att>>>;
  };
  const index = new Map(rig.bones.map((b, i) => [b.name, i]));
  const last = rig.bones.length - 1;
  for (const slots of Object.values(rig.skins)) {
    for (const atts of Object.values(slots)) {
      for (const att of Object.values(atts)) {
        if (att.type !== 'mesh' || !att.weights) continue;
        const run: number[] = [];
        for (const vertex of att.weights) {
          run.push(vertex.length);
          for (const b of vertex) run.push(Math.min(last, (index.get(b.bone) ?? 0) + 1), b.x, b.y, b.weight);
        }
        delete att.weights;
        att.vertices = run;
        if (flag) att.boneIndexing = 'raw';
      }
    }
  }
  return `${JSON.stringify(rig, null, 2)}\n`;
}

/**
 * The mesh path measured end to end: a faithful mesh rig against real reference
 * frames, and the silent break that only this instrument can see.
 *
 * ⭐ Why these are worth more than `MR00`–`MR03`. Those run on a generated
 * checkerboard and answer "does a mesh reach the plate at all". These answer "does
 * it reach the *right pixels*", against frames rendered from the example's own
 * export — which is the only claim that would catch a mesh drawn with its UVs
 * transposed, its triangles wound the other way, or its deform applied to the
 * wrong vertices.
 */
function runMeshCheckSuite(): number | null {
  console.log('\n── rigc check on meshes (fixture: the rung 6 transcription vs rung 6 reference frames) ──');
  if (!existsSync(MESH_IMAGES) || !existsSync(join(MESH_FRAMES, 'frames.json'))) {
    console.log('  SKIP  the mesh check self-checks did not run.');
    console.log(`          expected art at   ${MESH_IMAGES}`);
    console.log(`          expected frames at ${MESH_FRAMES}/frames.json`);
    console.log('          run `bun run fetch-examples`.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — the mesh rasteriser was never measured.');
    return null;
  }
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): number => reportCase(name, ok, detail, why);

  const rigText = readFileSync(join(MESH_TRANSCRIPTION, '6-arcs-pro.rig.json'), 'utf8');
  const faithful = compileMeshTranscription(null);
  const faithfulReport = checkAgainstFrames({ ...faithful, framesDir: MESH_FRAMES });
  const f = checkExtremes(faithfulReport);
  const fd = meshDrift(faithfulReport);
  // The colour residual is the atlas resampling and nothing else — the reference
  // frames come from the example's packed page, which ships at `scale: 0.5`, and
  // the candidate is compiled from the loose full-size PNGs beside it.
  bad += say(
    'MR05_A_FAITHFUL_MESH_RIG_LANDS_ON_THE_REFERENCE',
    f.sets === 2 && fd.median < 0.5 && fd.worst < 3 && f.meanMae < 6,
    `${fd.samples} mesh-slot drifts: median ${fd.median.toFixed(2)}px, worst ${fd.worst.toFixed(2)}px; ` +
      `union MAE ${f.meanMae.toFixed(2)}, whole-frame ${f.frameMae.toFixed(2)}`,
    'a rasteriser that draws meshes in roughly the right place is not the same as one that draws them right',
  );

  // MR06. The rebind used to arrive silently and `check` was the only instrument
  // that could see it. It is now refused at compile, by name, so the control
  // moved one gate earlier — it asserts a REFUSAL rather than a loud reading.
  let refusal = '';
  try {
    compileMeshTranscription(rawShiftedMeshWeights(rigText, false));
  } catch (err) {
    refusal = (err as Error).message;
  }
  bad += say(
    'MR06_A_SILENTLY_REBOUND_MESH_IS_REFUSED',
    refusal.includes('boneIndexing'),
    refusal ? `refused: ${refusal.split(' — ')[0]}` : 'the compiler accepted a raw index run with no boneIndexing flag',
    'a weighted run whose bone indexes the spec never wrote is a rebinding waiting to happen; it has to be asked for out loud',
  );

  // MR07. The escape hatch still costs what it always cost. Green gate first, or
  // the control proves nothing: the point is that the file is valid Spine 4.3 and
  // plays a different shot, which is why `check` exists.
  const shifted = compileMeshTranscription(rawShiftedMeshWeights(rigText, true));
  const gate = validate({
    skeletonText: shifted.skeletonText,
    atlasText: shifted.atlasText,
    atlasDir: shifted.atlasDir,
    modelText: shifted.modelText,
    profile: 'spine',
  });
  const shiftedReport = checkAgainstFrames({ ...shifted, framesDir: MESH_FRAMES });
  const sd = meshDrift(shiftedReport);
  const s2 = checkExtremes(shiftedReport);
  bad += say(
    'MR07_THE_RAW_INDEXING_ESCAPE_HATCH_STILL_COSTS_SILENCE',
    gate.failures.length === 0 && sd.worst > fd.worst * 3 && s2.meanMae > f.meanMae * 2,
    gate.failures.length === 0
      ? `gate green, mesh drift ${sd.worst.toFixed(1)}px against a faithful ${fd.worst.toFixed(2)}px, ` +
          `union MAE ${s2.meanMae.toFixed(1)} against ${f.meanMae.toFixed(1)}`
      : `the shifted rig did not pass the gate — [${gate.failures.map((x) => x.assertion).join(', ')}] fired, ` +
          'so this measures the gate rather than check',
    '"boneIndexing": "raw" opts back into index binding, and the gate still cannot see a rebind under it',
  );

  // MR08. #44: the transcription is correct foreign geometry, and the DEFAULT
  // profile has to say so. The generator-topology assertions have nothing to
  // measure on a mesh rigc did not build, and nothing to measure is a SKIP.
  const faithfulGate = validate({
    skeletonText: faithful.skeletonText,
    atlasText: faithful.atlasText,
    atlasDir: faithful.atlasDir,
    modelText: faithful.modelText,
    profile: 'rig-play',
    rig: faithful.rig,
  });
  const skipped = new Map(faithfulGate.skipped.map((x) => [x.assertion, x.reason]));
  const topology = ['A21_MESH_RIM_PINNED', 'A28_RIBBON_ROWS_SHARE_WEIGHTS'];
  const missing = topology.filter((name) => !skipped.has(name));
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of two
  // went unread and the row it belongs on already exists — the repair is to
  // print what each rule DID rather than to assert the SKIP the verdict is
  // asking about. Planted with A21's authored-geometry skip clause disabled so
  // it records a vacuous pass instead, the old sentence printed
  // `A21_MESH_RIM_PINNED SKIP (undefined…)`: the word SKIP typed into the line
  // and the `…` the truncation of `undefined`, on the one run where the vacuous
  // pass this control exists to refuse was standing. The reading is spelled
  // INLINE so the sweep can see the repair.
  bad += say(
    'MR08_AUTHORED_MESHES_SKIP_THE_GENERATOR_TOPOLOGY_RULES',
    faithfulGate.failures.length === 0 && missing.length === 0,
    `${
      faithfulGate.failures.length === 0
        ? 'green under rig-play'
        : `${faithfulGate.failures.length} failure(s) on correct foreign geometry: ` +
          `[${[...new Set(faithfulGate.failures.map((x) => x.assertion))].join(', ')}]`
    }; ${topology
      .map((n) => (missing.includes(n) ? `${n} did NOT skip` : `${n} SKIP (${skipped.get(n)?.slice(0, 48)}…)`))
      .join('; ')}`,
    'an assertion that calls correct foreign data broken is worse than one that says it has nothing to measure',
  );

  // --- per-frame change fidelity (issue #53) ------------------------------
  //
  // These three live on this fixture because rung 6's frames are the only set in
  // the corpus that HOLDS STILL: the reference is pixel-identical across f64-f67
  // and then changes by three pixels at f68, a one-frame reveal. Everything else
  // in the ladder moves every frame, and a measure about held poses and one-frame
  // events cannot be controlled on frames that never hold and never blink.
  //
  // Both mutants below are the run's own two defects (LOOP.md §10). Both are green
  // at the gate, both leave `diff`'s structural measures where they were, and both
  // leave the aggregate union MAE unmoved — which is the whole reason the per-frame
  // change columns exist. MR09 asserts the fixture actually contains the rhythm the
  // other two break, so that "no disagreements" is a result rather than a vacuum.
  const rhythm = referenceRhythm(faithfulReport);
  const faithfulChanges = changeDisagreements(faithfulReport);
  bad += say(
    'MR09_A_FAITHFUL_RIG_MOVES_WHEN_THE_REFERENCE_MOVES',
    rhythm.held > 0 && rhythm.moved > 0 && faithfulChanges.length === 0,
    `the reference holds still across ${rhythm.held} adjacent pair(s) and moves across ${rhythm.moved} ` +
      `(smallest ${rhythm.smallest} px); the transcription disagrees on ${faithfulChanges.length}`,
    'a measure of held poses proves nothing on frames that never hold — the fixture has to contain the rhythm',
  );

  const sloped = slopeThroughAPlateau(meshMotionText());
  const slopedReport =
    sloped === null ? null : checkAgainstFrames({ ...compileMeshTranscription(null, sloped), framesDir: MESH_FRAMES });
  const slopedChanges = slopedReport === null ? [] : changeDisagreements(slopedReport);
  const brokePlateau = slopedChanges.filter((c) => c.change.verdict === 'moves' && c.change.reference === 0);
  const slopedMae = slopedReport === null ? 0 : checkExtremes(slopedReport).meanMae;
  bad += say(
    'MR10_A_HELD_POSE_THAT_IS_NOT_HELD_IS_NAMED',
    slopedReport !== null && brokePlateau.length > 0 && Math.abs(slopedMae - f.meanMae) < 0.1,
    slopedReport === null
      ? 'the fixture has no rotation track to carry past its last key'
      : `${brokePlateau.length} frame(s) named (${brokePlateau
          .map((c) => `f${String(c.index).padStart(4, '0')} ${c.change.candidate}px vs 0`)
          .join(', ')}) while the union MAE stays ${slopedMae.toFixed(2)} against a faithful ${f.meanMae.toFixed(2)}`,
    'greedy key reduction may slope a line through a plateau inside its own tolerance, and the aggregate cannot see it',
  );

  const withoutReveal = dropAOneFrameReveal(meshMotionText());
  const revealReport =
    withoutReveal === null
      ? null
      : checkAgainstFrames({ ...compileMeshTranscription(null, withoutReveal), framesDir: MESH_FRAMES });
  const revealChanges = revealReport === null ? [] : changeDisagreements(revealReport);
  const missedReveal = revealChanges.filter((c) => c.change.verdict === 'holds' && c.change.candidate === 0);
  const revealMae = revealReport === null ? 0 : checkExtremes(revealReport).meanMae;
  bad += say(
    'MR11_A_ONE_FRAME_EVENT_THAT_NEVER_FIRED_IS_NAMED',
    revealReport !== null && missedReveal.length > 0 && Math.abs(revealMae - f.meanMae) < 0.1,
    revealReport === null
      ? 'the fixture has no attachment timeline to drop'
      : `${missedReveal.length} frame(s) named (${missedReveal
          .map((c) => `f${String(c.index).padStart(4, '0')} 0px vs ${c.change.reference}`)
          .join(', ')}) while the union MAE stays ${revealMae.toFixed(2)} against a faithful ${f.meanMae.toFixed(2)}`,
    'a reveal that lands past the last sample never happens, and every structural measure reads it as present',
  );

  return bad;
}

export { runMeshCheckSuite };
