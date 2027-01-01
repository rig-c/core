import type { AttachmentRef } from '../../meshquality/contract/geometry.ts';

export function nameOf(ref: AttachmentRef): string {
  return `${ref.skin ?? '(no skin)'}/${ref.slot}/${ref.attachment}`;
}

export function sameRef(a: AttachmentRef, b: AttachmentRef): boolean {
  return a.skin === b.skin && a.slot === b.slot && a.attachment === b.attachment;
}

/** A refusal the operation reports rather than throws: the input is well formed and the request cannot be met. */
export class Stop extends Error {
  constructor(
    readonly reason: 'invalid-input' | 'unsupported-topology',
    readonly code: string,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
  }
}

/**
 * Why an attempt was refused: the constraint's name, or — when the deviation floor refused it without a
 * measurement — a thunk that measures the attempt in full and returns the name the measurement gives, so whatever
 * reads it reads what an unfloored run would have written.
 */
export type Refusal = string | FloorRefusal;

/**
 * A refusal the deviation floor decided (issue #1279), read since issue #1309 before any structure is built for the
 * attempt. Reading it names the attempt as the full path does — its structural reason when the structure refuses
 * it, else the rows' — in the state it was tried in. `decidedByFloor` is what the observer reads: whether the path
 * before #1309, which read the floor after every structural check, would have been decided by it — so an attempt
 * the structure refuses reads false, as it did. It is computed only when an observer or the floor audit is attached;
 * with neither it reads true and nothing reads it.
 */
export interface FloorRefusal {
  (): string;
  decidedByFloor: boolean;
}

export function refusalText(refusal: Refusal): string {
  return typeof refusal === 'string' ? refusal : refusal();
}
