import { join } from 'node:path';
import { segmentsFixture } from '../../../fixtures/public.ts';
import {
  buildContourRig,
  discArt,
  fanMeshAttachment,
  FAN_ART_R,
  FAN_RIM_COVERING,
  FAN_SIZE,
  type ContourBuild,
} from '../../support/contour-probes.ts';
import type { Options } from '../../support/legacy-fixtures.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { CONTOUR_MIN_COVERAGE } from '../../../src/mesh.ts';
import { posableFromText, sampleSetupPose } from '../../../src/render.ts';
import type { Say } from './shared.ts';

export function checkAuthoredMeshAndWinding(
  say: Say,
  { build, gridBuild, ring, ribbon }: { build: ContourBuild; gridBuild: ContourBuild; ring: ContourBuild; ribbon: ContourBuild },
): void {
  // --- issue #277: an authored mesh is measured against its art too ---------
  //
  // 🚨 The point is the PAIR. One case measuring 90% would only say the number
  // exists; two cases over the same disc, differing only in where the rim sits,
  // say the number tracks the geometry — and the clipping one is the shape that
  // was green. Both build and gate green: a coverage figure on authored geometry
  // is a report and not a bar (#44's rule — rigc did not draw it), so the case
  // that clips has to still compile, and what changes is that the report says so.
  const fanFor = (rim: number): ContourBuild =>
    buildContourRig(fanMeshAttachment(rim, FAN_SIZE), {
      art: discArt(FAN_ART_R, FAN_SIZE),
      width: FAN_SIZE,
      height: FAN_SIZE,
      // No budget declared, on purpose: an authored mesh is exempt from the
      // generator refusal, and the pair would not compile at all if it were not.
      invariants: null,
    });
  const clipsItsArt = fanFor(FAN_ART_R);
  const coversItsArt = fanFor(FAN_RIM_COVERING);
  const clipsMesh = clipsItsArt.result.meshes[0];
  const coversMesh = coversItsArt.result.meshes[0];
  const gateFan = (fan: ContourBuild): ReturnType<typeof validate> =>
    validate({
      skeletonText: fan.result.skeletonText,
      atlasText: fan.result.atlasText,
      atlasDir: fan.opts.outDir,
      declaredDurations: fan.result.declaredDurations,
      modelText: threadedModel(fan.result, fan.result.atlasText),
      rig: fan.result.rig,
      profile: 'spine',
    });
  const clipsGate = gateFan(clipsItsArt);
  // `2√2 / π` is the octagon-in-its-own-circumcircle share, which is what a rim
  // exactly on the silhouette measures. Bounded on both sides so the case fails
  // if the measurement stops being a measurement of that.
  const octagonShare = (2 * Math.SQRT2) / Math.PI;
  // Bound once so the probe row states the same tolerance the check applies.
  const octagonTolerance = 0.01;
  // ⚠️ Only the "is a coverage reported at all" terms picked the branch, so every
  // other term reached the reader through the sentence written for the run where
  // they all held — including "still gates green", which a planted gate failure
  // measurably made this print under its own FAIL (#498).
  const coverageProbes = [
    ...(clipsMesh?.kind === 'authored'
      ? []
      : [`the rim-${FAN_ART_R} mesh reads kind "${clipsMesh?.kind ?? 'no mesh at all'}" where authored geometry reads ` +
          '"authored", so the generator rules would be measuring it instead']),
    ...(coversMesh?.kind === 'authored'
      ? []
      : [`the rim-${FAN_RIM_COVERING} mesh reads kind "${coversMesh?.kind ?? 'no mesh at all'}" where authored ` +
          'geometry reads "authored"']),
    ...(clipsMesh?.coverage === undefined
      ? [`the rim-${FAN_ART_R} mesh reports no coverage at all, so there is no share to hold to anything`]
      : [
          ...(clipsMesh.coverage < CONTOUR_MIN_COVERAGE
            ? []
            : [`rim ${FAN_ART_R} covers ${(clipsMesh.coverage * 100).toFixed(2)}% and a contour of the same art is ` +
                `refused under ${(CONTOUR_MIN_COVERAGE * 100).toFixed(1)}%, so this is no longer the clipping half ` +
                'of the pair']),
          ...(Math.abs(clipsMesh.coverage - octagonShare) < octagonTolerance
            ? []
            : [`rim ${FAN_ART_R} covers ${(clipsMesh.coverage * 100).toFixed(2)}% against the octagon share of ` +
                `${(octagonShare * 100).toFixed(2)}%, further off than the ` +
                `${(octagonTolerance * 100).toFixed(2)} point(s) this holds it to — the measurement has stopped ` +
                'being a measurement of that share']),
        ]),
    ...(coversMesh?.coverage === undefined
      ? [`the rim-${FAN_RIM_COVERING} mesh reports no coverage at all`]
      : coversMesh.coverage >= 0.9999
        ? []
        : [`rim ${FAN_RIM_COVERING} covers ${(coversMesh.coverage * 100).toFixed(2)}% where a rim outside the ` +
            'silhouette covers all of its art']),
    ...firstFew(
      clipsGate.failures.map(
        (f) => `the clipping mesh does NOT gate green: ${f.assertion}: ${f.detail}`,
      ),
      'failure(s)',
    ),
  ];
  const coverageHeld = coverageProbes.length === 0;
  say(
    'CT08_AN_AUTHORED_MESH_REPORTS_THE_SHARE_OF_ITS_ART_IT_COVERS',
    coverageHeld,
    probeDetail(
      coverageHeld,
      coverageProbes,
      `rim ${FAN_ART_R} (on the silhouette of a radius-${FAN_ART_R} disc) covers ` +
        `${((clipsMesh?.coverage ?? 0) * 100).toFixed(2)}% of the art against an octagon share of ` +
        `${(octagonShare * 100).toFixed(2)}%, under the ${(CONTOUR_MIN_COVERAGE * 100).toFixed(1)}% a contour of ` +
        `the same art is refused at; rim ${FAN_RIM_COVERING} covers ${((coversMesh?.coverage ?? 0) * 100).toFixed(2)}% ` +
        `— and the clipping one still gates green over ${clipsGate.passed.length} assertions, because the figure ` +
        'is a report and not a bar',
    ),
    'issue #277: a contour that clipped its art was refused by name and the same geometry authored printed nothing ' +
      'at all — 5.7% of a drawing was not going to be drawn and 18 assertions passed',
  );
  // The mesh itself is bound, not the comparison over it: the sentence beside
  // the verdict used to be the verdict written out in English, so on the run it
  // exists for it said the mesh reported no coverage while holding a number.
  const noImageMesh = (() => {
    const noImage = { ...fanMeshAttachment(FAN_ART_R, FAN_SIZE) };
    delete noImage.image;
    const built = buildContourRig(noImage, {
      art: discArt(FAN_ART_R, FAN_SIZE),
      width: FAN_SIZE,
      height: FAN_SIZE,
      invariants: null,
    });
    return built.result.meshes[0];
  })();
  say(
    'CT09_A_MESH_WITH_NO_IMAGE_TO_MEASURE_AGAINST_REPORTS_NOTHING',
    noImageMesh?.coverage === undefined && noImageMesh?.kind === 'authored',
    noImageMesh === undefined
      ? 'the same fan with no `image` produced no mesh at all, so there is nothing here that could report coverage'
      : `the same fan with no \`image\` compiles to a mesh of kind "${noImageMesh.kind}" whose coverage reads ` +
        `${noImageMesh.coverage === undefined ? 'nothing at all' : String(noImageMesh.coverage)}`,
    'coverage is a measurement between the triangles and a named PNG; with no PNG there is nothing to compare, and ' +
      'inventing a denominator would report a percentage of nothing',
  );

  // --- CT15: every generator emits counter-clockwise in Spine world (#1236) --
  //
  // ⭐ Read where the format reads it: spine-core's posed world vertices at the
  // setup pose, y up — the frame A39 and the renderer draw in. Not uv space and
  // not the module's own points, because the defect this exists for was a
  // comment that derived the winding from the y flip and was never measured:
  // `contour` and `ring` emitted every triangle clockwise in Spine world while
  // `MeshGeometry.triangles` promised the opposite. Their winding checks
  // compared triangles with each other (`triangleFaults`), which a uniformly
  // inverted mesh passes. GR02 already held the grid to the absolute
  // sign. An authored mesh is in the row because rigc emits the author's
  // triples as written: the fan is authored counter-clockwise, and what is
  // measured is that compile keeps it so.
  {
    const segProbe = segmentsFixture();
    const segOpts: Options = { rigPath: segProbe.rigPath, motionPath: segProbe.motionPath, outDir: join(segProbe.dir, 'ct15'), imagesDir: segProbe.imagesDir };
    const segBuild: ContourBuild = { dir: segProbe.dir, opts: segOpts, artPath: '', result: compile(segOpts) };
    const windingBuilds: Array<{ kind: string; build: ContourBuild; slot: string }> = [
      { kind: 'contour', build, slot: 'blob' },
      { kind: 'segments', build: segBuild, slot: 'cloth' },
      { kind: 'grid', build: gridBuild, slot: 'blob' },
      { kind: 'ring', build: ring, slot: 'blob' },
      { kind: 'ribbon', build: ribbon, slot: 'blob' },
      { kind: 'authored', build: coversItsArt, slot: 'blob' },
    ];
    /** Clockwise triangles of one slot's mesh in spine-core's setup-pose world, y up — first index and count. */
    const clockwiseInWorld = (skeletonText: string, b: ContourBuild, slot: string): { triangles: number; clockwise: number; first: number } | string => {
      const frame = sampleSetupPose(posableFromText(skeletonText, b.result.atlasText, b.opts.outDir).data)[0];
      const piece = frame.pieces.find((p) => p.slot === slot);
      if (piece === undefined || piece.kind !== 'mesh') return `slot "${slot}" draws ${piece === undefined ? 'nothing' : `a ${piece.kind}`} at the setup pose`;
      const w = piece.world;
      const t = piece.triangles;
      let clockwise = 0;
      let first = -1;
      for (let i = 0; i + 2 < t.length; i += 3) {
        const [a, b2, c] = [t[i] * 2, t[i + 1] * 2, t[i + 2] * 2];
        const twice = (w[b2] - w[a]) * (w[c + 1] - w[a + 1]) - (w[c] - w[a]) * (w[b2 + 1] - w[a + 1]);
        if (twice < 0) {
          clockwise++;
          if (first === -1) first = i / 3;
        }
      }
      return { triangles: t.length / 3, clockwise, first };
    };
    const verdict = (kind: string, skeletonText: string, b: ContourBuild, slot: string): string | null => {
      const m = clockwiseInWorld(skeletonText, b, slot);
      if (typeof m === 'string') return `${kind}: ${m}`;
      return m.clockwise === 0 ? null : `${kind}: ${m.clockwise} of ${m.triangles} triangle(s) clockwise in Spine world, the first triangle ${m.first}`;
    };
    const probes: string[] = [];
    const counts: string[] = [];
    for (const { kind, build: b, slot } of windingBuilds) {
      const v = verdict(kind, b.result.skeletonText, b, slot);
      if (v !== null) probes.push(v);
      const m = clockwiseInWorld(b.result.skeletonText, b, slot);
      if (typeof m !== 'string') counts.push(`${kind} ${m.triangles}`);
    }
    // The plant: the generator with its swap removed — forged on the emitted
    // skeleton, each triangle's last two corners swapped back, which is the
    // bytes `contour` and `ring` emitted before #1236. The module is not edited.
    const unswapped = (b: ContourBuild, slot: string): string => {
      const doc = JSON.parse(b.result.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, { triangles?: number[] }>> }> };
      for (const skin of doc.skins) {
        for (const att of Object.values(skin.attachments[slot] ?? {})) {
          const t = att.triangles;
          if (t === undefined) continue;
          for (let i = 0; i + 2 < t.length; i += 3) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]];
        }
      }
      return JSON.stringify(doc);
    };
    const plants: string[] = [];
    for (const { kind, build: b, slot } of windingBuilds.filter((x) => x.kind === 'contour' || x.kind === 'ring')) {
      const named = verdict(kind, unswapped(b, slot), b, slot);
      if (named === null || !named.startsWith(`${kind}: `) || !named.endsWith('the first triangle 0')) probes.push(`the ${kind} plant with its swap removed reads ${named ?? 'counter-clockwise'}, not clockwise naming ${kind} and triangle 0`);
      else plants.push(named);
    }
    const held = probes.length === 0;
    say(
      'CT15_EVERY_GENERATOR_EMITS_EVERY_TRIANGLE_COUNTER_CLOCKWISE_IN_SPINE_WORLD',
      held,
      probeDetail(
        held,
        probes,
        `every triangle counter-clockwise in spine-core's setup-pose world (${counts.join(', ')} triangles); with the swap removed the plant reads ${plants.join('; ')}`,
      ),
      'MeshGeometry.triangles promises counter-clockwise in Spine world and measureMeshQuality holds MQ_ORIENTATION at 0 against it; a generator that winds the other way is self-consistent, so only an absolute sign read where the format reads it can see it (#1236)',
    );
  }
}
