import { clipSourceOf } from '../render_core.ts';
import { GeometryError, type Piece } from '../render_shared.ts';

interface ClipOutput {
  readonly clippedVerticesTyped: Float32Array;
  readonly clippedUVsTyped: Float32Array;
  readonly clippedTrianglesTyped: Uint16Array;
}

type ClipTriangles = (triangles: number[], uvs: Float32Array | number[]) => boolean;

/**
 * `piece` as the active clip leaves it, or `piece` itself when the clipper cut
 * nothing — see `piecesOf`.
 *
 * The page UVs and the original-art UVs (`PieceTexture`, when the piece carries
 * them) each go through their own `clipTrianglesUnpacked` call over the same
 * vertices and triangles. The clipper's geometry depends on the positions alone
 * and it interpolates a UV set barycentrically inside each source triangle, so
 * the two calls cut the same polygons and each UV set lands on them — which is
 * what lets `substituteTexture` re-seat a clipped piece exactly as it re-seats a
 * whole one, through the drawing's own coordinates. The vertex count is compared
 * all the same, because a clipped piece whose two UV sets disagreed on it would
 * sample the wrong texels and say nothing.
 */
export function clippedPiece(piece: Piece, triangles: number[], uvs: Float32Array, output: ClipOutput, clip: ClipTriangles): Piece {
  if (!clip(triangles, uvs)) return piece;
  const count = output.clippedVerticesTyped.length / 2;
  if (count > 65536) {
    throw new GeometryError(`slot "${piece.slot}": the clipper produced ${count} vertices, expected at most 65536 for its 16-bit triangle indices`);
  }
  const bad = output.clippedVerticesTyped.findIndex((value) => !Number.isFinite(value));
  if (bad !== -1) {
    throw new GeometryError(
      `slot "${piece.slot}": clipped vertex ${Math.floor(bad / 2)} has ${bad % 2 === 0 ? 'x' : 'y'} ${output.clippedVerticesTyped[bad]}, expected a finite Float32 coordinate`,
    );
  }
  const world = Array.from(output.clippedVerticesTyped);
  const clippedUvs = Array.from(output.clippedUVsTyped);
  const clipped = Array.from(output.clippedTrianglesTyped);
  // Which source triangle each drawn triangle was cut from (`Mesh.source`): the clipper cuts triangle by triangle, so each source
  // triangle is clipped alone and its drawn triangles counted; the concatenation is held to the whole call's output, vertex for vertex.
  const sources: number[] = [];
  const again: number[] = [];
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    clip(triangles.slice(t, t + 3), uvs);
    for (let k = 0; k < output.clippedTrianglesTyped.length; k += 3) sources.push(t / 3);
    again.push(...output.clippedVerticesTyped);
  }
  if (sources.length !== clipped.length / 3 || again.length !== world.length || again.some((v, i) => v !== world[i])) {
    throw new Error(`slot "${piece.slot}": the clipper cut ${clipped.length / 3} triangle(s) in one call and ${sources.length} triangle by triangle, over other vertices — the source of each drawn triangle cannot be named`);
  }
  let texture = piece.texture;
  const source = clipSourceOf(piece.world, Array.from(uvs), triangles, sources, texture?.artUvs);
  if (texture !== undefined) {
    clip(triangles, texture.artUvs);
    const artUvs = Array.from(output.clippedUVsTyped);
    if (artUvs.length !== clippedUvs.length) {
      throw new Error(
        `slot "${piece.slot}": the clip cut ${clippedUvs.length / 2} vertices for the page UVs and ` +
          `${artUvs.length / 2} for the original-art UVs over the same geometry`,
      );
    }
    texture = { region: texture.region, artUvs, sourceArtUvs: source.artUvs };
  }
  const { tint, dark, slot, page } = piece;
  return { kind: 'mesh', tint, dark, slot, page, texture, world, uvs: clippedUvs, triangles: clipped, source: { world: source.world, uvs: source.uvs } };
}
