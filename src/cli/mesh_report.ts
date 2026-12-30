import { depthStepLevels, type FoldLimit, type TurnCeiling } from '../depth.ts';
import type { CompileResult } from '../types.ts';

/**
 * What a depth map and a soft region put on a mesh, when it named either.
 *
 * The digests are the reason this prints at all: a claim about a rig can name
 * WHICH sheet produced it, and two runs a reader believes differ can be shown to
 * have read the same pixels. The ranges and counts are what say the input
 * reached the geometry rather than merely being resolved — a `carried 0` never
 * gets here (it is refused) and a `ramped 0` is a hard-edged mask, which is
 * legal and usually not what somebody meant.
 */
/**
 * One axis's two ceilings, as `+31.41 / -18.03`, or what is unbounded on it.
 *
 * ⚠️ `none` and a number are different claims and are printed differently. A
 * sheet with no gradient along an axis cannot fold anything on it AT ANY ANGLE,
 * which is a fact about the sheet worth reading; printing `90` for it would be
 * a limit nothing measured.
 */
function ceilingPair(axis: { positive: FoldLimit | null; negative: FoldLimit | null }): string {
  const one = (l: FoldLimit | null, sign: string) => (l === null ? `${sign}none` : `${sign}${l.degrees.toFixed(2)}°`);
  return `${one(axis.positive, '+')} / ${one(axis.negative, '-')}`;
}

/**
 * The same axis's two 1st percentiles, each with its ratio to the ceiling above
 * it and the population it came out of — `+64.80° x1.003 of 5988`.
 *
 * ⭐ The ratio is the whole point and it is printed rather than judged. A
 * ceiling set by the FORM is the floor of a band: the steepest region of a
 * smooth sheet has area, so the 1st percentile sits a fraction of a percent
 * above the minimum. A ceiling set by one bad texel has 99 % of the mesh
 * surviving to the form's angle while the reported number collapses — 64.58°
 * against 6.08° for one texel of 160,000, with the percentile unmoved at 64.80°
 * in both ([#412](https://github.com/rig-c/core/issues/412),
 * `bench/studies/2026-09-05-noise` §6).
 *
 * Three spellings, three different claims, for the reason `ceilingPair` prints
 * `none` rather than 90: `+none` is a side nothing folds on at all, `+unranked
 * of 36` is a side whose population is too small for a first percentile to be
 * anything but the minimum itself, and a number is a measurement.
 *
 * ⛔ No threshold lives here. What ratio means what is in `docs/AUTHORING.md`
 * §3.4, because a number rigc printed an adjective beside would be a policy the
 * compiler invented out of a measurement — and `A39` would go on refusing at the
 * raw angle either way.
 */
function spreadPair(axis: { positive: FoldLimit | null; negative: FoldLimit | null }): string {
  const one = (l: FoldLimit | null, sign: string) =>
    l === null
      ? `${sign}none`
      : l.p1 === null
        ? `${sign}unranked of ${l.count}`
        : `${sign}${l.p1.toFixed(2)}° x${(l.p1 / l.degrees).toFixed(3)} of ${l.count}`;
  return `${one(axis.positive, '+')} / ${one(axis.negative, '-')}`;
}

/** The tightest of the four, so the line that names a triangle names the right one. */
function tightestFold(c: TurnCeiling): { kind: string; sign: string; limit: FoldLimit } | null {
  const all = [
    { kind: 'yaw', sign: '+', limit: c.yaw.positive },
    { kind: 'yaw', sign: '-', limit: c.yaw.negative },
    { kind: 'pitch', sign: '+', limit: c.pitch.positive },
    { kind: 'pitch', sign: '-', limit: c.pitch.negative },
  ].filter((e): e is { kind: string; sign: string; limit: FoldLimit } => e.limit !== null);
  if (all.length === 0) return null;
  return all.reduce((best, e) => (e.limit.degrees < best.limit.degrees ? e : best));
}

