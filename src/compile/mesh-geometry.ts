import { type RigMeshAttachment } from '../rig.ts';
import { type AttachmentContext } from './attachment-context.ts';
import {
  type MeshFitReport,
  measureAuthoredMeshFit,
  traceOutline,
  MeshError,
  formatWalk,
  checkHullOrder,
  meshEdges,
  type MeshGeometry,
} from '../mesh.ts';
import { basename } from 'node:path';
import { partPlate } from './atlas-source.ts';
import { f32 } from '../core/float32.ts';
import { CompileError } from '../errors.ts';
import { meshPieces, shellWord } from '../meshsplit.ts';

/**
 * Measure an authored mesh against the art it names, or report nothing.
 *
 * 🚨 A measurement, never a refusal — and that asymmetry with `contour` is the
 * whole decision (issue #277). A contour mesh is refused under 99.5% because rigc
 * GENERATED that geometry as a claim about the art: below the bar, rigc's own
 * arithmetic clipped the drawing. Authored geometry is the author's intent, and a
 * mesh that sits inside its art is a legitimate thing to draw — a soft feather, a
 * deliberately trimmed hull, a mesh meant to bend a core while its edges stretch.
 * Refusing those would be #44's mistake in a new place. So the figure is printed
 * and the decision stays with the author.
 *
 * Nothing is reported in the two cases where there is nothing to compare:
 * an attachment with no `image` (there is no PNG the mesh is a claim about), and
 * a part with no art at all (0 of 0 pixels is not a percentage). Neither is an
 * error here — a mesh with no image is ordinary data, and an all-transparent part
 * is somebody else's assertion to make.
 *
 * 🚨 The asymmetry was a promise this function could not keep, and nothing here
 * said so (issue #570). `partPlate` three frames down called `extractRegion`,
 * which refused a region a foreign pack had turned — so an authored mesh naming
 * an `image` under `--atlas-in` ENDED the build, by a refusal raised inside a
 * measurement, on 36 of 42 atlases of the pack the card was filed from. The
 * repair was to make the refusal unnecessary rather than to catch it: reading a
 * turned region is now what `extractRegion` does, measured against
 * `MeshAttachment.computeUVs` (`PKR02`), so there is no unmeasurable case left for this
 * function to report and no catch here to keep reachable.
 */
