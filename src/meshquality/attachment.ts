import type { AttachmentRef } from './contract.ts';

/** `skin/slot/attachment`, the way every message names the attachment. */
export function nameOf(ref: AttachmentRef): string {
  return `${ref.skin ?? '(no skin)'}/${ref.slot}/${ref.attachment}`;
}
