import type { AcceptedOperation } from '../meshquality/contract/reduction.ts';
import type { Run } from './state.ts';

/**
 * Record an accepted step (issue #1268) and say whether the call's `stopAfterAccepted` is now reached — checked
 * straight after the step, before the budget is read again, so the replay stops in exactly the state the
 * unreplayed run held after that step.
 */
export function accept(run: Run, kind: AcceptedOperation['kind'], sourceVertices: number[]): boolean {
  if ((kind === 'boundary-run' || kind === 'line-run') && run.plant === 'run-split-per-vertex') {
    for (const v of sourceVertices) run.acceptedAt.push({ step: run.steps, kind: 'removal', count: 1, sourceVertices: [v] });
  } else {
    run.acceptedAt.push({ step: run.steps, kind, count: kind === 'insertion' ? 1 : sourceVertices.length, sourceVertices: [...sourceVertices] });
  }
  const stop = run.input.stopAfterAccepted;
  if (stop === undefined) return false;
  const at = run.plant === 'stop-one-early' ? stop - 1 : run.plant === 'stop-one-late' ? stop + 1 : stop;
  return run.acceptedAt.length >= at;
}