export function meshDepthNote(m: CompileResult['meshes'][number]): string {
  const parts: string[] = [];
  if (m.depth) {
    parts.push(
      `depth "${m.depth.image}" ${m.depth.digest} near=${m.depth.near} zScale=${m.depth.zScale} ` +
        `z=[${m.depth.range[0]}, ${m.depth.range[1]}]`,
    );
    // Directly under the sheet's own line, because it is the other half of
    // "what did this mesh read": `z=[…]` says how much of the map's range
    // reached the vertices, and this says how many of them read a texel that
    // draws nothing (issue #449). Reported only when there is something to
    // report, so a mesh whose every vertex sits on drawn art gains no line.
    //
    // ⭐ A `contour` gets the OTHER half of the sentence, because rigc built
    // that outline and knows what it is: `buildContourMesh` returns
    // `hullVertices: points.length` over `offsetPolygon(simplified, margin)`,
    // so every vertex of a contour mesh is the traced silhouette pushed out by
    // the margin — there are no interior vertices for the count to be about.
    // Nothing is derived, inferred or thresholded to say so; it is what the
    // generator returns, and `generatedHullAndEdges` already cross-checks that
    // hull against the triangulation's own outline. Without it the line reads
    // as a fault on every correct contour rig, which is a diagnostic authors
    // learn to ignore.
    // Withheld, and said where the count would have stood (issue #750): the
    // part's texels could not be located on its page, so there is no count
    // that is about this part.
    if (m.depth.unlocated !== undefined) {
      parts.push(`the count of vertices on undrawn texels is not measured: ${m.depth.unlocated}. ${PAGE_GRID_UNLOCATED}`);
    } else if (m.depth.undrawn !== null && m.depth.undrawn > 0) {
      parts.push(
        `${m.depth.undrawn} of ${m.vertices} vertices sample a texel the part image does not draw — ` +
          (m.kind === 'contour'
            ? 'a contour\'s vertices are all traced outline, pushed out by the margin, so this is the topology and not the sheet'
            : 'their z is the sheet\'s reading of somewhere the part is not'),
      );
    }
    const c = m.depth.ceiling;
    parts.push(`turn ceiling  yaw ${ceilingPair(c.yaw)}   pitch ${ceilingPair(c.pitch)}`);
    const worst = tightestFold(c);
    if (worst !== null) {
      parts.push(`  1st pct     yaw ${spreadPair(c.yaw)}   pitch ${spreadPair(c.pitch)}`);
    }
    parts.push(
      worst === null
        ? `              nothing in this sheet folds: ${c.measured} triangle(s) measured, none with a depth gradient across it`
        : `              first to fold: ${worst.kind} ${worst.sign} at ${worst.limit.degrees.toFixed(2)}°, ` +
          `triangle ${worst.limit.triangle} [${worst.limit.ids.join(',')}], the sheet steps ` +
          `${depthStepLevels(worst.limit.depthStep, m.depth.zScale).toFixed(2)} level(s) across it, ` +
          // The same step over the range the mesh sampled (issue #448). A
          // suffix and not a line of its own: it is an apposition on the step
          // beside it, and the reading that matters is the two together — a
          // discontinuity says "plenty of levels" and "nearly all of them" at
          // once, and they have to be read in one breath to say the opposite.
          `which is ${worst.limit.stepShare.toFixed(3)} of the range this mesh sampled` +
          `${c.degenerate ? `; ${c.degenerate} triangle(s) too flat in setup to measure` : ''}`,
    );
  }
  if (m.soft) {
    parts.push(
      `soft "${m.soft.mask}" ${m.soft.digest} -> ${m.soft.bone}, ${m.soft.carried} carried / ${m.soft.ramped} in the falloff`,
    );
  }
  return parts.length === 0 ? '' : `\n        ${parts.join('\n        ')}`;
}

/**
 * The line under a `segments` mesh: how its bones share the vertices.
 *
 * ⭐ The weights are this generator's whole output, and the per-vertex numbers
 * are nowhere a reader can see them — so the three figures that say whether the
 * falloff did what was meant are printed where the mesh is: the most bones any
 * vertex binds (against `maxBones`), the mean, and how many vertices a single
 * bone owns outright. A named bone no vertex binds is said by name, because it
 * is in no weight and so in no other figure either.
 */
export function meshInfluenceNote(m: CompileResult['meshes'][number]): string {
  const inf = m.influence;
  if (inf === undefined) return '';
  const unbound = m.bones.filter((b) => !inf.bound.includes(b));
  const single = m.vertices === 0 ? 0 : (inf.singleBone / m.vertices) * 100;
  const joined = inf.keptCells - inf.artCells;
  return (
    `\n        influence  max ${inf.maxBones} bone(s) per vertex, mean ${inf.meanBones.toFixed(2)}, ` +
    `${inf.singleBone} of ${m.vertices} vertices (${single.toFixed(2)}%) on a single bone` +
    (unbound.length ? `; named and bound by no vertex: ${unbound.join(', ')}` : '') +
    (inf.reach === undefined
      ? ''
      : `\n        reach      radius ${inf.reach.radius}px, ${inf.reach.shape}, ` +
        `${inf.reach.across ? 'across entries' : 'nearest entry only'}, max ${inf.reach.max}: ` +
        `${inf.reach.capped} of ${m.vertices} vertices had more links in reach than max (widest ${inf.reach.widest})`) +
    `\n        lattice    cell ${inf.cell}px, ${inf.cols}x${inf.rows} cells, ${inf.artCells} with art, ${inf.keptCells} kept` +
    (inf.islands > 1 || joined > 0
      ? ` (${inf.islands} island(s) joined into one outline, ${joined} cell(s) added that hold no art)`
      : '')
  );
}

