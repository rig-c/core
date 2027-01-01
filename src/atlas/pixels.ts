import { CompileError } from '../errors.ts';
import { Plate } from '../../tools/plate.ts';
import type { AtlasRegion } from './reader.ts';
import type { CellShape } from './cells.ts';

/**
 * Copy the texels a region owns (`CellShape.mask`) onto a page, with the
 * values `extrudeCell` gives them — the second of `shape: 'polygon'`'s two
 * drawing passes (see `packAtlas`).
 */
export function extrudeOwned(page: Plate, source: Plate, cellX: number, cellY: number, padding: number, shape: CellShape): void {
  const w = source.width;
  const h = source.height;
  const dst = page.data;
  const src = source.data;
  for (let cy = 0; cy < shape.height; cy++) {
    const sy = Math.max(0, Math.min(h - 1, cy - padding));
    const srcRow = sy * w * 4;
    const dstRow = (cellY + cy) * page.width * 4;
    for (let cx = 0; cx < shape.width; cx++) {
      if (shape.mask[cy * shape.width + cx] === 0) continue;
      const sx = Math.max(0, Math.min(w - 1, cx - padding));
      const s = srcRow + sx * 4;
      const d = dstRow + (cellX + cx) * 4;
      dst[d] = src[s];
      dst[d + 1] = src[s + 1];
      dst[d + 2] = src[s + 2];
      dst[d + 3] = src[s + 3];
    }
  }
}

/**
 * Copy one region's pixels onto a page, and fill its gutter by extending its
 * edges outwards.
 *
 * ⭐ **This is what makes the packed render agree with the unpacked one, and it is
 * not an optimisation.**
 * The rasteriser samples a page bilinearly and `bilinear` CLAMPS its taps to the
 * page's bounds ([`src/render.ts`](../render.ts)) — so on an unpacked page, where
 * the region IS the page, a sample at the region's outer edge reads that edge
 * twice. Pack the same region into the middle of a bigger page and the clamp
 * stops happening: the second tap is now whatever is next door. Transparent
 * gutter is not a fix, it is a different wrong answer — the edge would fade.
 *
 * Extending the edge outwards reproduces the clamp exactly, because it makes the
 * neighbouring texel equal to the edge texel, which is what the clamp returned.
 * One pixel is all bilinear can reach; the gutter is `padding` pixels because a
 * consumer that mipmaps the page averages 2x2 blocks and 2 keeps that average
 * inside the region's own colours one level down. Hence `DEFAULT_PADDING = 2`:
 * 1 is the correctness floor, 2 is the floor plus one level of headroom, and 0
 * would put two unrelated drawings in adjacent texels.
 */
export function extrudeCell(page: Plate, source: Plate, cellX: number, cellY: number, padding: number): void {
  const w = source.width;
  const h = source.height;
  // Copy each clamped row in one span. Only the gutters repeat edge pixels.
  const dst = page.data;
  const src = source.data;
  for (let cy = 0; cy < h + 2 * padding; cy++) {
    const sy = Math.max(0, Math.min(h - 1, cy - padding));
    const start = sy * w * 4;
    const left = ((cellY + cy) * page.width + cellX + padding) * 4;
    const right = left + w * 4;
    // With an empty source the scalar reads wrote zero throughout the cell.
    if (w === 0 || h === 0) {
      dst.fill(0, left - padding * 4, right + padding * 4);
      continue;
    }
    dst.set(src.subarray(start, start + w * 4), left);
    for (let p = 0; p < padding; p++) {
      for (let c = 0; c < 4; c++) {
        dst[left - (p + 1) * 4 + c] = dst[left + c];
        dst[right + p * 4 + c] = dst[right - 4 + c];
      }
    }
  }
}

// ---------------------------------------------------------------------------
// reading one region back out of a page
// ---------------------------------------------------------------------------

