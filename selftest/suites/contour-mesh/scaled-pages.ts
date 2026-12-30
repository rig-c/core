import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { CONTOUR_MARGIN, CONTOUR_TOLERANCE } from '../../support/contour-probes.ts';
import { compileHalvedMesh, halvedMeshPacks, tracedRigWith } from '../../support/halved-mesh-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { compile } from '../../../src/compile.ts';
import { readPngInfo } from '../../../src/png.ts';
import type { CompileResult } from '../../../src/types.ts';
import type { Say } from './shared.ts';

/**
 * A compiled contour's outline in the drawing's pixels, read off the emitted skeleton: each hull vertex's uv times
 * the attachment's `width`/`height`, which are the drawing's size on every route. The artifact, not the report.
 */
function emittedOutline(result: CompileResult, slot: string): { uvs: number[]; points: Array<[number, number]> } | null {
  interface EmittedMesh {
    uvs?: number[];
    hull?: number;
    width?: number;
    height?: number;
  }
  const skel = JSON.parse(result.skeletonText) as { skins?: Array<{ attachments?: Record<string, Record<string, EmittedMesh>> }> };
  const mesh = skel.skins?.[0]?.attachments?.[slot]?.[slot];
  if (mesh?.uvs === undefined || mesh.hull === undefined || mesh.width === undefined || mesh.height === undefined) return null;
  const points: Array<[number, number]> = [];
  for (let v = 0; v < mesh.hull; v++) points.push([mesh.uvs[2 * v] * mesh.width, mesh.uvs[2 * v + 1] * mesh.height]);
  return { uvs: mesh.uvs, points };
}

/**
 * Estimates the Hausdorff distance between two closed outlines.
 *
 * Sample each edge at intervals of at most `step / 100`, where `step` is the caller's grid step,
 * and measure each sample to the nearest edge of the other outline. Take the worst distance in either direction.
 */
function outlineHausdorff(a: ReadonlyArray<readonly [number, number]>, b: ReadonlyArray<readonly [number, number]>, step: number): number {
  const toSegment = (p: readonly [number, number], s: readonly [number, number], e: readonly [number, number]): number => {
    const [dx, dy] = [e[0] - s[0], e[1] - s[1]];
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len));
    return Math.hypot(p[0] - (s[0] + t * dx), p[1] - (s[1] + t * dy));
  };
  const directed = (from: ReadonlyArray<readonly [number, number]>, to: ReadonlyArray<readonly [number, number]>): number => {
    let worst = 0;
    for (let i = 0; i < from.length; i++) {
      const [s, e] = [from[i], from[(i + 1) % from.length]];
      const samples = Math.max(1, Math.ceil(Math.hypot(e[0] - s[0], e[1] - s[1]) / (step / 100)));
      for (let k = 0; k < samples; k++) {
        const p: [number, number] = [s[0] + ((e[0] - s[0]) * k) / samples, s[1] + ((e[1] - s[1]) * k) / samples];
        let best = Infinity;
        for (let j = 0; j < to.length; j++) best = Math.min(best, toSegment(p, to[j], to[(j + 1) % to.length]));
        worst = Math.max(worst, best);
      }
    }
    return worst;
  };
  return Math.max(directed(a, b), directed(b, a));
}

