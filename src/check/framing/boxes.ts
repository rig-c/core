import { boxHeight, boxWidth, frameContentBox, type BoxPair, type ContentBox } from '../../framing.ts';
import type { Viewport } from '../../render_shared.ts';
import type { Plate, RGBA } from '../../../tools/plate.ts';
import { CheckError } from '../error.ts';
import type { PreparedSet } from '../types.ts';

export function checkContentBox(label: string, box: ContentBox): void {
  for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
    if (!Number.isFinite(box?.[edge])) {
      throw new CheckError(`${label}.${edge} is ${box?.[edge]}, expected a finite pixel coordinate`);
    }
  }
  const width = boxWidth(box);
  const height = boxHeight(box);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new CheckError(`${label} spans ${width}x${height}, expected finite positive pixel spans`);
  }
}

/** A blank frame has an explicit null. A hole would silently drop a measurement,
 * and an extra box could move the geometry seed without entering the fit. */
export function checkPairing(prepared: PreparedSet[], referenceBoxes: Array<ContentBox | null>): void {
  let count = 0;
  for (let i = 0; i < prepared.length; i++) {
    const pairs = prepared[i]?.pairs;
    if (!Object.hasOwn(prepared, i) || !Array.isArray(pairs)) {
      throw new CheckError(`framing prepared[${i}].pairs is ${pairs}, expected a frame pair array`);
    }
    for (let j = 0; j < pairs.length; j++) {
      if (!Object.hasOwn(pairs, j) || !Array.isArray(pairs[j]?.frame?.pieces)) {
        throw new CheckError(`framing prepared[${i}].pairs[${j}] has no own frame with pieces, expected a posed frame`);
      }
    }
    count += pairs.length;
  }
  if (!Array.isArray(referenceBoxes) || referenceBoxes.length !== count) {
    throw new CheckError(`framing referenceBoxes has ${referenceBoxes?.length} entries, expected ${count} (one per frame pair)`);
  }
  for (let i = 0; i < count; i++) {
    if (!Object.hasOwn(referenceBoxes, i)) {
      throw new CheckError(`framing referenceBoxes[${i}] is missing, expected a content box or null`);
    }
    const box = referenceBoxes[i];
    if (box !== null) checkContentBox(`framing referenceBoxes[${i}]`, box);
  }
}

/**
 * The two content boxes of every frame that has both, in one array.
 *
 * Per frame rather than unioned, because that is what the fit is made from — see
 * `fitFraming`. `referenceBoxes` is indexed the same way `prepared.flatMap(pairs)`
 * is, which is the order it was built in.
 */
export function pairUpBoxes(
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  viewport: Viewport,
  background: RGBA,
  level: number,
  referenceBoxes: Array<ContentBox | null>,
): BoxPair[] {
  checkPairing(prepared, referenceBoxes);
  const out: BoxPair[] = [];
  let at = 0;
  for (const p of prepared) {
    for (const pair of p.pairs) {
      const reference = referenceBoxes[at++];
      const candidate = frameContentBox(pair.frame, pages, viewport, background, level);
      if (candidate && reference) out.push({ candidate, reference });
    }
  }
  return out;
}