/**
 * One region's drawing, lifted off its page.
 *
 * Two callers, and they are the reason this is a function rather than two loops:
 * the compiler needs a part's own pixel grid when a generator measures the art
 * (a contour mesh traces its alpha), and the selftest needs it to assert that a
 * packed region is a LOSSLESS copy of the loose PNG it came from. One extractor
 * means the proof and the use cannot drift.
 *
 * The result is `originalWidth x originalHeight` — the untrimmed drawing — with
 * the kept rectangle placed at its trim offset and the rest left transparent.
 * `offsetY` is measured from the drawing's BOTTOM (the format's convention) and
 * a plate's rows run downwards, so the kept rectangle's top row is
 * `originalHeight - offsetY - height`.
 *
 * ## A rotated region is MEASURED, not guessed at (issue #570)
 *
 * This refused a rotated region until 2026-09-17, on the argument that the
 * runtime holds "three opinions" about the mapping. Measurement refutes the
 * argument: the three are not three readings of one mapping, they are one
 * mapping and two places that do not implement it.
 *
 *   * `MeshAttachment.computeUVs` (spine-core 4.3.13,
 *     `dist/attachments/MeshAttachment.js:126-162`) is the one routine that
 *     states where a region's texels are for **all four** `degrees`, and it is
 *     the routine `substituteTexture` in [`src/render.ts`](../render.ts) already
 *     goes through. The loop below inverts what it samples: `PKR02` asks it,
 *     for every texel of every region of the corpus atlases, which page texel
 *     the runtime samples and compares the lift — 132 regions, 2,848,402
 *     texels, 0 apart, three of them turned (90 twice, 270 once) and each of
 *     those lifting differently with the turn ignored; `PK29` lifts the
 *     packer's fixture at each of 0, 90, 180 and 270 back to its PNG byte for
 *     byte;
 *   * `TextureAtlas`'s `u2`/`v2` (`dist/TextureAtlas.js:164-171`) transpose the
 *     rectangle at 90 and not at 270, so at 270 they describe a rectangle the
 *     page does not have — but `MeshAttachment.computeUVs` never reads them for
 *     an atlas region, and neither does this;
 *   * `RegionAttachment.computeUVs` (`dist/attachments/RegionAttachment.js:156-167`)
 *     assigns the turned corner order at 90 and at nothing else, which is a
 *     region-attachment rendering defect (issue #199) and not a statement about
 *     where the drawing sits.
 *
 * On texel centres — at 90 and 270 measured against the runtime's sampling
 * (`PKR02`), at 180 against the packer fixture's turn (`PK29`) — the mapping
 * puts kept-rectangle pixel `(x, y)` — `x` from the drawing's left, `y` down from `top` — at page
 * pixel `(X + x, Y + y)` unturned, `(X + y, Y + width - 1 - x)` at 90,
 * `(X + width - 1 - x, Y + height - 1 - y)` at 180 and
 * `(X + height - 1 - y, Y + x)` at 270, writing `X`/`Y` for the region's own
 * `x`/`y`; the packed footprint is `height x width` for the two quarter turns
 * and `width x height` for the other two. `repackRotatedTrimmed` in
 * `selftest.ts` derived the same 270 mapping for issue #199's fixture, and had
 * been shipping it green, while this comment claimed the mapping was unknowable.
 *
 * ⚠️ Any other `degrees` takes the unturned branch, because that is what the
 * runtime does with it: `regionFields.rotate` (`dist/TextureAtlas.js:87-93`)
 * `parseInt`s the value without checking it, and `computeUVs` falls to
 * `default:` for everything that is not 90, 180 or 270. Reading such a region
 * unturned is not a guess, it is agreement with the thing that will draw it.
 *
 * rigc's own packer still never rotates (`PACK_NO_ROTATE`), so only a foreign
 * atlas reaches any branch but the first.
 */
export function extractRegion(page: Plate, region: AtlasRegion): Plate {
  // Parsing mirrors the runtime's parseInt, including NaN. A typed-array
  // read at NaN would silently turn an opaque texel transparent.
  for (const field of ['x', 'y', 'width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight'] as const) {
    const value = region[field];
    if (!Number.isSafeInteger(value)) {
      throw new CompileError(
        `region "${region.name}" has ${field}=${value}; extracting pixels requires integer texel coordinates and sizes`,
        'CE_ATLAS_REGION_GEOMETRY',
      );
    }
  }
  const out = new Plate(region.originalWidth, region.originalHeight);
  const top = region.originalHeight - region.offsetY - region.height;
  const { degrees } = region;

  // A fully in-bounds, unturned rectangle has contiguous source rows.
  // Keep the scalar reads for clipped rectangles and turned regions.
  const { x: left, y: firstRow, width, height, offsetX } = region;
  if (
    degrees !== 90 && degrees !== 180 && degrees !== 270 &&
    Number.isSafeInteger(page.width) &&
    left >= 0 && firstRow >= 0 && width > 0 && height > 0 &&
    left + width <= page.width && firstRow + height <= page.height &&
    offsetX >= 0 && top >= 0 && offsetX + width <= out.width && top + height <= out.height
  ) {
    for (let y = 0; y < height; y++) {
      const start = ((firstRow + y) * page.width + left) * 4;
      const destination = ((top + y) * out.width + offsetX) * 4;
      out.data.set(page.data.subarray(start, start + width * 4), destination);
    }
    return out;
  }
  for (let y = 0; y < region.height; y++) {
    for (let x = 0; x < region.width; x++) {
      const px =
        degrees === 90
          ? region.x + y
          : degrees === 180
            ? region.x + region.width - 1 - x
            : degrees === 270
              ? region.x + region.height - 1 - y
              : region.x + x;
      const py =
        degrees === 90
          ? region.y + region.width - 1 - x
          : degrees === 180
            ? region.y + region.height - 1 - y
            : degrees === 270
              ? region.y + x
              : region.y + y;
      out.set(region.offsetX + x, top + y, page.get(px, py));
    }
  }
  return out;
}
