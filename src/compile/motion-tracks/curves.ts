import { CompileError } from '../../errors.ts';
import { refuseNumbersTheFileCannotCarry } from '../../keys.ts';
import type { EasingHandles, MotionSpec } from '../../types.ts';
import { easingCurve } from '../keys-colour.ts';
import { trackFloat } from './key.ts';

/**
 * The raw-curve escape hatch: absolute (time, value) control points, verbatim.
 *
 * ⭐ Named easings stay the recommended path: a handle set with
 * a name is reusable, reviewable and retargetable, and it is what makes a motion
 * spec readable as intent rather than as numbers. But a named easing can only say
 * "the same shape, everywhere", and an editor export says a different shape per
 * key per channel — rung 3 of the benchmark ladder carries 54 bezier keys and no
 * two of them share handles. Refusing to express that would not make rigc's
 * output better; it would make rigc unable to state what Spine's format holds,
 * which is the same blocker as the bone tree being code, one layer down.
 *
 * So this is the escape hatch, and it is shaped like one: the numbers are the
 * file's own, checked for length and finiteness and passed through. What it is
 * NOT is a second way to write an easing — a key may carry `ease` or `curve`,
 * never both.
 *
 * ⚠️ These are ABSOLUTE (time, value) points, not the normalised graph-view
 * handles an editor shows. Writing the handles here would load without error and
 * produce a different curve, which is exactly the
 * trap `bezierForChannel` exists to keep authors out of.
 */
export function rawCurve(curve: number[] | 'stepped', channels: number, where: string, at: string): number[] | 'stepped' {
  if (curve === 'stepped') return 'stepped';
  if (!Array.isArray(curve)) throw new CompileError(`${where} (t=${at}): curve must be an array or "stepped"`, 'CE_COMPILE_CURVE_NOT_ARRAY');
  if (curve.length !== channels * 4) {
    // A short array multiplies `undefined` into the cubic and yields NaN with no
    // error at all — case 6g, and the reason A05 exists.
    throw new CompileError(
      `${where} (t=${at}): raw curve has ${curve.length} numbers, this timeline needs ${channels} channel(s) x 4 = ${channels * 4}`, 'CE_COMPILE_CURVE_CHANNEL_COUNT',
    );
  }
  for (const n of curve) {
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw new CompileError(`${where} (t=${at}): raw curve holds a non-finite value ${JSON.stringify(n)}`, 'CE_COMPILE_CURVE_VALUE_NONFINITE');
    }
  }
  return curve.map((n) => trackFloat(where, 'curve', n));
}

export function easingHandles(motion: MotionSpec, name: string, where: string): EasingHandles {
  const handles = motion.easings && Object.hasOwn(motion.easings, name) ? motion.easings[name] : undefined;
  if (!handles) throw new CompileError(`${where}: unknown easing "${name}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
  return handles;
}

/** Even finite handles and endpoints can overflow when the curve is scaled. */
export function namedCurve(where: string, ...args: Parameters<typeof easingCurve>): number[] | 'stepped' {
  const curve = easingCurve(...args);
  if (curve !== 'stepped' && curve.some((n) => !Number.isFinite(n))) {
    refuseNumbersTheFileCannotCarry(curve, where, ([i]) => `curve[${i}] at t=${args[1]}`);
  }
  return curve;
}
