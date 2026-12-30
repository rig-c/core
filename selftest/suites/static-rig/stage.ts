import { type Options, ARTICULATED, optsForFixture } from '../../support/legacy-fixtures.ts';
import { stagelessOptionsFor } from '../../support/loose-packed-probes.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { stageFieldsOf } from '../../support/skeleton-probes.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { framingViewport, posableFromText } from '../../../src/render.ts';
import { Plate } from '../../../tools/plate.ts';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runStageDeclarationCases(say: StaticRigCaseReporter): void {
  // --- the stage a rig may state it does not have (issue #578) --------------
  //
  // Measured first, and it is the whole reason this exists: 12 of 12 editor
  // exports in `examples/` carry all four of `x`/`y`/`width`/`height`, and 37 of
  // 37 production exports carry none of them. `build` required the value anyway,
  // so a transcriber of the second kind had two moves — invent a number, which
  // nothing in this tree could then contradict, or refuse the file. `null` is
  // this spec's spelling for a stated absence wherever it has one, so the pair
  // states it here too, and the three cases below are the three readings that
  // have to stay apart: stated absent (builds, and emits a header with none of
  // the four), silent (refused, as before), and half-stated (refused by name).
  const stageless = writeProbeRig({ skeleton: { width: null, height: null } });
  // A14 is renderer policy, so it does not run at all under `spine` — a case
  // that read `skipped` under that profile would report a confident green for an
  // assertion nothing executed. Reaching it means gating under `rig-play`,
  // which also runs A19, so the art has to be able to draw a transparent pixel:
  // one corner of each part is cleared. That is the same fixture either way, so
  // the two gates below are two readings of one build rather than two builds.
  for (const part of ['block.png', 'marker.png']) {
    const plate = new Plate(6, 6);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) plate.set(x, y, x === 0 && y === 0 ? [0, 0, 0, 0] : [40, 60, 90, 255]);
    plate.writePng(join(stageless.dir, part));
  }
  const stagelessMotion = join(stageless.dir, 'probe.motion.json');
  writeFileSync(stagelessMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const stagelessOpts: Options = {
    rigPath: stageless.rigPath,
    motionPath: stagelessMotion,
    outDir: stageless.outDir,
    imagesDir: stageless.dir,
  };
  const stagelessBuild = compile(stagelessOpts);
  const stagelessGate = validate({
    skeletonText: stagelessBuild.skeletonText,
    atlasText: stagelessBuild.atlasText,
    atlasDir: stagelessOpts.outDir,
    declaredDurations: stagelessBuild.declaredDurations,
    modelText: threadedModel(stagelessBuild, stagelessBuild.atlasText),
    rig: stagelessBuild.rig,
    profile: 'spine',
  });
  const stagelessPolicy = validate({
    skeletonText: stagelessBuild.skeletonText,
    atlasText: stagelessBuild.atlasText,
    atlasDir: stagelessOpts.outDir,
    declaredDurations: stagelessBuild.declaredDurations,
    modelText: threadedModel(stagelessBuild, stagelessBuild.atlasText),
    rig: stagelessBuild.rig,
    profile: 'rig-play',
  });
  const stagelessHeader = (JSON.parse(stagelessBuild.skeletonText) as { skeleton: Record<string, unknown> }).skeleton;
  const stageKeys = ['x', 'y', 'width', 'height'].filter((k) => k in stagelessHeader);
  const stagelessA14 = stagelessPolicy.skipped.find((s) => s.assertion === 'A14_NO_FULL_FRAME_MESH');
  // `render` frames from the posed bounds and never reads the stage — the claim
  // the whole repair rests on, so it is measured rather than repeated. A
  // viewport at all means the box came from somewhere other than the header.
  const stagelessFrame = framingViewport(
    posableFromText(stagelessBuild.skeletonText, stagelessBuild.atlasText, stagelessOpts.outDir).data,
    256,
  );
  say(
    'S36_A_RIG_MAY_STATE_IT_HAS_NO_STAGE_AND_THE_HEADER_THEN_CARRIES_NONE_OF_IT',
    stagelessGate.failures.length === 0 &&
      stagelessPolicy.failures.length === 0 &&
      stagelessGate.passed.includes('A00_ROUNDTRIP_PARSE') &&
      stageKeys.length === 0 &&
      stagelessA14 !== undefined &&
      !stagelessPolicy.passed.includes('A14_NO_FULL_FRAME_MESH') &&
      stagelessFrame !== null,
    `the emitted header is {${Object.keys(stagelessHeader).join(', ')}}, so ${stageKeys.length === 0 ? 'no stage field survived' : `[${stageKeys.join(', ')}] survived`}; ` +
      `the gate ran ${stagelessGate.passed.length} assertion(s) with ${stagelessGate.failures.length} failure(s) under spine and ` +
      `${stagelessPolicy.passed.length} with ${stagelessPolicy.failures.length} under rig-play; ` +
      `A14 ${stagelessA14 ? `skipped: ${stagelessA14.reason}` : 'did not skip — it counted a 0x0 stage no mesh can span as a pass'}; ` +
      `render framed it at ${stagelessFrame ? `${stagelessFrame.width}x${stagelessFrame.height}px` : 'nothing at all'}`,
    'the compiler never invents a value that is not in the spec, and until now "there is no stage" was a thing the ' +
      'spec could not say — so the only two moves were a made-up number nothing measures or a file that cannot be ' +
      'transcribed. A14 has to SKIP rather than pass, or a rig with no stage would print the same green as one ' +
      'whose meshes were measured against a real box',
  );

  const silent = writeProbeRig({ skeleton: { fps: 30 } });
  const silentRefusal = refusal(silent, STATIC_MOTION);
  say(
    'S37_OMITTING_THE_STAGE_IS_STILL_REFUSED_BY_NAME',
    silentRefusal !== null && silentRefusal.includes('no stage size'),
    silentRefusal === null ? 'the compile went through with no stage stated anywhere' : silentRefusal,
    'silence and a statement must not compile alike: the whole value of `width: null` is that it is a CLAIM, and a ' +
      'spec that simply never mentioned a stage has made no claim at all',
  );

  const halfStated = refusal(writeProbeRig({ skeleton: { width: null, height: 64 } }), STATIC_MOTION);
  const originOnly = refusal(writeProbeRig({ skeleton: { x: 5, width: null, height: null } }), STATIC_MOTION);
  say(
    'S38_HALF_A_STAGE_STATEMENT_IS_REFUSED_RATHER_THAN_READ',
    halfStated !== null &&
      halfStated.includes('both extents or neither') &&
      originOnly !== null &&
      originOnly.includes('declares no stage'),
    `one extent null and the other a number: ${halfStated ?? 'compiled'}; an origin beside the absence: ${originOnly ?? 'compiled'}`,
    'which half was meant is not derivable from either shape, so reading one would be the compiler inventing the ' +
      'other — and an origin for a box that is not there is a header no export carries',
  );
}