export function checkScaledPages(say: Say): void {
  // --- DP08–DP09: the depth sheet's grid on a `scale:` page, and off one (#762)
  //
  // PKR57–PKR59 hold what a `scale:` page reads; these hold the two refusals
  // the sheet's grid decides. A sheet cut to the art on a `scale:` page is
  // refused for the vertices it misses, and names the pixel of the sheet it
  // missed at — which is the same pixel the declared-size page names, because
  // the lattice sits at the same fraction of the window on both. And off a
  // `scale:` page the size refusal is the sentence it always was.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the sheet-grid refusal cases (DP08, DP09) did not run: ${packs}.`);
    } else {
      const refusalOn = (rig: string, images: string, atlasIn: string | null): string | null => {
        try {
          compile({
            rigPath: rig,
            motionPath: packs.motionPath,
            outDir: join(packs.dir, 'depth-grid'),
            imagesDir: images,
            ...(atlasIn === null ? {} : { atlasInPath: atlasIn }),
          });
          return null;
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      // DP08 — the coverage refusal names the sheet's pixel, the declared-size page's pixel.
      const onDeclared = refusalOn(packs.rigs.tightSheet, packs.parts, packs.declared);
      const onScaled = refusalOn(packs.rigs.tightSheet, packs.parts, packs.honest);
      const declaredAt = onDeclared === null ? null : /does not cover (\d+) of the mesh's (\d+) vertices — the first is vertex (\d+) at \(([^)]*)\)\./.exec(onDeclared);
      const scaledAt =
        onScaled === null
          ? null
          : /does not cover (\d+) of the mesh's (\d+) vertices — the first is vertex (\d+) at \(([^)]*)\) in the page's texels, pixel \(([^)]*)\) of the drawing-sized sheet\./.exec(onScaled);
      const coverProbes = [
        ...(declaredAt === null ? [`the declared-size page does not refuse the tight sheet by coverage: ${String(onDeclared).slice(0, 200)}`] : []),
        ...(scaledAt === null ? [`the \`scale: ${packs.ratio}\` page does not refuse it by coverage at a named sheet pixel: ${String(onScaled).slice(0, 260)}`] : []),
        ...(declaredAt !== null && scaledAt !== null && declaredAt.slice(1, 4).join() !== scaledAt.slice(1, 4).join()
          ? [`the two pages miss different vertices: ${declaredAt.slice(1, 4).join('/')} against ${scaledAt.slice(1, 4).join('/')}`]
          : []),
        ...(declaredAt !== null && scaledAt !== null && declaredAt[4] !== scaledAt[5]
          ? [`the \`scale:\` page names sheet pixel (${scaledAt[5]}) where the declared-size page's vertex is at (${declaredAt[4]})`]
          : []),
      ];
      const coverHeld = coverProbes.length === 0;
      say(
        'DP08_A_SHEET_CUT_TO_THE_ART_ON_A_SCALE_PAGE_IS_REFUSED_AT_THE_SHEET_PIXEL_THE_DECLARED_PAGE_NAMES',
        coverHeld,
        probeDetail(
          coverHeld,
          coverProbes,
          `both pages refuse ${declaredAt?.[1] ?? '?'} of ${declaredAt?.[2] ?? '?'} vertices, first vertex ` +
            `${declaredAt?.[3] ?? '?'}: at (${declaredAt?.[4] ?? '?'}) on the declared-size page, and at ` +
            `(${scaledAt?.[4] ?? '?'}) texels = sheet pixel (${scaledAt?.[5] ?? '?'}) on \`scale: ${packs.ratio}\``,
        ),
        'the coverage footprint is taken on the sheet at the drawing\'s position, so a vertex the sheet misses is ' +
          'missed at a pixel of the file the author made — and a position quoted in the page\'s texels alone would ' +
          'send them to the wrong pixel of it',
      );

      // DP09 — a route with no `scale:` keeps the sentence it had, word for word.
      const loose = refusalOn(packs.rigs.texelSheet, packs.parts, null);
      const declared = refusalOn(packs.rigs.texelSheet, packs.parts, packs.declared);
      const sheet = readPngInfo(join(packs.parts, 'lattice_texels.png'));
      const part = readPngInfo(join(packs.parts, 'lattice.png'));
      const sentence =
        `the depth map "lattice_texels.png" is ${sheet.width}x${sheet.height} and the part is ${part.width}x${part.height}. ` +
        "It is sampled in the part's own pixel grid, so the two are the same size — resample the sheet, or point at the " +
        'one that was made for this part.';
      const plainProbes = [
        ...[
          ['the loose parts', loose],
          ['the declared-size page', declared],
        ].flatMap(([label, got]) =>
          got !== null && got.endsWith(`: ${sentence}`) ? [] : [`${label} refused with ${JSON.stringify(String(got).slice(0, 260))}`],
        ),
      ];
      const plainHeld = plainProbes.length === 0;
      say(
        'DP09_OFF_A_SCALE_PAGE_THE_SHEET_SIZE_REFUSAL_IS_THE_SENTENCE_IT_WAS',
        plainHeld,
        probeDetail(plainHeld, plainProbes, `both routes refuse with: ${sentence}`),
        'the scale clause is for the one route where the part has two grids; on the loose parts and on a page at ' +
          'scale 1 the texels are the drawing, and a sentence about a ratio of 1 would be a sentence about nothing',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- CT11–CT13: a contour's margin and tolerance on a `scale:` page (#779)
  //
  // The two distances are the drawing's pixels, and on a `scale:` page the
  // trace runs on texels, so they are applied as `value × scale` of them — the
  // scale the header states. A finer page then traces the declared page's
  // outline; a coarser one traces its own texels at the converted figures; and
  // off a `scale:` page the refusals are the sentences they always were.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the traced-grid cases (CT11, CT12, CT13) did not run: ${packs}.`);
    } else {
      const outcome = (result: CompileResult | string): string =>
        typeof result === 'string' ? `REFUSED: ${result.slice(0, 220)}` : `${result.meshes[0]?.vertices ?? '?'} vertices`;

      // CT11 — the finer page: the declared page's outline, and the same count under the same maxVertices.
      const declared = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.declared);
      const fine = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.twice);
      const declaredOutline = typeof declared === 'string' ? null : emittedOutline(declared, 'blob');
      const fineOutline = typeof fine === 'string' ? null : emittedOutline(fine, 'blob');
      // The coarser of the two grids is the declared page's, whose cell is one pixel of the drawing; the finer
      // page's texel is `ratio` of one.
      const fineStep = Math.max(1, packs.ratio);
      const fineApart = declaredOutline === null || fineOutline === null ? null : outlineHausdorff(declaredOutline.points, fineOutline.points, fineStep);
      const fineProbes = [
        ...(typeof declared === 'string' ? [`the declared-size page does not build the contour: ${declared.slice(0, 200)}`] : []),
        ...(typeof fine === 'string' ? [`the \`scale: ${1 / packs.ratio}\` page does not build the spec the declared page accepts: ${fine.slice(0, 220)}`] : []),
        ...(typeof declared !== 'string' && typeof fine !== 'string' && declared.meshes[0]?.vertices !== fine.meshes[0]?.vertices
          ? [`the \`scale: ${1 / packs.ratio}\` page traces ${outcome(fine)} where the declared page traces ${outcome(declared)}`]
          : []),
        ...(fineApart !== null && fineApart > fineStep
          ? [`the two outlines are ${fineApart.toFixed(2)}px apart, past the ${fineStep}px of the coarser grid's step`]
          : []),
        ...(typeof declared !== 'string' && typeof fine !== 'string' && fineApart === null ? ['an emitted contour carries no outline to compare'] : []),
      ];
      const fineHeld = fineProbes.length === 0;
      say(
        'CT11_ON_A_FINER_SCALE_PAGE_A_CONTOUR_TRACES_THE_DECLARED_PAGES_OUTLINE',
        fineHeld,
        probeDetail(
          fineHeld,
          fineProbes,
          `the declared-size page traces ${outcome(declared)} and the \`scale: ${1 / packs.ratio}\` page ${outcome(fine)}, ` +
            `the emitted outlines ${fineApart?.toFixed(2) ?? '?'}px apart in the drawing's pixels (the coarser grid's step ` +
            `is ${fineStep}px); reaching ${typeof declared === 'string' ? '?' : (declared.meshes[0]?.overshoot ?? NaN).toFixed(2)}px ` +
            `past the art against ${typeof fine === 'string' ? '?' : (fine.meshes[0]?.overshoot ?? NaN).toFixed(2)}px`,
        ),
        'on the branch point the margin and tolerance were applied in the page\'s texels, so on a page twice as fine ' +
          'the same spec asked for half the smoothing and was refused: "simplified to 66 vertices at tolerance 1.5, past ' +
          'the 48 this mesh allows", for a drawing the declared page traces in 15',
      );

      // CT12 — the coarser page: its own texels, traced at the spec's distances times the scale.
      const coarse = compileHalvedMesh(packs, packs.rigs.coarseTraced, packs.parts, packs.honest);
      const texels = compileHalvedMesh(packs, packs.rigs.traced, packs.halfParts, null);
      const coarseDeclared = compileHalvedMesh(packs, packs.rigs.coarseTraced, packs.parts, packs.declared);
      const coarseOutline = typeof coarse === 'string' ? null : emittedOutline(coarse, 'blob');
      const texelOutline = typeof texels === 'string' ? null : emittedOutline(texels, 'blob');
      const coarseDeclaredOutline = typeof coarseDeclared === 'string' ? null : emittedOutline(coarseDeclared, 'blob');
      const coarseStep = 1 / packs.ratio;
      const coarseApart =
        coarseOutline === null || coarseDeclaredOutline === null ? null : outlineHausdorff(coarseOutline.points, coarseDeclaredOutline.points, coarseStep);
      const coarseProbes = [
        ...[
          [`the \`scale: ${packs.ratio}\` page`, coarse],
          ['the half page\'s texels handed over loose', texels],
          ['the declared-size page', coarseDeclared],
        ].flatMap(([label, got]) => (typeof got === 'string' ? [`${String(label)} does not build its contour: ${got.slice(0, 200)}`] : [])),
        ...(coarseOutline !== null && texelOutline !== null && JSON.stringify(coarseOutline.uvs) !== JSON.stringify(texelOutline.uvs)
          ? [
              `the \`scale: ${packs.ratio}\` page traces ${outcome(coarse)} with uvs unlike the ${outcome(texels)} its own ` +
                'texels trace at the converted distances',
            ]
          : []),
      ];
      const coarseHeld = coarseProbes.length === 0;
      say(
        'CT12_ON_A_COARSER_SCALE_PAGE_A_CONTOUR_TRACES_ITS_OWN_TEXELS_AT_THE_SPECS_DISTANCES_TIMES_THE_SCALE',
        coarseHeld,
        probeDetail(
          coarseHeld,
          coarseProbes,
          `the \`scale: ${packs.ratio}\` page traces ${outcome(coarse)}, the uvs its own texels trace loose at the spec's ` +
            `distances times ${packs.ratio}; the declared-size page traces the same spec as ${outcome(coarseDeclared)}, the ` +
            `outlines ${coarseApart?.toFixed(2) ?? '?'}px apart in the drawing's pixels, where a texel of the coarser page is ` +
            `${coarseStep}px; reaching ${typeof coarse === 'string' ? '?' : (coarse.meshes[0]?.overshoot ?? NaN).toFixed(2)}px ` +
            `past the art against ${typeof coarseDeclared === 'string' ? '?' : (coarseDeclared.meshes[0]?.overshoot ?? NaN).toFixed(2)}px`,
        ),
        'a coarser page holds less than the drawing, so its outline is the coarser silhouette and need not be the ' +
          'declared page\'s — what the spec decides is how far that trace may stray and be pushed, and those are the ' +
          'drawing\'s pixels whatever the grid, which is the one relation this page can be held to exactly',
      );

      // CT13 — off a `scale:` page, the two refusals the distances decide are the sentences they were.
      const count = typeof declared === 'string' ? null : (declared.meshes[0]?.vertices ?? null);
      const tight = count === null ? null : tracedRigWith(packs, 'tight-vertices.rig.json', { maxVertices: count - 1 });
      // Under a pixel the outline keeps more vertices than the suite's budget, so the budget is the count the
      // tighter tolerance simplifies to — read off its own refusal — and what remains is the crossing.
      const underFirst = tracedRigWith(packs, 'under-a-pixel.rig.json', { tolerance: CONTOUR_TOLERANCE * packs.ratio });
      const firstSaid = compileHalvedMesh(packs, underFirst, packs.parts, null);
      const underCount = typeof firstSaid === 'string' ? /simplified to (\d+) vertices/.exec(firstSaid)?.[1] : undefined;
      const underPixel =
        underCount === undefined
          ? underFirst
          : tracedRigWith(packs, 'under-a-pixel.rig.json', { tolerance: CONTOUR_TOLERANCE * packs.ratio, maxVertices: Number(underCount) });
      const plainProbes: string[] = [];
      const said: string[] = [];
      for (const [label, atlasIn] of [
        ['the loose parts', null],
        ['the declared-size page', packs.declared],
      ] as const) {
        const tooMany = tight === null ? 'no count to tighten' : compileHalvedMesh(packs, tight, packs.parts, atlasIn);
        const wantMany =
          `the silhouette simplified to ${String(count)} vertices at tolerance ${CONTOUR_TOLERANCE}, past the ${String((count ?? 0) - 1)} ` +
          'this mesh allows — raise the tolerance to spend fewer vertices, or raise maxVertices if the shape needs them';
        if (typeof tooMany !== 'string' || !tooMany.endsWith(`: ${wantMany}`)) {
          plainProbes.push(`${label} refused the tight maxVertices with ${JSON.stringify(outcome(tooMany))}`);
        }
        const crossed = compileHalvedMesh(packs, underPixel, packs.parts, atlasIn);
        const edges = typeof crossed === 'string' ? /edge (\d+) meets edge (\d+)/.exec(crossed) : null;
        const wantCrossed =
          edges === null
            ? null
            : `the outline crosses itself: edge ${edges[1]} meets edge ${edges[2]} after a margin of ${CONTOUR_MARGIN}px was pushed ` +
              'out of a silhouette narrower than that — lower the margin, or the art has a neck too thin to mesh';
        if (typeof crossed !== 'string' || wantCrossed === null || !crossed.endsWith(`: ${wantCrossed}`)) {
          plainProbes.push(`${label} refused a tolerance of ${CONTOUR_TOLERANCE * packs.ratio}px with ${JSON.stringify(outcome(crossed))}`);
        } else said.push(`${label}: edges ${edges?.[1] ?? '?'}/${edges?.[2] ?? '?'}`);
        for (const got of [tooMany, crossed]) {
          if (typeof got === 'string' && got.includes('texel')) plainProbes.push(`${label} names a texel grid: ${got.slice(0, 200)}`);
        }
      }
      const plainHeld = plainProbes.length === 0;
      say(
        'CT13_OFF_A_SCALE_PAGE_A_CONTOURS_REFUSALS_ARE_THE_SENTENCES_THEY_WERE',
        plainHeld,
        probeDetail(
          plainHeld,
          plainProbes,
          `both routes refuse a maxVertices of ${String((count ?? 0) - 1)} at ${String(count)} vertices and a tolerance of ` +
            `${CONTOUR_TOLERANCE * packs.ratio}px by the crossing it leaves (${said.join('; ')}), in the branch point's words`,
        ),
        'the texel clause is for the one route where the trace runs on a grid that is not the drawing; off it nothing is ' +
          'multiplied, and the second refusal is the one a coarser page raises at the tolerance it converts to',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }
}
