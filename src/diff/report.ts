import { diffAnimations } from './animations.ts';
import { attachmentFacts, diffAttachments } from './attachments.ts';
import { diffConstraints } from './constraints.ts';
import { skeletonInput } from './input.ts';
import { isObj, type Json, objs } from './json.ts';
import { diffEvents, diffHeader } from './metadata.ts';
import type { DiffAnimationPair, DiffReport } from './report-types.ts';
import { diffBones, diffSlots } from './setup.ts';

/**
 * What a caller may tell `diffSkeletons` that neither file can say itself.
 *
 * Only the animation pairing today, and it is an INPUT in the sense
 * `bonedist`'s correspondence file is one: two skeletons cannot derive which of
 * their shots are the same shot, so a value worked out here would be a guess
 * reported as a measurement.
 */
export interface DiffOptions {
  /** `--as <candidate>=<reference>`, in the order the caller stated them. */
  animationPairs?: readonly DiffAnimationPair[];
}

function orientation(root: Json): Record<string, number> {
  const attachments = attachmentFacts(root);
  return {
    bones: objs(root.bones).length,
    slots: objs(root.slots).length,
    skins: objs(root.skins).length,
    attachments: attachments.byKey.size,
    constraints: objs(root.constraints).length,
    animations: isObj(root.animations) ? Object.keys(root.animations).length : 0,
    events: isObj(root.events) ? Object.keys(root.events).length : 0,
  };
}

export function diffSkeletons(candidate: unknown, reference: unknown, options?: DiffOptions): DiffReport {
  const c = skeletonInput(candidate, 'candidate');
  const r = skeletonInput(reference, 'reference');
  const animationPairs = options?.animationPairs ?? [];
  return {
    sections: [
      diffBones(c, r),
      diffSlots(c, r),
      diffAttachments(c, r),
      diffConstraints(c, r),
      diffAnimations(c, r, animationPairs),
      diffEvents(c, r),
    ],
    header: diffHeader(c, r),
    candidate: orientation(c),
    reference: orientation(r),
  };
}
