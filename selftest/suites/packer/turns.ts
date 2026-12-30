import { Plate } from '../../../tools/plate.ts';

/**
 * The four `degrees` values `MeshAttachment.computeUVs` gives their own branch.
 *
 * Every other integer the atlas parser accepts — and it accepts any, `rotate:`
 * is a bare `parseInt` — falls to the same `default:` as 0 in the runtime, so
 * there is no fifth case to cover and no fifth case to refuse.
 */
export const TURNS = [0, 90, 180, 270] as const;


/** The same plate turned by a quarter, a half or three quarters — the asymmetry probe. */
export function plateTurned(plate: Plate, degrees: number): Plate {
  const out = degrees === 180 ? new Plate(plate.width, plate.height) : new Plate(plate.height, plate.width);
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      if (degrees === 90) out.set(y, plate.width - 1 - x, plate.get(x, y));
      else if (degrees === 180) out.set(plate.width - 1 - x, plate.height - 1 - y, plate.get(x, y));
      else out.set(plate.height - 1 - y, x, plate.get(x, y));
    }
  }
  return out;
}

/** Whether two plates are the same size and the same bytes. */
export function samePlate(a: Plate, b: Plate): boolean {
  return a.width === b.width && a.height === b.height && a.data.every((v, k) => v === b.data[k]);
}
