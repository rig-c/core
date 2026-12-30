import { validate } from '../../support/supplier-journal.ts';
import { physicsRuleFor } from '../../../src/timelines.ts';

/**
 * Exactly as many A23 lines as `opens` names, the i-th opening with `opens[i]`
 * and every one carrying each of `carries` (issue #1422) — the reading for a
 * break whose verdict is a sentence about one value, where `oneStabilityLine`
 * reads `k` and the bound.
 */
function a23LinesSay(report: ReturnType<typeof validate>, opens: readonly string[], carries: readonly string[]): { held: boolean; read: string } {
  const lines = report.failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE').map((f) => f.detail);
  const held = lines.length === opens.length && lines.every((line, i) => line.startsWith(opens[i]) && carries.every((c) => line.includes(c)));
  return { held, read: `${lines.length} A23 line(s), ${opens.length} wanted${lines.length ? `: ${lines.join(' | ')}` : ''}` };
}

/** The damping row's reason at 1, as the row states it — read off the row rather than retyped, so the mutants hold the sentence to the table. */
function dampingAt1Says(): string {
  const arm = physicsRuleFor('damping')?.basis.find((one) => one.when(1));
  return arm === undefined ? 'no damping arm holds for 1' : arm.kind === 'arithmetic' ? arm.expression : arm.does;
}

/**
 * The largest double below 1, and the first rate at which the runtime's own
 * `damping ** (60 * step)` rounds it to exactly 1 (issue #1422) — the rate is
 * found, not typed: the walk stops at the first fps from 60 where the decay is 1.
 */
const DAMPING_JUST_BELOW_1 = 1 - Number.EPSILON / 2;
const FPS_WHERE_THE_DECAY_ROUNDS_TO_1 = ((): number => {
  for (let fps = 60; fps < 100000; fps++) if (DAMPING_JUST_BELOW_1 ** (60 * (1 / fps)) === 1) return fps;
  return Number.NaN;
})();

export { a23LinesSay, dampingAt1Says, DAMPING_JUST_BELOW_1, FPS_WHERE_THE_DECAY_ROUNDS_TO_1 };
