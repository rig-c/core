import { CoreInputError } from '../core/index.ts';
import type { RawDrawn } from '../core/raw.ts';
import { meshPageUvs, regionPageUvs, type DrawnRegion } from '../core/uvs.ts';

/**
 * The two arrays a drawn piece holds that are not a function of the pose
 * (issue #1180): its page UVs — a function of the region it samples and,
 * for a mesh, the attachment's own UVs — and a mesh's triangle list.
 *
 * ⭐ Why a table rather than an array per piece. A render holds its frames
 * before it writes one (every animation at `PROTOCOL_FPS`), and the framing
 * reads every animation at `FRAMING_FPS`; a fresh copy of both arrays in every
 * piece of every frame was what made the core poser's render peak at 3.3x
 * spine-core's resident size on a production rig (4,015 against 1,214 MiB,
 * n = 5), where spine-core's pieces hold the attachment's own `uvs` and
 * `triangles` and only the world vertices are per frame. Held here, the count
 * of these arrays is bounded by what the rig draws — one per region and
 * attachment UVs, one per distinct triangle list of a slot's attachment — and
 * not by how many frames are posed (`RC43`).
 *
 * The values are the same doubles either way: the UVs are computed once by
 * the same call from the same inputs, and a triangle list is reused only where
 * it is equal, index for index, to the one the pose carries. No reader writes
 * into a piece's arrays — spine-core's pieces have always shared theirs.
 */
export interface PieceArrays {
  /** The page UVs `found` is drawn with: `regionPageUvs` for a region, `meshPageUvs` over the attachment's UVs for a mesh. */
  uvs(found: DrawnRegion): number[];
  /** A triangle list equal, index for index, to `drawn.triangles`. */
  triangles(drawn: RawDrawn): number[];
}

// A page coordinate can overflow at the float32 conversion even when the
// source rectangle and page dimensions are finite. Check it once per cache
// entry. The original-art mapping also divides by the untrimmed dimensions.
export function checkUvs(slot: string, region: string, space: 'page' | 'art', uvs: readonly number[]): void {
  for (let i = 0; i < uvs.length; i++) {
    if (!Number.isFinite(uvs[i])) {
      throw new CoreInputError(`slot "${slot}" region "${region}" ${space} UV[${i}] is ${uvs[i]}, expected a finite coordinate`);
    }
  }
}

/** `PieceArrays` kept for the poser's lifetime — what `corePoser` builds unless a plant passes another. */
export function keptPieceArrays(): PieceArrays {
  // Keyed on the placement's own object (one per region name, `documentPageLookup`/`atlasRegionLookup`) and the
  // document's UV array (or `null` for a region): both live as long as the poser, so a key is never a copy.
  const uvs = new WeakMap<object, Map<readonly number[] | null, number[]>>();
  // A slot and attachment can draw several topologies. Compare each new source
  // index by index, then remember the match while that frozen source recurs.
  const triangles = new Map<string, {
    lists: number[][];
    last?: { source: readonly number[]; kept: number[] };
  }>();
  return {
    uvs: (found) => {
      let byArt = uvs.get(found.found);
      if (byArt === undefined) {
        byArt = new Map();
        uvs.set(found.found, byArt);
      }
      let kept = byArt.get(found.art);
      if (kept === undefined) {
        kept = found.art === null ? regionPageUvs(found.found.region, found.found.page) : meshPageUvs(found.found.region, found.found.page, found.art);
        checkUvs(found.slot, found.region, 'page', kept);
        byArt.set(found.art, kept);
      }
      return kept;
    },
    triangles: (drawn) => {
      const key = `${drawn.slot}\u0000${drawn.attachment}`;
      let entry = triangles.get(key);
      if (entry === undefined) {
        entry = { lists: [] };
        triangles.set(key, entry);
      }
      const wanted = drawn.triangles;
      // The raw poser hands out the same frozen source each frame.
      if (entry.last?.source === wanted) return entry.last.kept;
      const equal = (list: readonly number[]): boolean => {
        if (list.length !== wanted.length) return false;
        for (let i = 0; i < list.length; i++) if (list[i] !== wanted[i]) return false;
        return true;
      };
      let kept = entry.lists.find(equal);
      if (kept === undefined) {
        kept = [...wanted];
        entry.lists.push(kept);
      }
      if (Object.isFrozen(wanted)) entry.last = { source: wanted, kept };
      return kept;
    },
  };
}
