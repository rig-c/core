import { join } from 'node:path';
import { compile, CompileError } from '../../../src/compile.ts';
import { Plate } from '../../../tools/plate.ts';
import { buildContourRig, CONTOUR_H, CONTOUR_W, contourRefusal, DEPTH_Z_SCALE } from '../../support/contour-probes.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { DEPTH_DEGREES, depthMotion } from './depth-sheet.ts';
import type { Say } from './shared.ts';

export function checkSoftMask(say: Say): void {
  // --- the soft region, and why it is painted (issue #382) -----------------
  //
  // A physics constraint answers an impact over exactly the vertices a mask
  // says are soft.
  //
  // 🚨 This was a DEPTH THRESHOLD for one day. It is not, and the reason is the
  // whole point of these cases: softness and prominence are different
  // properties of a drawing. The most prominent thing on a face is the nose,
  // and a nose does not wobble. A threshold produced a plausible region that
  // gated green and carried the wrong pixels, which is exactly the silence this
  // compiler exists to convert into a refusal — arrived at by reaching for a
  // number that happened to already be in the manifest.
  const softRig = (soft: Record<string, unknown> | undefined) => ({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'grid', cols: 7, rows: 7, ...(soft ? { soft } : {}) },
  });
  const SOFT_BONES = [{ name: 'wobble', parent: 'blob', x: 0, y: 0 }];
  const SOFT_ART = { softmask: { kind: 'softmask' as const }, bones: SOFT_BONES };
  {
    const build = buildContourRig(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), SOFT_ART);
    const report = build.result.meshes[0].soft;
    // Read the weights off the ARTIFACT: every vertex closes at 1 across at
    // most the two declared bones, some vertex fully carried, some untouched —
    // a mask that carried everything, or nothing, would still load and gate.
    interface EmittedRig {
      bones: Array<{ name: string }>;
      skins: Array<{ attachments: { blob: { blob: { vertices: number[] } } } }>;
    }
    const emitted = JSON.parse(build.result.skeletonText) as EmittedRig;
    const run = emitted.skins[0].attachments.blob.blob.vertices;
    const perVertex: Array<Array<{ bone: number; weight: number }>> = [];
    for (let i = 0; i < run.length; ) {
      const n = run[i++];
      const influences: Array<{ bone: number; weight: number }> = [];
      for (let k = 0; k < n; k++) {
        influences.push({ bone: run[i], weight: run[i + 3] });
        i += 4;
      }
      perVertex.push(influences);
    }
    let closed = 0;
    let carried = 0;
    let still = 0;
    let stranger = 0;
    for (const vertex of perVertex) {
      let sum = 0;
      let onWobble = 0;
      for (const { bone, weight } of vertex) {
        const name = emitted.bones[bone].name;
        if (name !== 'blob' && name !== 'wobble') stranger++;
        if (name === 'wobble') onWobble += weight;
        sum += weight;
      }
      if (Math.abs(sum - 1) < 1e-4) closed++;
      if (onWobble >= 1 - 1e-6) carried++;
      else if (onWobble <= 1e-6) still++;
    }
    say(
      'SF01_A_PAINTED_MASK_CARRIES_ITS_REGION_AND_LEAVES_THE_REST_PINNED',
      closed === perVertex.length && stranger === 0 && carried > 0 && still > 0 && report?.bone === 'wobble',
      `${perVertex.length} vertices: ${carried} carried by "wobble", ${still} still on the slot bone, ` +
        `${perVertex.length - carried - still} in the painted falloff; ` +
        // ⚠️ `all ${closed}` was printed whatever `closed` was (issue #638), so a
        // run where some vertex did not close at 1 said `all` over the count that
        // refuted it — with the total four words earlier on the same line.
        `${closed === perVertex.length ? `all ${closed}` : `only ${closed} of ${perVertex.length}`} close at 1, ` +
        `${stranger} stranger bones; the report says bone=${report?.bone} carried=${report?.carried} ` +
        `ramped=${report?.ramped} mask=${report?.mask}`,
      'both ends have to be measured, not the total: a mask that carried every vertex, or none, still produces a mesh that loads and gates',
    );
  }
  {
    const softRefusals: Array<[string, string | null, string]> = [
      [
        'a bone the rig does not declare',
        contourRefusal(softRig({ bone: 'nowhere', mask: 'blob_soft.png' }), SOFT_ART),
        'which this rig does not declare',
      ],
      [
        "the slot's own bone, which moves nothing",
        contourRefusal(softRig({ bone: 'blob', mask: 'blob_soft.png' }), SOFT_ART),
        'moves nothing',
      ],
      [
        'a mask that is black everywhere',
        contourRefusal(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), {
          softmask: { kind: 'flat', level: 0 },
          bones: SOFT_BONES,
        }),
        'carries no vertex',
      ],
      [
        'a colour mask',
        contourRefusal(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), {
          softmask: { kind: 'colour' },
          bones: SOFT_BONES,
        }),
        'is not greyscale',
      ],
      [
        "a mask that is not the part's size",
        contourRefusal(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), {
          softmask: { kind: 'softmask', width: CONTOUR_W / 2, height: CONTOUR_H / 2 },
          bones: SOFT_BONES,
        }),
        'and the part is',
      ],
      [
        'a mask that is not on disk',
        contourRefusal(softRig({ bone: 'wobble', mask: 'no_such_mask.png' }), SOFT_ART),
        'is not at',
      ],
    ];
    const missed = softRefusals.filter(([, got, want]) => got === null || !got.includes(want));
    say(
      'SF02_THE_SIX_WAYS_A_SOFT_REGION_CAN_MOVE_NOTHING_ARE_REFUSED_BY_NAME',
      missed.length === 0,
      missed.length === 0
        ? softRefusals.map(([label]) => label).join('; ')
        : missed.map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`).join(' | '),
      'each of these compiles to a mesh that loads, draws and gates — and wobbles nothing, which is the silence a physics constraint is least likely to be checked for',
    );
  }
  {
    // ⭐ #382's "two thirds of one", made whole (issue #389). ONE attachment
    // carrying both of the things rigc states about a depth pass: the ANGLE the
    // raised surface turns through, as a depth-driven `yaw`, and the IMPACT the
    // soft part answers, as a painted mask handing its region to a bone a
    // physics constraint wobbles. Until #389 those could not ride one attachment
    // — the mask puts two bones on the vertices in its falloff, and a
    // `transform` key was refused on any attachment that had one — and this case
    // asserted the refusal.
    //
    // What it has to demonstrate is the COMBINATION rather than the absence of a
    // refusal, so all four halves are read off the artifact: the mask really did
    // blend two bones, the turn key really is measured in influences rather than
    // in vertices, the physics constraint really is on the carrying bone, and
    // the whole thing gates green.
    const both = buildContourRig(
      {
        type: 'mesh',
        image: 'blob.png',
        generator: {
          kind: 'grid',
          cols: 7,
          rows: 7,
          depth: { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE },
          soft: { bone: 'wobble', mask: 'blob_soft.png' },
        },
      },
      {
        depth: { kind: 'ramp' },
        softmask: { kind: 'softmask' },
        bones: SOFT_BONES,
        // The physics table lives in the MOTION spec, which is where
        // `result.physics` — and therefore `drivesMesh` — comes from.
        motion: {
          ...depthMotion(DEPTH_DEGREES),
          physics: { wobble_settle: { bone: 'wobble', x: 0.5, y: 0.5, inertia: 0.55, strength: 90, damping: 0.8, mass: 1, mix: 1 } },
        },
      },
    );
    interface CarriedRig {
      skins: Array<{ attachments: { blob: { blob: { vertices: number[]; uvs: number[] } } } }>;
      animations: { turn: { attachments: { default: { blob: { blob: { deform: Array<{ vertices?: number[] }> } } } } } };
    }
    const emitted = JSON.parse(both.result.skeletonText) as CarriedRig;
    const attachment = emitted.skins[0].attachments.blob.blob;
    const counts: number[] = [];
    for (let i = 0; i < attachment.vertices.length; ) {
      const n = attachment.vertices[i++];
      counts.push(n);
      i += n * 4;
    }
    const influences = counts.reduce((a, b) => a + b, 0);
    const blended = counts.filter((n) => n > 1).length;
    const run = emitted.animations.turn.attachments.default.blob.blob.deform[0].vertices ?? [];
    const gated = validate({
      skeletonText: both.result.skeletonText,
      atlasText: both.result.atlasText,
      atlasDir: both.opts.outDir,
      declaredDurations: both.result.declaredDurations,
      modelText: threadedModel(both.result, both.result.atlasText),
      rig: both.result.rig,
      profile: 'spine',
    });
    const wobbled = both.result.physics.filter((p) => p.bone === 'wobble' && p.drivesMesh);
    say(
      'SF03_A_CARRIED_MESH_TAKES_A_TURN_KEY_TOO',
      blended > 0 &&
        influences > counts.length &&
        run.length === influences * 2 &&
        wobbled.length === 1 &&
        gated.failures.length === 0,
      `${counts.length} vertices carrying ${influences} influences, ${blended} of them blended across two bones; the ` +
        `turn key's run is ${run.length} numbers, which is ${influences} pairs and not ${counts.length}; physics ` +
        `"${wobbled[0]?.name ?? '(none)'}" drives bone "${wobbled[0]?.bone ?? '(none)'}"; the gate reports ` +
        `${gated.failures.length} failure(s)`,
      'the angle a raised surface turns through and the impact a soft one answers are the two things rigc states ' +
        'about a depth pass, and one depth pass now buys both on one part; the run being measured in INFLUENCES is ' +
        'what says the model was pushed through each bone rather than written once per vertex',
    );
  }
  {
    const { dir, opts } = buildContourRig(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), SOFT_ART);
    const paint = (hidden: number, rightAlpha: number): void => {
      const mask = new Plate(CONTOUR_W, CONTOUR_H);
      for (let y = 0; y < CONTOUR_H; y++) for (let x = 0; x < CONTOUR_W; x++) {
        mask.set(x, y, x < CONTOUR_W / 2 ? [hidden, hidden, hidden, 0] : [255, 255, 255, rightAlpha]);
      }
      mask.writePng(join(dir, 'blob_soft.png'));
    };
    paint(0, 255);
    const black = compile(opts);
    paint(255, 128);
    const hidden = compile(opts);
    const expected = black.meshes[0].soft;
    const actual = hidden.meshes[0].soft;
    paint(255, 0);
    let refusal: string | undefined;
    try {
      compile(opts);
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      refusal = error.code;
    }
    say(
      'SF04_A_TRANSPARENT_MASK_PIXEL_SAMPLES_BLACK_EVEN_WITH_HIDDEN_WHITE_RGB',
      expected !== undefined && expected.carried > 0 && expected.ramped > 0 && actual?.digest === expected.digest &&
        actual.carried === expected.carried && actual.ramped === expected.ramped &&
        black.skeletonText === hidden.skeletonText && refusal === 'CE_COMPILE_SOFT_MASK_INERT',
      `transparent black / white: ${expected?.carried} / ${actual?.carried} carried, ${expected?.ramped} / ${actual?.ramped} ramped; fully transparent: ${refusal ?? 'compiled'}`,
      'the mask zeroes transparent RGB before bilinear sampling. Partially transparent white still supplies its full level',
    );
  }
}