export function measureAuthoredFit(
  att: RigMeshAttachment,
  ctx: AttachmentContext,
): (MeshFitReport & { pageScale: number | undefined }) | { withheld: string } | null {
  if (att.image === undefined || att.uvs === undefined || att.triangles === undefined) return null;
  const region = basename(att.image, '.png');
  const img = ctx.images.find((im) => im.region === region);
  if (!img) return null;
  // A third case, and neither of the two above (issue #750): there IS art to
  // compare against, and its texels cannot be located, because its page's file
  // is not the size the atlas declares. Withheld and said, rather than measured
  // over whatever the declared coordinates land on — on a half-resolution pack
  // that read 68.49% where the page it was packed from reads 100.00%.
  if (img.pageGrid !== undefined) return { withheld: img.pageGrid.said };
  const plate = partPlate(img);
  const alpha = new Uint8Array(plate.width * plate.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = plate.data[i * 4 + 3];
  // uvs are the part window in 0..1 — the same normalisation `buildContourMesh`
  // emits — so the pixel grid they land on is the PLATE's, which is the grid the
  // alpha was read off. On an imported page that declares a `scale:` the
  // drawing's size and the plate's differ, and it is the plate that has pixels.
  const points = [] as Array<[number, number]>;
  for (let i = 0; i + 1 < att.uvs.length; i += 2) {
    points.push([att.uvs[i] * plate.width, att.uvs[i + 1] * plate.height]);
  }
  const fit = measureAuthoredMeshFit({ width: plate.width, height: plate.height, alpha }, 1, points, att.triangles);
  return fit.artPixels === 0 ? null : { ...fit, pageScale: img.atlasScale };
}

/**
 * A mesh's overshoot in the drawing's pixels, and the page grid it was taken on.
 *
 * 📐 Both fit readers measure on the grid the part's alpha is read off — the
 * plate — and on a page that declares a `scale:` other than 1 that grid is the
 * page's texels, not the drawing's pixels (issue #762). Coverage is a share and
 * carries no unit; the overshoot is a distance, and it was printed as `px` in
 * whatever grid it was taken on: 16.00px on the declared-size page, 8.00px on
 * its `scale: 0.5` restatement, 32.00px on a `scale: 2` one, for one mesh over
 * one drawing. Divided by the scale the atlas STATES it is the drawing's figure
 * on all three, which is the unit `CompiledImage.width` and every attachment
 * size is already in. The stated scale travels with it, because a distance
 * taken on a coarser grid carries that grid's step and the report says so.
 *
 * On a loose part and a page at scale 1 nothing is divided — the plate IS the
 * drawing — so the figure is the one it always was, to the bit.
 */
export function drawingOvershoot(overshoot: number, pageScale: number | undefined): { overshoot: number; pageScale?: number } {
  return pageScale === undefined ? { overshoot } : { overshoot: f32(overshoot / pageScale), pageScale };
}

/**
 * The `hull` and `edges` an authored mesh's triangles state (issue #368).
 *
 * `hull` is derived, never defaulted: the outline is the set of edges used by
 * exactly one triangle, and Spine needs its vertices first in the list and in
 * order, so a list that is not arranged that way is refused with the walk to
 * renumber along — writing 0 instead would hand the editor a mesh it rebuilds
 * the outline of on import (every vertex, in list order, with a WARNING). A
 * stated `hull` is checked against the same derivation, because the binary
 * reader turns a wrong one into a wrong triangle count. Stated `edges` are the
 * author's (an export carries only the edges somebody drew) and pass through;
 * absent ones are every triangle edge, which is what "internal edges lost" is
 * about.
 */
export function authoredHullAndEdges(
  att: Pick<RigMeshAttachment, 'hull' | 'edges'>,
  vertexCount: number,
  triangles: number[],
  where: string,
  named: { skin: string; slot: string; placeholder: string },
): { hull: number; edges: number[] } {
  try {
    const outline = traceOutline(vertexCount, triangles);
    if (att.hull !== undefined && att.hull !== outline.hull) {
      throw new MeshError(
        `hull ${att.hull} disagrees with the triangles, whose outline has ${outline.hull} vertices ` +
          `(${formatWalk(outline.walk)}). Delete "hull" and rigc derives it, or state ${outline.hull}`,
      );
    }
    checkHullOrder(outline, vertexCount);
    return { hull: outline.hull, edges: att.edges ?? meshEdges(vertexCount, triangles, outline.hull) };
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}${splitPointer(vertexCount, triangles, named)}`, 'CE_COMPILE_AUTHORED_MESH_OUTLINE_INVALID');
    throw err;
  }
}

/**
 * The command that answers an outline refusal whose cause is pieces that share
 * no vertex (issue #1414): one mesh is one outline, so the fix is one mesh per
 * piece, and `rigc split` writes that proposal. Empty for every other cause —
 * a pinch, a hole, a doubled triangle — whose fix is the triangles, and for a
 * list the refusal is about because its indices are not vertices at all.
 */
function splitPointer(vertexCount: number, triangles: readonly number[], named: { skin: string; slot: string; placeholder: string }): string {
  if (triangles.length % 3 !== 0 || triangles.some((v) => !Number.isInteger(v) || v < 0 || v >= vertexCount)) return '';
  const count = meshPieces(vertexCount, triangles).pieces.length;
  if (count < 2) return '';
  // Each name one shell word (issue #1442): the command is copied into a shell, and a bare `left legs` is two arguments.
  const skin = named.skin === 'default' ? '' : ` --skin ${shellWord(named.skin)}`;
  return (
    ` — the triangles are ${count} pieces that share no vertex, and one mesh is one outline: ` +
    `\`rigc split --rig <rig> --motion <motion> --slot ${shellWord(named.slot)} --attachment ${shellWord(named.placeholder)}${skin} --out <dir>\` ` +
    'writes one mesh per piece, its deform keys renumbered (AUTHORING §3.4.11)'
  );
}

/**
 * The same two fields for geometry rigc built. The generators already put the
 * outline first and in order — a contour is all outline, a ring's outer ring
 * comes first, a ribbon runs in perimeter order — so this is a self-check on
 * that promise rather than a rule the author can break, and the message says so.
 */
export function generatedHullAndEdges(geometry: MeshGeometry, where: string): { hull: number; edges: number[] } {
  const vertexCount = geometry.uvs.length / 2;
  try {
    const outline = traceOutline(vertexCount, geometry.triangles);
    if (outline.hull !== geometry.hullVertices) {
      throw new MeshError(`it declares hull ${geometry.hullVertices} and its triangles outline ${outline.hull} vertices`);
    }
    checkHullOrder(outline, vertexCount);
  } catch (err) {
    if (err instanceof MeshError) {
      throw new CompileError(`${where}: internal: the ${geometry.kind} generator built an inconsistent mesh — ${err.message}`, 'CE_COMPILE_INTERNAL_GENERATED_MESH_OUTLINE_INVALID');
    }
    throw err;
  }
  return { hull: geometry.hullVertices, edges: meshEdges(vertexCount, geometry.triangles, geometry.hullVertices) };
}
