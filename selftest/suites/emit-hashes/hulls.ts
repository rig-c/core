import type { Recipe } from '../../../tools/emit_hashes.ts';
import { ROOT } from '../../support/root.ts';
import { join } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { Plate } from '../../../tools/plate.ts';
import { measureBuild, rowOf, ceilingTable, type ContourReader, CeilingInputError } from '../../../tools/hull_ceiling.ts';
import { buildRecipes } from '../../../tools/core_gate.ts';

export function checkHulls(work: string, recipes: readonly Recipe[], say: (...args: Parameters<typeof reportCase>) => void): void {
  /** A one-page build on disk: `regions` are `[name, x, y, w, h, offsets]` and every texel inside them is opaque. */
  const synthetic = (label: string, regions: Array<{ name: string; x: number; y: number; w: number; h: number; offsets?: [number, number, number, number] }>, attachments: Record<string, Record<string, unknown>>, clear: Array<[number, number]> = [], paint?: Array<[number, number, number, number]>): string => {
    const dir = join(work, label);
    mkdirSync(dir, { recursive: true });
    const page = new Plate(200, 100);
    for (const [x, y, w, h] of paint ?? regions.map((r): [number, number, number, number] => [r.x, r.y, r.w, r.h])) page.rect(x, y, w, h, [200, 120, 40, 255]);
    for (const [x, y] of clear) page.set(x, y, [0, 0, 0, 0]);
    page.writePng(join(dir, 'page.png'));
    const atlas = ['page.png', 'size: 200, 100', 'filter: Linear, Linear', 'pma: false'];
    for (const r of regions) {
      const o = r.offsets ?? [0, 0, r.w, r.h];
      atlas.push(r.name, `bounds: ${r.x}, ${r.y}, ${r.w}, ${r.h}`, `offsets: ${o.join(', ')}`, 'rotate: 0');
    }
    writeFileSync(join(dir, 'skeleton.atlas'), `${atlas.join('\n')}\n`);
    writeFileSync(join(dir, 'skeleton.json'), JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }], skins: [{ name: 'default', attachments }] }));
    return dir;
  };
  const square = [0, 0, 1, 0, 1, 1, 0, 1];
  const pair = [
    { name: 'solid', x: 0, y: 0, w: 40, h: 30 },
    { name: 'quad', x: 50, y: 0, w: 40, h: 30 },
  ];
  const pairAttachments = { a: { solid: {} }, b: { quad: { type: 'mesh', uvs: square, hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: square } } };

  // --- HUL01: an opaque rectangle is its own hull, contour and floor ------
  {
    const probes: string[] = [];
    let said = '';
    try {
      const whole = measureBuild(synthetic('hul01', pair, pairAttachments));
      const row = rowOf('hul01', 'synthetic', whole, null);
      const want = { rect: 2400, hullMeshes: 2400, hullTraced: 2400, hullConvex: 2400, opaque: 2400, opaqueDrawn: 2400, checked: 2 };
      for (const [k, v] of Object.entries(want)) if (row[k as keyof typeof want] !== v) probes.push(`${k} is ${String(row[k as keyof typeof want])}, not ${v}`);
      // The three readings must separate on one cleared corner texel: opaque and the contour lose the
      // texel, the convex hull loses only the half of it a diagonal through its far corner cuts off.
      const cut = measureBuild(synthetic('hul01-cut', pair, pairAttachments, [[0, 0]])).measures.find((m) => m.name === 'solid');
      if (cut === undefined) probes.push('the cleared build has no region "solid"');
      else {
        if (cut.opaque !== 1199) probes.push(`one corner cleared: opaque is ${cut.opaque}, not 1199`);
        if (cut.silhouette !== 1199) probes.push(`one corner cleared: the contour encloses ${cut.silhouette}, not 1199`);
        if (cut.convex !== 1199.5) probes.push(`one corner cleared: the convex hull is ${cut.convex}, not 1199.5`);
      }
      // The floor separates from the raw count on one opaque texel outside an authored hull: a 40x40 mesh whose
      // hull is the UV square 0.25..0.75 (texels 10..30) over art that is that square plus the texel at (0, 0).
      const inset = [0.25, 0.25, 0.75, 0.25, 0.75, 0.75, 0.25, 0.75];
      const out = measureBuild(
        synthetic('hul01-out', [{ name: 'inset', x: 100, y: 0, w: 40, h: 40 }], { d: { inset: { type: 'mesh', uvs: inset, hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: inset } } }, [], [[110, 10, 20, 20], [100, 0, 1, 1]]),
      ).measures[0];
      if (out?.meshHull !== 400) probes.push(`the inset hull reads ${String(out?.meshHull)}, not 400`);
      if (out?.opaque !== 401) probes.push(`the inset region's opaque count is ${String(out?.opaque)}, not 401`);
      if (out?.opaqueDrawn !== 400) probes.push(`the opaque texels inside its hull are ${String(out?.opaqueDrawn)}, not 400 — the texel outside the hull is never drawn`);
      // A region whose texels are all transparent is legal and must not vanish into a total: the row names it by page.
      const blank = rowOf('hul01-blank', 'synthetic', measureBuild(synthetic('hul01-blank', pair, pairAttachments, [], [[0, 0, 40, 30]])), null);
      const blankLine = ceilingTable([blank]).find((l) => l.startsWith('| hul01-blank '));
      if (blank.emptyRegions['1'] !== 1) probes.push(`a transparent region counted as ${JSON.stringify(blank.emptyRegions)}, not one on page 1`);
      if (blankLine === undefined || !blankLine.includes('1 region(s) with a rectangle read no texel of alpha > 0 (1 on page 1 of 1')) probes.push(`the row does not name the transparent region: ${JSON.stringify(blankLine)}`);
      said = `rect ${row.rect}, mesh hull ${row.hullMeshes}, contour ${row.hullTraced}, convex ${row.hullConvex}, opaque ${row.opaque}, drawn opaque ${row.opaqueDrawn}, tracer agreeing on ${row.checked}; one corner cleared: ${cut?.opaque} / ${cut?.silhouette} / ${cut?.convex}; one opaque texel outside a 400-texel hull: opaque ${String(out?.opaque)}, drawn ${String(out?.opaqueDrawn)}; a transparent mesh region named in the notes as ${JSON.stringify(blank.emptyRegions)} by page`;
    } catch (err) {
      probes.push(`measuring threw: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'HUL01_AN_OPAQUE_RECTANGLE_IS_ITS_OWN_HULL_CONTOUR_AND_FLOOR_AND_ONE_CLEARED_TEXEL_SEPARATES_THE_THREE',
      held,
      probeDetail(held, probes, `a 40x30 opaque region and a 40x30 mesh whose hull is its UV square: ${said}`),
      'issue #1093: every ratio in the ceiling table is one of these readings over a rectangle, and a ratio of 1.000 on ' +
        'a part that is its own rectangle is the identity the arithmetic has to keep; the cleared corner is what shows ' +
        'the three readings are three and not one number printed thrice; and the texel outside the hull is why the ' +
        'floor is the opaque texels that are DRAWN — an authored hull may leave art out, and then the raw count is ' +
        'above the hull (measured on four production rigs) and no floor at all',
    );
  }

  // --- HUL02: a tracer that answers the rectangle is named on a gallery part --
  {
    const probes: string[] = [];
    let said = '';
    const plant: ContourReader = (mask) => ({ area: mask.width * mask.height, islands: 1 });
    try {
      const built = buildRecipes([recipes[0]], join(work, 'hul02'), ROOT);
      const out = built[0].out;
      if (built[0].exits.some((e) => e !== 0)) probes.push(`${recipes[0].name} exited ${JSON.stringify(built[0].exits)}`);
      const honest = measureBuild(out);
      const narrower = honest.measures.filter((m) => m.silhouette < m.rect);
      const checked = honest.measures.filter((m) => 'area' in m.traced && m.traced.islands === 1).length;
      if (narrower.length === 0) probes.push(`no region of ${recipes[0].name} is narrower than its rectangle, so the plant has nothing to be caught on`);
      if (checked === 0) probes.push('the honest tracer agreed with the contour on no region');
      let refusal = '';
      try {
        measureBuild(out, { trace: plant });
        probes.push('the planted tracer measured without a refusal');
      } catch (err) {
        if (!(err instanceof CeilingInputError)) throw err;
        refusal = err.message;
        const named = /^region "([^"]+)": the tracer's outline encloses (\d+) texels and the silhouette counts (\d+)/.exec(refusal);
        if (named === null) probes.push(`the refusal does not name the region and both counts: ${JSON.stringify(refusal)}`);
        else if (!narrower.some((m) => m.name === named[1])) probes.push(`the refusal names "${named[1]}", which is not a region narrower than its rectangle`);
      }
      said = `${recipes[0].name}: the honest tracer agrees with the contour on ${checked} region(s), and ${narrower.length} region(s) are narrower than their rectangle; planted: ${JSON.stringify(refusal.slice(0, 160))}`;
    } catch (err) {
      probes.push(`measuring threw: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'HUL02_A_TRACER_THAT_ANSWERS_THE_RECTANGLE_IS_NAMED_ON_A_GALLERY_PART_NARROWER_THAN_ITS_RECTANGLE',
      held,
      probeDetail(held, probes, said),
      'issue #1093: the traced row is the contour counted over every island, and `traceAlphaOutline` is its witness on ' +
        'every one-island region; a witness that could agree with a wrong count is no witness, so a tracer that returns ' +
        'the rectangle has to refuse the row by the region\'s name on real art',
    );
  }

  // --- HUL03: a trimmed mesh's hull is read in the drawing and clipped to what is on the page --
  {
    const probes: string[] = [];
    let said = '';
    // A 100x100 drawing kept as 50x40, 10 in from its left and 20 up from its bottom: the kept rectangle is
    // x 10..60, y 40..80 (y down). The hull is the drawing's top-left quarter, x 0..50, y 0..50.
    const quarter = [0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5];
    try {
      const m = measureBuild(
        synthetic('hul03', [{ name: 'trim', x: 100, y: 0, w: 50, h: 40, offsets: [10, 20, 100, 100] }], { c: { trim: { type: 'mesh', uvs: quarter, hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: quarter } } }),
      ).measures[0];
      const packedReading = 0.5 * 50 * (0.5 * 40);
      if (m?.meshHull !== 400) probes.push(`the hull reads ${String(m?.meshHull)} texels, not 400 (x 10..50 by y 40..50)`);
      if (m?.rect !== 2000) probes.push(`the rectangle reads ${String(m?.rect)}, not 2000`);
      if (packedReading === m?.meshHull) probes.push('the rejected reading — UVs times the packed size — gives the same number, so this probe cannot tell them apart');
      said = `hull ${String(m?.meshHull)} of rectangle ${String(m?.rect)}; UVs times the packed size would read ${packedReading}, unclipped in the drawing 2500`;
    } catch (err) {
      probes.push(`measuring threw: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'HUL03_A_TRIMMED_MESH_HULL_IS_READ_IN_THE_DRAWING_AND_CLIPPED_TO_THE_KEPT_RECTANGLE',
      held,
      probeDetail(held, probes, said),
      'issue #1093: a mesh\'s UVs address the untrimmed drawing, so on a packer that strips whitespace the hull has to be ' +
        'scaled by the original size and cut to the kept rectangle; no region of the fetched corpus is trimmed, so only ' +
        'this probe holds the reading the private rigs need',
    );
  }
}
