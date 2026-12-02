import { PHYSICS_DEFAULTS } from '../../src/core/constraints_physics.ts';
import { physicsStepStability } from '../../src/timelines.ts';
import { validate } from './supplier-journal.ts';
import type { Artifacts } from './artifact-edits.ts';

/** A physics record's value as the parser reads it: the record's number, or the parser's default where it states none. */
function physicsValue(record: Record<string, unknown>, field: 'fps' | 'mass' | 'damping' | 'strength'): number {
  const v = record[field];
  return typeof v === 'number' ? v : PHYSICS_DEFAULTS[field];
}

/**
 * The strength that puts a physics record's step exactly on A23's stability
 * bound (issue #1416, part B), at the record's own fps, mass and damping:
 * `bound / (step · massInverse · step)`, the bound read off
 * `physicsStepStability` rather than restated. The edge mutants stand a
 * relative nudge either side of it, so the line they test is the formula's and
 * no number in them was tuned.
 */
function strengthOnTheStabilityBound(record: Record<string, unknown>): number {
  const step = 1 / physicsValue(record, 'fps');
  const massInverse = 1 / physicsValue(record, 'mass');
  return physicsStepStability(1, massInverse, physicsValue(record, 'damping'), step).bound / (step * massInverse * step);
}

/**
 * The stability clause's line for the broken skeleton's first physics
 * constraint, derived from the values the break left in the file: exactly one
 * A23 line, naming the constraint, the fps, and `k` and the bound as
 * `physicsStepStability` forms them — so the reading holds the sentence to the
 * formula, not to a number copied from a run.
 */
function oneStabilityLine(report: ReturnType<typeof validate>, broken: Artifacts, opens: (name: string) => string, keyed?: { strength: number; time: string }): { held: boolean; read: string } {
  const doc = JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> };
  const c = doc.constraints.find((x) => x.type === 'physics');
  if (c === undefined) return { held: false, read: 'the broken skeleton declares no physics constraint' };
  const strength = keyed === undefined ? physicsValue(c, 'strength') : Math.fround(keyed.strength);
  const at = physicsStepStability(strength, 1 / physicsValue(c, 'mass'), physicsValue(c, 'damping'), 1 / physicsValue(c, 'fps'));
  const lines = report.failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE').map((f) => f.detail);
  const want = [opens(String(c.name)), `fps ${physicsValue(c, 'fps')}`, ...(keyed === undefined ? [] : [`(the key at t=${keyed.time}s)`])];
  // The two printed numbers are read back: each must be `k` and the bound at the
  // places printed, and they must print apart exactly when they differ — so a
  // value a part in 10⁹ past the bound cannot read as equal to it.
  const printed = lines.length === 1 ? /strength·massInverse·step² = ([0-9.]+) must be < 2·\(1 \+ damping\^\(60·step\)\) = ([0-9.]+)/.exec(lines[0]) : null;
  const places = printed === null ? 0 : (printed[1].split('.')[1] ?? '').length;
  const numbersHold =
    printed !== null &&
    printed[1] === at.k.toFixed(places) &&
    printed[2] === at.bound.toFixed(places) &&
    places >= 4 &&
    (printed[1] === printed[2]) === (at.k === at.bound);
  return {
    held: !at.stable && numbersHold && lines.length === 1 && lines[0].startsWith(want[0]) && want.every((w) => lines[0].includes(w)),
    read: `k ${at.k} against bound ${at.bound}, printed ${printed === null ? 'unread' : `${printed[1]} against ${printed[2]}`}; ${lines.length} A23 line(s)${lines.length ? `: ${lines.join(' | ')}` : ''}`,
  };
}

export { oneStabilityLine, physicsValue, strengthOnTheStabilityBound };
