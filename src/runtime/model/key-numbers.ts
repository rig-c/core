import type { CoreKey } from '../../core/animation.ts';
import { CURVE_BEZIER, POLYLINE, type RuntimeCurve } from '../curves.ts';
import { RuntimeInputError } from './refusals.ts';

type KeySource = { readonly time: number; readonly stated?: CoreKey['stated'] | number };

export function nonfiniteKeyNumber(where: string, value: number, stated?: number): never {
  const source = stated === undefined ? '' : ` (stated ${stated})`;
  throw new RuntimeInputError(`${where} is ${value}${source}, expected a finite Float32 number`);
}

/** The reader kept finite doubles, but the pose reads the stored Float32 keys and curve samples. */
export function checkedCurve(curve: RuntimeCurve, keys: readonly KeySource[], where: string): RuntimeCurve {
  for (let i = 0; i < keys.length; i++) {
    const time = curve.times[i];
    const stated = keys[i].stated;
    if (!Number.isFinite(time)) {
      nonfiniteKeyNumber(`${where} key ${i + 1} time`, time, typeof stated === 'number' ? stated : stated?.time);
    }
    for (let c = 0; c < curve.channels; c++) {
      const cell = i * curve.channels + c;
      const value = curve.values[cell];
      if (!Number.isFinite(value)) {
        nonfiniteKeyNumber(`${where} key ${i + 1} channel ${c + 1}`, value, typeof stated === 'number' ? undefined : stated?.values[c]);
      }
      if (curve.kinds[i] !== CURVE_BEZIER) continue;
      const start = cell * POLYLINE;
      for (let q = 2; q < POLYLINE - 2; q++) {
        const point = curve.polylines[start + q];
        if (!Number.isFinite(point)) {
          nonfiniteKeyNumber(`${where} key ${i + 1} channel ${c + 1} Bézier sample ${q >> 1} ${q % 2 === 0 ? 'time' : 'value'}`, point);
        }
      }
    }
  }
  return curve;
}
