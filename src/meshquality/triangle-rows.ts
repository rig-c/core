import { areaBand, triangleAreas } from '../areaband.ts';
import { r6 } from '../mesh/geometry.ts';
import type { Refuse } from '../meshskinning/declaration.ts';
import { nameOf } from './attachment.ts';
import type { MeasureRow, MeshMeasureInput } from './contract.ts';
import { NOTHING_WORSE, measuredRow, type Built, type RowSpec } from './rows.ts';

export function triangleRows(refuse: Refuse, input: MeshMeasureInput, world: readonly number[]): Built[] {
  const { attachment, source, targets } = input;
  const { points } = source;
  const spec = (code: string, unit: MeasureRow['unit']): RowSpec => ({ code, unit, region: null, attachment });
  const rows: Built[] = [];
  const areas = triangleAreas(world, source.triangles);
  const band = areaBand(areas, world);
  // Overflow would make the sign test vacuous and can turn the angle percentile into NaN.
  if (!Number.isFinite(band)) {
    refuse('REDUCE_INPUT_MISSING', `attachment ${nameOf(attachment)}: source.points gives a triangle area band of ${band}; required coordinates with a finite area band in Spine world`);
  }
  let flipped = 0;
  let flippedWorst = -1;
  let degenerate = 0;
  let degenerateWorst = -1;
  areas.forEach((a, t) => {
    if (Math.abs(a) <= band) {
      degenerate++;
      if (degenerateWorst === -1 || Math.abs(a) < Math.abs(areas[degenerateWorst])) degenerateWorst = t;
    } else if (a < 0) {
      flipped++;
      if (flippedWorst === -1 || a < areas[flippedWorst]) flippedWorst = t;
    }
  });
  rows.push(measuredRow(spec('MQ_ORIENTATION', 'count'), flipped, { op: '<=', value: 0 }, flippedWorst === -1 ? NOTHING_WORSE : { at: { triangle: flippedWorst } }, true));
  rows.push(measuredRow(spec('MQ_DEGENERATE', 'count'), degenerate, { op: '<=', value: 0 }, degenerateWorst === -1 ? NOTHING_WORSE : { at: { triangle: degenerateWorst } }, true));
  let smallest = Infinity;
  let smallestAt = 0;
  for (let t = 0; t * 3 + 2 < source.triangles.length; t++) {
    const corner = [points[source.triangles[t * 3]], points[source.triangles[t * 3 + 1]], points[source.triangles[t * 3 + 2]]];
    for (let k = 0; k < 3; k++) {
      const o = corner[k];
      const p = corner[(k + 1) % 3];
      const q = corner[(k + 2) % 3];
      const ux = p[0] - o[0];
      const uy = p[1] - o[1];
      const vx = q[0] - o[0];
      const vy = q[1] - o[1];
      const angle = (Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180) / Math.PI;
      if (angle < smallest) {
        smallest = angle;
        smallestAt = t;
      }
    }
  }
  rows.push(
    measuredRow(spec('MQ_MIN_ANGLE', 'degrees'), r6(smallest), targets.minAngle === undefined ? null : { op: '>=', value: targets.minAngle }, { at: { triangle: smallestAt } }, true),
  );
  return rows;
}
