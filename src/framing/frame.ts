import { Plate, type RGBA } from '../../tools/plate.ts';
import { fill, pageFor } from '../render_shared/draw.ts';
import type { Frame, Viewport } from '../render_shared/pose.ts';
import { rasterisePiece } from '../render_shared/raster.ts';
import { projector } from '../render_shared/viewport.ts';
import { checkPlate, rgbaLength } from './contrast.ts';
import { contentBoxOfPlate, type ContentBox, type ScanWindow } from './content.ts';

/** Every pixel a frame's pieces could touch, as an integer scan window. */
function pieceWindow(frame: Frame, viewport: Viewport): ScanWindow | null {
  const project = projector(viewport);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const piece of frame.pieces) {
    for (let i = 0; i < piece.world.length; i += 2) {
      let px: number;
      let py: number;
      try {
        [px, py] = project(piece.world[i], piece.world[i + 1]);
      } catch (err) {
        const match = err instanceof Error ? /projects to (\([^)]+\)), expected finite pixel coordinates$/.exec(err.message) : null;
        if (match !== null) {
          throw new Error(`slot "${piece.slot}" projected vertex ${i / 2} is ${match[1]}, expected finite frame coordinates`);
        }
        throw err;
      }
      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        throw new Error(`slot "${piece.slot}" projected vertex ${i / 2} is (${px}, ${py}), expected finite frame coordinates`);
      }
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return {
    minX: Math.floor(minX) - 1,
    minY: Math.floor(minY) - 1,
    maxX: Math.ceil(maxX) + 2,
    maxY: Math.ceil(maxY) + 2,
  };
}

/**
 * The content box of one candidate frame, drawn into `viewport`.
 *
 * Composited rather than measured piece by piece: two nearly-transparent parts
 * overlapping at an extreme edge are content together and neither alone, and the
 * reference side is a composite, so this one has to be too.
 */
export function frameContentBox(
  frame: Frame,
  pages: Map<string, Plate>,
  viewport: Viewport,
  background: RGBA,
  level: number,
): ContentBox | null {
  const window = pieceWindow(frame, viewport);
  if (!window) return null;
  rgbaLength('frameContentBox viewport', viewport.width, viewport.height);
  const plate = new Plate(viewport.width, viewport.height);
  fill(plate, background);
  const project = projector(viewport);
  for (const piece of frame.pieces) {
    const page = pageFor(pages, piece);
    checkPlate(`atlas page "${piece.page}"`, page);
    rasterisePiece(page, piece, project, viewport, (px, py, r, g, b, a) => {
      plate.blend(px, py, [r, g, b, a]);
    });
  }
  return contentBoxOfPlate(plate, background, level, window);
}
