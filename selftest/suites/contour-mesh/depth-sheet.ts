import {
  buildContourRig,
  CONTOUR_ATTACHMENT,
  CONTOUR_H,
  CONTOUR_MARGIN,
  CONTOUR_MOTION,
  CONTOUR_TOLERANCE,
  CONTOUR_W,
  contourRefusal,
  DEPTH_FLAT_LEVEL,
  DEPTH_Z_SCALE,
  loadedContourMesh,
  type ContourBuild,
} from '../../support/contour-probes.ts';
import { runCli } from '../../support/run-cli.ts';
import { CompileError } from '../../../src/compile.ts';
import { contourPointsOf, type Say } from './shared.ts';

/** The turn the depth cases project, in degrees. */
export const DEPTH_DEGREES = 18;

export const depthMotion = (degrees: number): Record<string, unknown> => ({
  ...CONTOUR_MOTION,
  animations: {
    turn: {
      duration: 1,
      tracks: [],
      deform: [
        {
          slot: 'blob',
          attachment: 'blob',
          keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees } }],
        },
      ],
    },
  },
});

export function checkDepthSheet(say: Say): void {
  // --- a depth map instead of a cylinder (issue #382) ----------------------
  //
  // DP01–DP03 recover the sampled depths from the emitted yaw key by inverting
  // its projection. The emitted values expose mistakes in the sampler.
  const depthAttachment = (depth: Record<string, unknown>): Record<string, unknown> => ({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE, margin: CONTOUR_MARGIN, maxVertices: 48, depth },
  });

  /**
   * Every vertex's z, recovered from the emitted deform run.
   *
   * `dx = x·(cos t − 1) − z·sin t` with `about` unstated, so `z` falls out as
   * `(x·(cos t − 1) − dx) / sin t`. Both `x` and `dx` are read out of
   * `skeleton.json` — the weighted vertex run gives the bind-space x, the
   * deform key gives the offset — which is what makes this a measurement of the
   * ARTIFACT rather than a restatement of the report.
   */
  const recoverDepths = (skeletonText: string, degrees: number): number[] => {
    // Typed to exactly the two paths this reads. A cast to `any` here would let
    // a rename anywhere along either path go through as `undefined` and come
    // back as NaN, without a type check on either read.
    interface EmittedSkeleton {
      skins: Array<{ attachments: { blob: { blob: { vertices: number[] } } } }>;
      animations: {
        turn: { attachments: { default: { blob: { blob: { deform: Array<{ vertices: number[] }> } } } } };
      };
    }
    const skel = JSON.parse(skeletonText) as EmittedSkeleton;
    const run = skel.skins[0].attachments.blob.blob.vertices;
    const xs: number[] = [];
    for (let i = 0; i < run.length; ) {
      const n = run[i++];
      if (n !== 1) throw new Error(`a depth case emitted a vertex with ${n} influences; these are pinned meshes`);
      xs.push(run[i + 1]);
      i += 4;
    }
    const offsets = skel.animations.turn.attachments.default.blob.blob.deform[0].vertices;
    const rad = (degrees * Math.PI) / 180;
    const cosMinus1 = Math.cos(rad) - 1;
    const sin = Math.sin(rad);
    return xs.map((x, v) => (x * cosMinus1 - offsets[2 * v]) / sin);
  };

  const flatBuild = buildContourRig(
    depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }),
    { depth: { kind: 'flat' }, motion: depthMotion(DEPTH_DEGREES) },
  );
  const flatZ = recoverDepths(flatBuild.result.skeletonText, DEPTH_DEGREES);
  // 51/255 · 50 = 10, exactly, at every vertex — the sheet is one level and
  // bilinear sampling of a constant is that constant wherever it lands.
  const flatWant = (DEPTH_FLAT_LEVEL / 255) * DEPTH_Z_SCALE;
  const flatWorst = flatZ.reduce((m, z) => Math.max(m, Math.abs(z - flatWant)), 0);
  say(
    'DP01_A_FLAT_DEPTH_SHEET_PUTS_ITS_STATED_Z_ON_EVERY_VERTEX',
    flatZ.length > 0 && flatWorst < 1e-4,
    `${flatZ.length} vertices, each recovered from the emitted turn at z=${flatWant} (worst error ${flatWorst.toExponential(2)})`,
    'the whole chain — sheet, near, tone, zScale, the key — collapses to one number on a constant sheet, so a wrong step anywhere in it moves this off 10',
  );

  const rampBuild = buildContourRig(
    depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }),
    { depth: { kind: 'ramp' }, motion: depthMotion(DEPTH_DEGREES) },
  );
  const rampZ = recoverDepths(rampBuild.result.skeletonText, DEPTH_DEGREES);
  const rampPoints = contourPointsOf(loadedContourMesh(rampBuild).mesh);
  // The sheet rises with x, so the leftmost vertex has to come back nearer the
  // far end and the rightmost nearer the near end. A sampler that ignored the
  // position — or read the map transposed — passes DP01 and fails this.
  let leftV = 0;
  let rightV = 0;
  rampPoints.forEach(([x], v) => {
    if (x < rampPoints[leftV][0]) leftV = v;
    if (x > rampPoints[rightV][0]) rightV = v;
  });
  const rampSpread = Math.max(...rampZ) - Math.min(...rampZ);
  say(
    'DP02_A_RAMPED_SHEET_GIVES_EACH_VERTEX_ITS_OWN_Z_IN_THE_DIRECTION_THE_SHEET_RISES',
    rampZ[leftV] < rampZ[rightV] && rampSpread > DEPTH_Z_SCALE * 0.5,
    `leftmost vertex (x=${rampPoints[leftV][0]}) z=${rampZ[leftV].toFixed(3)} < rightmost (x=${rampPoints[rightV][0]}) ` +
      `z=${rampZ[rightV].toFixed(3)}; spread ${rampSpread.toFixed(3)} over ${rampZ.length} vertices`,
    'per-vertex depth is the entire feature, and a cylinder cannot produce a monotone ramp across a concave outline',
  );

  const blackBuild = buildContourRig(
    depthAttachment({ image: 'blob_depth.png', near: 'black', zScale: DEPTH_Z_SCALE }),
    { depth: { kind: 'ramp' }, motion: depthMotion(DEPTH_DEGREES) },
  );
  const blackZ = recoverDepths(blackBuild.result.skeletonText, DEPTH_DEGREES);
  // near: black is the same sheet read the other way round, so every vertex has
  // to land at zScale − its white reading. Stated as an identity rather than as
  // "the order flips", because the order flipping is also what a sign error does.
  const blackWorst = blackZ.reduce((m, z, v) => Math.max(m, Math.abs(z - (DEPTH_Z_SCALE - rampZ[v]))), 0);
  say(
    'DP03_NEAR_BLACK_READS_THE_SAME_SHEET_AS_ZSCALE_MINUS_THE_WHITE_READING',
    blackWorst < 1e-4,
    `${blackZ.length} vertices, worst departure from zScale − z_white: ${blackWorst.toExponential(2)}`,
    'both conventions are in use and a sheet read with the wrong one turns the part inside out with every gate still green, so the convention has to do exactly this and nothing else',
  );

  const depthRefusals: Array<[string, string | null, string]> = [
    [
      'a sheet cut to the art, which covers none of a contour mesh\'s vertices',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'tight' },
      }),
      'does not cover',
    ],
    [
      'a colour sheet',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'colour' },
      }),
      'is not greyscale',
    ],
    [
      'a sheet that is not the part\'s size',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'flat', width: CONTOUR_W / 2, height: CONTOUR_H / 2 },
      }),
      'the part is',
    ],
    [
      'a zScale of zero',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: 0 }), { depth: { kind: 'flat' } }),
      'positive number',
    ],
    [
      'a contrast of zero, which describes a flat part',
      contourRefusal(
        depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE, contrast: 0 }),
        { depth: { kind: 'ramp' } },
      ),
      'collapses the range',
    ],
    [
      'a near the sheet does not have a convention for',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'grey', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'flat' },
      }),
      'it is "white" or "black"',
    ],
    [
      'a key that says depth: true beside a radius',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'flat' },
        motion: {
          ...CONTOUR_MOTION,
          animations: {
            turn: {
              duration: 1,
              tracks: [],
              deform: [
                {
                  slot: 'blob',
                  attachment: 'blob',
                  keys: [{ t: 1, transform: { kind: 'yaw', depth: true, radius: 40, degrees: DEPTH_DEGREES } }],
                },
              ],
            },
          },
        },
      }),
      'two answers to how far forward',
    ],
    [
      'a key that says depth: true on an attachment that named no sheet',
      contourRefusal(CONTOUR_ATTACHMENT, { motion: depthMotion(DEPTH_DEGREES) }),
      'this attachment has no depth map',
    ],
  ];
  const depthMissed = depthRefusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'DP04_THE_EIGHT_WAYS_A_DEPTH_MAP_CAN_BE_SILENTLY_WRONG_ARE_REFUSED_BY_NAME',
    depthMissed.length === 0,
    depthMissed.length === 0
      ? depthRefusals.map(([label]) => label).join('; ')
      : depthMissed
          .map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`)
          .join(' | '),
    'every one of these compiles to a plausible number with correct arithmetic behind it — the coverage case is the loudest, since a sheet cut to the art gives the whole rim the background depth and folds the silhouette away from the turn',
  );

  // --- a sheet that is opaque everywhere, and the count that replaced the
  //     silence (issue #449) ---------------------------------------------
  //
  // 🚨 The gap these cases cover. The coverage refusal above is gated on
  // the sheet having a transparent texel somewhere, so a sheet that is opaque
  // EVERYWHERE — which is what monocular depth estimation produces, a
  // full-frame render with the background in it — skipped it entirely. One
  // depth field stored two ways was a named refusal in one and a green build
  // in the other, and `range` did not show it: a map that is half background
  // has exactly as full a range as one that is all subject.
  //
  // The fixture is chosen so that neither the answer nor the oracle is a
  // measured number:
  //
  //   - the art is a stated RECTANGLE rather than the blob, so "does the part
  //     draw here" is a predicate this file can evaluate itself;
  //   - every lattice vertex sits on a texel centre whose whole 2x2 bilinear
  //     footprint is on one side of that rectangle, so the footprint the
  //     compiler walks and the predicate at the vertex cannot disagree —
  //     which is what makes the count checkable at all;
  //   - the two lattices are the whole window and the interior, so the "some
  //     outside" and "none outside" answers are 56 and 0 and can never print
  //     the same figure.
  {
    /** The art: a rectangle whose edges avoid every lattice vertex's footprint. */
    const RECT = { x0: 20, x1: 78, y0: 12, y1: 54 };
    const rectArt = (x: number, y: number): boolean => x >= RECT.x0 && x < RECT.x1 && y >= RECT.y0 && y < RECT.y1;
    // One texel wider and taller than the blob's window, so both lattices below
    // divide the span evenly and land on texel centres: 96 = 8·12 and 64 = 8·8.
    const UNDRAWN_W = 97;
    const UNDRAWN_H = 65;
    /**
     * `writeDepthSheet`'s own `ramp`, written out here so the OPAQUE sheet and
     * the `tight` one carry byte-identical levels and differ only in alpha.
     * That the two really are one depth field is asserted below by digest, not
     * assumed from this line: `depthDigest` is taken over the levels alone.
     */
    const ramp = (x: number): number => Math.round((x / (UNDRAWN_W - 1)) * 255);
    const centresOn = (n: number, first: number, step: number, span: number): number[] =>
      Array.from({ length: n }, (_, i) => (first + step * i) / span);
    // Texel columns 0, 12 … 96 and rows 0, 8 … 64. Inside the rectangle: the
    // five columns 24 … 72 and the five rows 16 … 48.
    const wholeUs = centresOn(9, 0.5, 12, UNDRAWN_W);
    const wholeVs = centresOn(9, 0.5, 8, UNDRAWN_H);
    const innerUs = wholeUs.slice(2, 7);
    const innerVs = wholeVs.slice(2, 7);
    const undrawnRig = (us: number[], vs: number[], sheet: 'opaque' | 'tight') =>
      buildContourRig(
        {
          type: 'mesh',
          image: 'blob.png',
          generator: { kind: 'grid', us, vs, depth: { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE } },
        },
        {
          art: rectArt,
          width: UNDRAWN_W,
          height: UNDRAWN_H,
          invariants: { meshSlots: 1, meshTriangles: 200 },
          ...(sheet === 'opaque' ? { depthLevels: (x: number) => ramp(x) } : { depth: { kind: 'tight' as const } }),
        },
      );
    /** How many of a build's OWN emitted vertices sit on a texel the rectangle does not draw. */
    const offArt = (build: ContourBuild): number =>
      contourPointsOf(loadedContourMesh(build).mesh).filter(([x, y]) => !rectArt(Math.floor(x), Math.floor(y))).length;

    const whole = undrawnRig(wholeUs, wholeVs, 'opaque');
    const inner = undrawnRig(innerUs, innerVs, 'opaque');
    const innerTight = undrawnRig(innerUs, innerVs, 'tight');
    let cutRefusal: string | null = null;
    try {
      undrawnRig(wholeUs, wholeVs, 'tight');
    } catch (err) {
      cutRefusal = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }

    {
      const wholeDepth = whole.result.meshes[0].depth;
      const vertices = whole.result.meshes[0].vertices;
      // The two independent readings of the same fact, neither of them a
      // literal: the lattice's own arithmetic, and the predicate applied to the
      // vertices the ARTIFACT carries.
      const byLattice = wholeUs.length * wholeVs.length - innerUs.length * innerVs.length;
      const byArtifact = offArt(whole);
      // ⭐ The refusal counts the same vertices from the other input, so the
      // number it names has to be the number the report now prints. That is the
      // whole of #449 in one comparison: one defect, two encodings, and until
      // this case the second one printed nothing at all.
      const named = cutRefusal === null ? null : /does not cover (\d+) of the mesh's (\d+)/.exec(cutRefusal);
      const agreed =
        wholeDepth !== undefined &&
        wholeDepth.undrawn === byLattice &&
        wholeDepth.undrawn === byArtifact &&
        named !== null &&
        Number(named[1]) === wholeDepth.undrawn &&
        Number(named[2]) === vertices &&
        wholeDepth.undrawn > 0 &&
        // Not vacuous: the sheet is a real one that reports a real ceiling.
        wholeDepth.ceiling.yaw.positive !== null &&
        // And `range` is exactly as full as it would be on a mesh entirely on
        // the art, which is the claim the module header used to make backwards.
        wholeDepth.range[1] - wholeDepth.range[0] > 0;
      say(
        'DP05_A_SHEET_OPAQUE_EVERYWHERE_COUNTS_THE_VERTICES_THAT_SAMPLE_UNDRAWN_ART',
        agreed,
        `a ${wholeUs.length}x${wholeVs.length} lattice over a ${UNDRAWN_W}x${UNDRAWN_H} window whose art is the ` +
          `rectangle [${RECT.x0}, ${RECT.x1}) x [${RECT.y0}, ${RECT.y1}): the report says ` +
          `${wholeDepth?.undrawn} of ${vertices} vertices sample a texel the part does not draw, the lattice's own ` +
          `arithmetic says ${byLattice}, and the predicate over the ${vertices} vertices read back through ` +
          `spine-core says ${byArtifact}. The same field with its alpha cut to the same rectangle is REFUSED at ` +
          `${named === null ? 'NO COUNT — the coverage refusal did not fire' : `${named[1]} of ${named[2]}`}, and ` +
          `the sheet reports range [${wholeDepth?.range[0]}, ${wholeDepth?.range[1]}] with a ` +
          `${wholeDepth?.ceiling.yaw.positive?.degrees.toFixed(2)}° yaw ceiling — a full range and a plausible angle, ` +
          'which is what a build in this shape printed and all it printed',
        'a depth sheet produced by estimation is opaque everywhere, so the coverage refusal has nothing to hold it ' +
          'to and skips — and the defect it exists to catch is still there. `range` was claimed to be where that ' +
          'shows up and it is not: a background level is a legitimate depth, so half a mesh reading background ' +
          'reports exactly as healthy a range as none of it does',
      );
    }

    {
      // 🔒 The negative control, and it is the load-bearing half. A count that
      // fired on every rig would separate nothing, and this one is easy to get
      // wrong in the generous direction — the bilinear footprint reaches a
      // texel past the vertex, so a lattice on the rectangle's own edge would
      // report its whole border.
      const innerDepth = inner.result.meshes[0].depth;
      const explained = runCli([
        'explain',
        '--rig',
        inner.opts.rigPath,
        '--motion',
        inner.opts.motionPath,
        '--out',
        inner.opts.outDir,
        '--images',
        inner.dir,
      ]);
      const wholeExplained = runCli([
        'explain',
        '--rig',
        whole.opts.rigPath,
        '--motion',
        whole.opts.motionPath,
        '--out',
        whole.opts.outDir,
        '--images',
        whole.dir,
      ]);
      const LINE = 'sample a texel the part image does not draw';
      const quiet = explained.status === 0 && !explained.stdout.includes(LINE);
      const loud = wholeExplained.status === 0 && wholeExplained.stdout.includes(LINE);
      const sameField = innerDepth?.digest === whole.result.meshes[0].depth?.digest;
      const sameFieldCut = innerTight.result.meshes[0].depth?.digest === innerDepth?.digest;
      const ok =
        innerDepth !== undefined &&
        innerDepth.undrawn === 0 &&
        offArt(inner) === 0 &&
        // Not vacuous: this mesh sampled a real slope and reports a real ceiling.
        innerDepth.ceiling.yaw.positive !== null &&
        innerDepth.range[1] > innerDepth.range[0] &&
        quiet &&
        loud &&
        sameField &&
        sameFieldCut &&
        // The interior lattice is inside the ART, so the alpha-cut encoding of
        // the same field covers it and is NOT refused — the refusal is about
        // coverage and the count is about the drawing, and this is where the
        // two part company.
        innerTight.result.meshes[0].depth?.undrawn === 0;
      say(
        'DP06_A_MESH_ENTIRELY_ON_THE_ART_REPORTS_ZERO_AND_GAINS_NO_LINE',
        ok,
        `the interior ${innerUs.length}x${innerVs.length} lattice of the same window: ${innerDepth?.undrawn} ` +
          `undrawn by the report and ${offArt(inner)} by the predicate over the emitted vertices, on a mesh that ` +
          `still measures a ${innerDepth?.ceiling.yaw.positive?.degrees.toFixed(2)}° ceiling over range ` +
          `[${innerDepth?.range[0]}, ${innerDepth?.range[1]}]; \`explain\` prints no such line for it ` +
          `${quiet ? '' : '— IT DID '}and prints one for the whole-window lattice ${loud ? '' : '— IT DID NOT '}` +
          `beside it. The three sheets are one depth field, by digest: ${innerDepth?.digest} opaque, ` +
          `${innerTight.result.meshes[0].depth?.digest} cut to the art ` +
          `${sameFieldCut ? '(identical, so only the alpha differs)' : '(DIFFERENT — these are two fields)'}, and ` +
          `the cut encoding of THIS lattice is not refused at all, because the art covers it`,
        'a count that fires on every rig is not a count, and this one has two easy ways to fire on everything: the ' +
          'footprint reaches one texel past the vertex, and a `contour` mesh is pushed outside the silhouette by ' +
          'design. Zero has to be reachable and it has to be silent, or the line stops meaning anything the first ' +
          'time an author sees it on a rig that is correct',
      );
    }

    {
      // 🔸 The count on a `contour`, and the clause that stops it reading as a
      // fault. Its outline is pushed `margin` pixels OUTSIDE the silhouette, so
      // every vertex of one takes its depth from where the part draws nothing —
      // the count is the whole mesh on a correctly authored rig, whatever the
      // sheet's alpha is, and a diagnostic that says "15 of 15" on every
      // contour rig is one authors learn to ignore.
      //
      // ⭐ The line says WHY instead, and rigc is entitled to: it built that
      // outline. `buildContourMesh` returns `hullVertices: points.length` over
      // `offsetPolygon(simplified, margin)`, so "every vertex is traced
      // outline" is what the generator returns rather than something read back
      // off the geometry. This case holds it to the ARTIFACT anyway — the
      // emitted `hull` against the emitted vertex count — because a claim the
      // report makes about the mesh's shape has to be true of the mesh.
      //
      // ⛔ What this is NOT is a margin discount. Subtracting the margin would
      // mean borrowing a number authored for the TRACE to mean "close enough"
      // for the SHEET, which is the guess this compiler refuses to make: on a
      // dilated sheet the rim's depth is the art's and the count is noise, on a
      // full-frame estimate the rim's depth is the background and the count is
      // the failure, and nothing in the part's alpha tells those apart.
      const tracedBuild = buildContourRig(
        depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }),
        { depth: { kind: 'ramp' } },
      );
      const traced = tracedBuild.result.meshes[0];
      interface HulledSkin {
        skins: Array<{ attachments: { blob: { blob: { uvs: number[]; hull: number } } } }>;
      }
      const emittedMesh = (JSON.parse(tracedBuild.result.skeletonText) as HulledSkin).skins[0].attachments.blob.blob;
      const emittedVertices = emittedMesh.uvs.length / 2;
      const tracedLine = runCli([
        'explain',
        '--rig',
        tracedBuild.opts.rigPath,
        '--motion',
        tracedBuild.opts.motionPath,
        '--out',
        tracedBuild.opts.outDir,
        '--images',
        tracedBuild.dir,
      ]);
      const gridLine = runCli([
        'explain',
        '--rig',
        whole.opts.rigPath,
        '--motion',
        whole.opts.motionPath,
        '--out',
        whole.opts.outDir,
        '--images',
        whole.dir,
      ]);
      const TOPOLOGY = 'a contour\'s vertices are all traced outline, pushed out by the margin';
      const SHEET = 'their z is the sheet\'s reading of somewhere the part is not';
      // Two-sided on both halves: each kind has to carry its own clause AND not
      // carry the other's. A report that appended both would satisfy either
      // half alone and attribute a grid's lattice border to a margin it has not
      // got.
      const contourSays = tracedLine.status === 0 && tracedLine.stdout.includes(TOPOLOGY) && !tracedLine.stdout.includes(SHEET);
      const gridSays = gridLine.status === 0 && gridLine.stdout.includes(SHEET) && !gridLine.stdout.includes(TOPOLOGY);
      say(
        'DP07_A_CONTOUR_ATTRIBUTES_ITS_COUNT_TO_THE_OUTLINE_IT_TRACED_AND_A_GRID_DOES_NOT',
        traced.vertices > 0 &&
          traced.depth?.undrawn === traced.vertices &&
          emittedVertices === traced.vertices &&
          emittedMesh.hull === emittedVertices &&
          contourSays &&
          gridSays,
        `a contour at margin ${CONTOUR_MARGIN} over an opaque sheet: ${traced.depth?.undrawn} of ` +
          `${traced.vertices} vertices sample a texel the part does not draw, and the emitted mesh declares hull ` +
          // ⚠️ The clause reads its own term (issue #638). "every one of them
          // outline" IS `emittedMesh.hull === emittedVertices`, and stating it
          // flat printed it over `hull 14 of 15 vertices` on the run where the
          // term fell — both operands on the line, four words away.
          `${emittedMesh.hull} of ${emittedVertices} vertices — ${
            emittedMesh.hull === emittedVertices
              ? 'every one of them outline'
              : `NOT every one of them outline — ${emittedVertices - emittedMesh.hull} short`
          }, which is what the ` +
          `report attributes the count to${contourSays ? '' : ' — BUT IT DOES NOT SAY SO'}. The whole-window grid ` +
          `beside it says the sheet clause and not the topology one${gridSays ? '' : ' — IT DOES NOT'}, and the ` +
          'interior lattice says neither, because it has nothing to report',
        'a line that reads "15 of 15" on every correct contour rig is one an author stops reading, and the fix is ' +
          'not to subtract the margin — it is that rigc BUILT that outline and can say so. On a grid the same ' +
          'sentence would be a lie: a lattice border is where the author\'s `us`/`vs` put it, not where a margin ' +
          'did, so the attribution is absent there and the count stands alone',
      );
    }
  }
}
