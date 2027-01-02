/**
 * Row aggregation and recipe building for `tools/hull_ceiling.ts`.
 */
import { dirname, join } from 'node:path';
import { buildRecipes } from '../core_gate.ts';
import type { Recipe } from '../emit_hashes.ts';
import { coveredOf, measureBuild } from './measure.ts';
import { CeilingInputError, type BuildMeasure, type CeilingRow, type ConversionReading, type MeasureOptions } from './types.ts';

/**
 * A region the tracer refuses (`empty`, `pinch`, `islands`, …) is not
 * converted, so it keeps its rectangle; a region with no texel of alpha > 0
 * has no convex hull to convert to, and keeps it too. Never its silhouette,
 * which for a refused region is area no conversion reaches and for an
 * alpha-less page is 0 (issue #1157).
 */
export const conversionReach: ConversionReading = (m) => ({
  traced: 'refused' in m.traced ? m.rect : m.silhouette,
  convex: m.opaque === 0 ? m.rect : m.convex,
});

/** A build's measures summed into a row. */
export function rowOf(name: string, packer: string, measured: BuildMeasure, covered: CeilingRow['covered'], reach: ConversionReading = conversionReach): CeilingRow {
  const row: CeilingRow = {
    name,
    packer,
    refused: null,
    attachments: measured.attachments,
    regions: { region: 0, mesh: 0, rotated: 0 },
    rect: 0,
    hullMeshes: 0,
    hullTraced: 0,
    hullConvex: 0,
    opaque: 0,
    opaqueDrawn: 0,
    fallbacks: { selfIntersecting: 0, hullsDiffer: 0, traceRefused: {}, refusedRect: 0 },
    checked: 0,
    emptyRegions: {},
    emptyPages: measured.pages.flatMap((p, i) => (p.opaque === 0 ? [i + 1] : [])),
    covered,
    measures: measured.measures,
    pages: measured.pages,
  };
  for (const m of measured.measures) {
    row.regions[m.kind]++;
    if (m.degrees === 90 || m.degrees === 270) row.regions.rotated++;
    row.rect += m.rect;
    row.opaque += m.opaque;
    row.opaqueDrawn += m.opaqueDrawn;
    if (m.rect > 0 && m.opaque === 0) row.emptyRegions[String(m.pageIndex)] = (row.emptyRegions[String(m.pageIndex)] ?? 0) + 1;
    if ('area' in m.traced && m.traced.islands === 1) row.checked++;
    if ('refused' in m.traced && m.kind === 'region') {
      row.fallbacks.traceRefused[m.traced.refused] = (row.fallbacks.traceRefused[m.traced.refused] ?? 0) + 1;
      row.fallbacks.refusedRect += m.rect;
    }
    if (m.kind === 'mesh') {
      const hull = m.meshHull ?? m.rect;
      if (m.meshFallback === 'self-intersecting') row.fallbacks.selfIntersecting++;
      if (m.meshFallback === 'hulls differ') row.fallbacks.hullsDiffer++;
      row.hullMeshes += hull;
      row.hullTraced += hull;
      row.hullConvex += hull;
    } else {
      const converted = reach(m);
      row.hullMeshes += m.rect;
      row.hullTraced += converted.traced;
      row.hullConvex += converted.convex;
    }
  }
  return row;
}

/** The last `build` of a recipe, and who packs its atlas. */
function lastBuild(recipe: Recipe): { at: number; packer: 'atlas-in' | 'pack' | 'loose' } | null {
  for (let i = recipe.commands.length - 1; i >= 0; i--) {
    const c = recipe.commands[i];
    if (c[0] !== 'build') continue;
    return { at: i, packer: c.includes('--atlas-in') ? 'atlas-in' : c.includes('--pack') ? 'pack' : 'loose' };
  }
  return null;
}

/** A loose recipe with its build repeated `--pack --page-edges free` into `{{work}}/packed`. */
export function withPackedTwin(recipe: Recipe): Recipe {
  const b = lastBuild(recipe);
  if (b === null || b.packer !== 'loose') return recipe;
  const src = recipe.commands[b.at];
  const twin: string[] = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '--copy-images') continue;
    if (src[i] === '--out' || src[i] === '--page-edges') {
      i++;
      continue;
    }
    twin.push(src[i]);
  }
  twin.push('--pack', '--page-edges', 'free', '--out', '{{work}}/packed');
  return { ...recipe, commands: [...recipe.commands, twin] };
}

/** Every recipe built into `work` and measured, in name order. */
export function ceilingRows(recipes: readonly Recipe[], work: string, root: string, opts: MeasureOptions = {}, progress: (line: string) => void = () => {}): CeilingRow[] {
  const twinned = recipes.map(withPackedTwin);
  const built = buildRecipes(twinned, work, root, progress);
  return built.map((b, i): CeilingRow => {
    const kind = lastBuild(recipes[i])?.packer ?? 'loose';
    const packer = kind === 'atlas-in' ? 'the --atlas-in pack' : kind === 'pack' ? 'rigc --pack' : 'rigc --pack --page-edges free';
    const failed = (why: string): CeilingRow => ({
      name: b.name,
      packer,
      refused: why,
      attachments: { region: 0, mesh: 0, linked: 0 },
      regions: { region: 0, mesh: 0, rotated: 0 },
      rect: 0,
      hullMeshes: 0,
      hullTraced: 0,
      hullConvex: 0,
      opaque: 0,
      opaqueDrawn: 0,
      fallbacks: { selfIntersecting: 0, hullsDiffer: 0, traceRefused: {}, refusedRect: 0 },
      checked: 0,
      emptyRegions: {},
      emptyPages: [],
      covered: null,
      measures: [],
      pages: [],
    });
    if (b.exits.some((e) => e !== 0)) return failed(`the build chain exited ${JSON.stringify(b.exits)}`);
    try {
      const measured = measureBuild(b.out, opts);
      const packedAtlas = kind === 'loose' ? join(dirname(b.out), 'packed', 'skeleton.atlas') : join(b.out, 'skeleton.atlas');
      const covered = { value: coveredOf(packedAtlas), of: kind === 'loose' ? 'the packed twin' : 'the build' };
      if (kind === 'loose') {
        // The twin packs the same regions; its rectangles must sum to the loose build's.
        const twin = measureBuild(join(dirname(b.out), 'packed'), opts);
        const twinRect = twin.measures.reduce((n, m) => n + m.rect, 0);
        const rect = measured.measures.reduce((n, m) => n + m.rect, 0);
        if (twinRect !== rect) return failed(`the packed twin's rectangles sum to ${twinRect} texels and the loose build's to ${rect}`);
      }
      return rowOf(b.name, packer, measured, covered);
    } catch (err) {
      if (err instanceof CeilingInputError) return failed(err.message);
      throw err;
    }
  });
}
