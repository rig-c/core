import { refusal } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase } from '../support/report.ts';
import { validate } from '../support/supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import { posableFromText } from '../../src/render.ts';
import { ClippingAttachment, BoundingBoxAttachment } from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAlphaClipSuite } from './polygon/alpha-clip.ts';
import { runStageBoxCases } from './polygon/stage-box.ts';
import { runAxesCases } from './polygon/axes.ts';

const POLYGON_RIG = {
  skins: {
    default: {
      block: { block: { image: 'block.png' } },
      marker: {
        marker: { image: 'marker.png' },
        marker_bb: { type: 'boundingbox', vertexCount: 4, vertices: [0, 0, 12, 0, 12, 8, 0, 8], color: 'ce3a3aff' },
        marker_clip: { type: 'clipping', end: 'marker', vertexCount: 3, vertices: [0, 0, 20, 0, 0, 20] },
      },
    },
  },
};

const POLYGON_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'static_probe',
  cut: 'static_probe',
  easings: {},
  animations: {},
};

function runPolygonSuite(): number {
  const dirs = writeProbeRig(POLYGON_RIG);
  let bad = 0;
  console.log('\n── bounding boxes and clipping (self-contained) ──');
  bad += runAlphaClipSuite();
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(POLYGON_MOTION, null, 2)}\n`);
  const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  const gate = validate({
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir: dirs.outDir,
    declaredDurations: built.declaredDurations,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    rig: built.rig,
    profile: 'spine',
  });
  say(
    'CONTROL_A_RIG_WITH_A_BOX_AND_A_CLIP_IS_GREEN',
    gate.failures.length === 0 && gate.passed.includes('A33_VERTEX_ATTACHMENT_GEOMETRY'),
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran; A33 ${gate.passed.includes('A33_VERTEX_ATTACHMENT_GEOMETRY') ? 'ran' : 'did NOT run'}`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'neither type draws a pixel, so every other check in this repository is blind to both — this is the only one that is not',
  );

  const policy = validate({
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir: dirs.outDir,
    declaredDurations: built.declaredDurations,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    rig: built.rig,
    profile: 'rig-play',
  });
  // Until issue #1404 this case held the opposite: `A11_NO_CLIPPING_ATTACHMENTS`
  // refused the clip under the opt-in profile, for a renderer that skipped clips
  // silently. The player `rig-play` names draws them in both modes, so A11 is
  // retired and the same build is green under both rulebooks.
  say(
    'PG01_the_same_rig_is_green_under_rig_play_too',
    policy.failures.length === 0,
    policy.failures.length === 0
      ? `${policy.passed.length} assertions ran under rig-play, none failed`
      : `[${policy.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a clipping attachment is valid Spine and the player the opt-in profile names draws it (issue #1404), so no rulebook refuses it',
  );

  const posable = posableFromText(built.skeletonText, built.atlasText, dirs.outDir);
  const skin = posable.data.findSkin('default');
  const box = skin?.getAttachment(posable.data.findSlot('marker')!.index, 'marker_bb');
  say(
    'PG02_the_bounding_box_loads_back_with_its_polygon',
    box instanceof BoundingBoxAttachment &&
      box.worldVerticesLength === 8 &&
      !box.bones &&
      [...box.vertices].join(',') === '0,0,12,0,12,8,0,8',
    box instanceof BoundingBoxAttachment
      ? `worldVerticesLength ${box.worldVerticesLength}, vertices [${[...box.vertices].join(', ')}]`
      : `the skin returned ${box === null || box === undefined ? 'nothing' : box.constructor.name}`,
    'a box that loaded with zero vertices is indistinguishable from a correct one everywhere except here',
  );

  const clip = skin?.getAttachment(posable.data.findSlot('marker')!.index, 'marker_clip');
  say(
    'PG03_the_clip_loads_back_pointing_at_its_end_slot',
    clip instanceof ClippingAttachment && clip.endSlot?.name === 'marker' && clip.worldVerticesLength === 6,
    clip instanceof ClippingAttachment
      ? `endSlot ${clip.endSlot ? `"${clip.endSlot.name}"` : 'null'}, worldVerticesLength ${clip.worldVerticesLength}`
      : `the skin returned ${clip === null || clip === undefined ? 'nothing' : clip.constructor.name}`,
    'findSlot returns null on a miss and the parser assigns it, so "ends nowhere" has to be told apart from "ends here"',
  );

  // --- the refusals ---------------------------------------------------------
  const weighted = writeProbeRig({
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: {
          marker: { image: 'marker.png' },
          marker_bb: {
            type: 'boundingbox',
            vertexCount: 3,
            weights: [
              [{ bone: 'block', x: 0, y: 0, weight: 1 }],
              [{ bone: 'block', x: 12, y: 0, weight: 1 }],
              [{ bone: 'no_such_bone', x: 12, y: 8, weight: 1 }],
            ],
          },
        },
      },
    },
  });
  const unknownBone = refusal(weighted, POLYGON_MOTION);
  say(
    'PG04_a_weighted_box_binding_an_unknown_bone_is_refused',
    unknownBone !== null && unknownBone.includes('which the rig does not declare as a bone'),
    unknownBone === null ? 'the compile went through' : `refused with: ${unknownBone}`,
    'the polygon shares the mesh’s by-name encoder, so it inherits the refusal issue #45 was filed for',
  );

  const deferred = writeProbeRig({
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: { marker: { image: 'marker.png' }, marker_pt: { type: 'point', x: 1, y: 2 } },
      },
    },
  });
  const notImplemented = refusal(deferred, POLYGON_MOTION);
  say(
    'PG05_a_deferred_attachment_type_says_why_it_is_deferred',
    notImplemented !== null &&
      notImplemented.includes('rigc does not emit it yet') &&
      notImplemented.includes('benchmark corpus'),
    notImplemented === null ? 'the compile went through' : `refused with: ${notImplemented}`,
    'a NotImplementedError is a promise about the failure mode, and a deferral without its reason is a wall (issue #5)',
  );

  // --- PG06..PG10: the stage as a bounding box (issue #1168) ---------------
  //
  // A rig that asks (`skeleton.stageBox`) carries its stage in the Spine files
  // as a bounding box `compile` writes from the stage; A50 holds it to the
  // stage on both suppliers. The probe is this suite's own rig with a slot on
  // the root, so every number below is read off the probe, not written here.
  runStageBoxCases(POLYGON_MOTION, say);

  // --- AX01..AX06: bones declared to share an axis (issue #1351) -----------
  runAxesCases(say);

  return bad;
}

export { runPolygonSuite };