function runStageCropCases(say: StaticRigCaseReporter): void {
  // --- S90: a stated absence beats a manifest's crop (issue #714) ----------
  //
  // AUTHORING §3.1 has said since #578 that `"width": null, "height": null`
  // BEATS a manifest's crop, and nothing measured it: S36's probe has no
  // manifest, so the crop was never there to be beaten. The articulated fixture
  // states no stage of its own, so its crop IS its stage — which makes it the
  // one rig here where the precedence decides a byte.
  const root = buildRootIn(ARTICULATED.dir, 'rigc-stageless-crop-');
  const crop = (JSON.parse(readFileSync(ARTICULATED.manifestPath, 'utf8')) as { crop?: { w?: unknown; h?: unknown } }).crop;
  const stagedOpts: Options = { ...optsForFixture(ARTICULATED), outDir: join(root, 'staged') };
  mkdirSync(stagedOpts.outDir, { recursive: true });
  const stagelessOpts = stagelessOptionsFor(ARTICULATED, root, 'stageless');
  const staged = compile(stagedOpts);
  const stageless = compile(stagelessOpts);
  // The stage is the model's since issue #907 — the header carries the setup-pose bounding box.
  const stagedStage = staged.model.stage;
  const gate = validate({
    skeletonText: stageless.skeletonText,
    atlasText: stageless.atlasText,
    atlasDir: stagelessOpts.outDir,
    declaredDurations: stageless.declaredDurations,
    modelText: threadedModel(stageless, stageless.atlasText),
    rig: stageless.rig,
    profile: 'rig-play',
  });
  const bodyOf = (text: string): string => {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    delete parsed.skeleton;
    return JSON.stringify(parsed);
  };
  const cropProbes = [
    ...(typeof crop?.w === 'number' && typeof crop?.h === 'number'
      ? []
      : ['the fixture\'s manifest states no crop, so there is nothing for the absence to beat']),
    ...(stagedStage?.width === crop?.w && stagedStage?.height === crop?.h
      ? []
      : [`the fixture's own build states the stage ${String(stagedStage?.width)}x${String(stagedStage?.height)}, not its crop — the crop is not its stage and this case measures no precedence`]),
    ...(stageFieldsOf(stageless.skeletonText).length === 0
      ? []
      : [`the stageless build still carries [${stageFieldsOf(stageless.skeletonText).join(', ')}] — the crop won over the stated absence`]),
    ...gate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`),
    ...(gate.skipped.some((s) => s.assertion === 'A14_NO_FULL_FRAME_MESH') ? [] : ['A14 did not SKIP on the stageless build']),
    ...(stageless.atlasText === staged.atlasText ? [] : ['the atlas moved, and the stage is not an atlas fact']),
    ...(bodyOf(stageless.skeletonText) === bodyOf(staged.skeletonText)
      ? []
      : ['something outside the header moved between the two builds, and the stage is only a header fact']),
  ];
  const cropHeld = cropProbes.length === 0;
  say(
    'S90_A_STATED_ABSENCE_BEATS_THE_MANIFEST_CROP_AND_MOVES_NOTHING_BUT_THE_HEADER',
    cropHeld,
    probeDetail(
      cropHeld,
      cropProbes,
      `the fixture's crop ${String(crop?.w)}x${String(crop?.h)} is its stage when the rig states none; with ` +
        `\`"width": null, "height": null\` the header is {${Object.keys(JSON.parse(stageless.skeletonText).skeleton).join(', ')}}, ` +
        `the gate ran ${gate.passed.length} assertion(s) with 0 failures under rig-play and A14 skipped, and ` +
        'the atlas and every section below the header are the staged build\'s, byte for byte',
      (count) => `${count} thing(s) the stated absence did not do against a crop:`,
    ),
    'the rig spec is where a claim about the skeleton is made and the manifest records what the art measured, ' +
      'so a claim beats a record — AUTHORING §3.1 said so and no case put a crop in front of it. The body ' +
      'comparison is the half that keeps the claim narrow: a stage is four header fields, so declaring none ' +
      'may move those and nothing else',
  );
}

export { runStageDeclarationCases, runStageCropCases };