/**
 * Why a figure taken off a part's texels is withheld on a page whose file is
 * not the size its atlas declares — the tail of every line that withholds one
 * (issue #750). The page and its ratios come first, from `pageGridSaid`; this
 * says what that does to the reading and where the repair is named.
 */
export const PAGE_GRID_UNLOCATED =
  'rigc lifts a part off its page at the coordinates the atlas states, and on this file those are not where the ' +
  "part's texels are, so a figure taken there would describe another part of the page. " +
  '`A06_ATLAS_PAGE_SIZE_MATCHES_PNG` refuses the page by the same ratio and names the `scale:` header that states it';

/**
 * What a mesh measured about its own fit against the art it names, or nothing
 * for a mesh with no art to measure against.
 *
 * Printed for authored geometry as well as for a `contour` (issue #277): the
 * figure is a measurement between the emitted triangles and the PNG, so it means
 * the same thing whoever drew the vertices, and the silence was the defect —
 * an octagon rim placed on a round part's silhouette clips its own ink outline
 * at 94.31% and used to print nothing at all.
 *
 * The hole is appended only when there is one, so the common line is unchanged.
 * It is the one figure in the report that a hole moves: `coverage` and
 * `overshoot` are both measured against the FILLED silhouette, so spanning an
 * interior hole is neither missing coverage nor reaching past anything, and an
 * unintentional hole — a gap in the art, a stroke that failed to join — bought
 * fill over transparent pixels with nothing anywhere saying so (issue #275).
 */
export function meshFit(m: CompileResult['meshes'][number]): string {
  // The fit is a measurement against the part's texels, and on a page whose
  // file is not its declared size the region lift does not have them (issue
  // #750). It printed 68.49% / 76.24px there for a mesh that measures 100.00% /
  // 16.00px on the page it was packed from — two plausible numbers about
  // another part of the picture. So the line says what was not measured and
  // why, in the place the figures stood, and prints no figure.
  if (m.fitWithheld !== undefined) return `  fit not measured: ${m.fitWithheld}. ${PAGE_GRID_UNLOCATED}`;
  if (m.coverage === undefined) return '';
  // A count of the plate's own cells, so on a `scale:` page it is texels and
  // says so rather than borrowing the overshoot's unit beside it (issue #762).
  const hole = m.holePixels ? `, enclosing ${m.holePixels}${m.pageScale === undefined ? 'px' : ' texel(s)'} of hole` : '';
  return `  covers ${(m.coverage * 100).toFixed(2)}% of the art, reaching ${m.overshoot?.toFixed(2) ?? '?'}px past it${meshFitGrid(m)}${hole}`;
}

/**
 * The grid a fit was taken on, when it is not the drawing's own (issue #762).
 *
 * The overshoot is stated in the drawing's pixels on every route — the unit an
 * attachment's size is in — and on a page that declares a `scale:` other than
 * 1 it was measured on the page's texels and divided by that scale. So it
 * carries the coarser grid's step: on `scale: 0.5` a figure moves in steps of
 * 2.00px of the drawing, and it need not equal the figure the page it was
 * packed from reads except where the distance falls on whole texels. Said
 * beside the figure, and nothing at all on a loose part or a page at scale 1,
 * where the line is the one it always was.
 */
function meshFitGrid(m: CompileResult['meshes'][number]): string {
  if (m.pageScale === undefined) return '';
  return (
    ` (the drawing's pixels, measured on the page's texels at scale: ${m.pageScale} — a texel is ` +
    `${(1 / m.pageScale).toFixed(2)}px of the drawing)`
  );
}

/**
 * The triangle budget a `MESH` line is read against: the rig's, or nothing.
 *
 * 📐 It used to be the literal `80`, which was nobody's budget — the rig quoted
 * in issue #275 declared 64, `A13_MESH_BUDGET` measured against that 64
 * correctly, and the line an author actually reads printed 80. Under the default
 * `--profile spine` `A13` is `PROF`, so the printed number is the only budget
 * figure in the output and it has to be the declared one. A rig that declares
 * none says so in the same words `A13` SKIPs in, rather than being given a wall.
 */
export function meshBudget(rig: CompileResult['rig']): string {
  return rig.meshTriangleBudget === null ? '(no budget declared)' : `(budget ${rig.meshTriangleBudget})`;
}
