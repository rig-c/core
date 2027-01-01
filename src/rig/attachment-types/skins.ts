import type { RigSkinConstraintKey } from '../constraint-types.ts';
import type { RigLinkedMeshAttachment, RigMeshAttachment, RigRegionAttachment } from './drawables.ts';
import type { RigBoundingBoxAttachment, RigClippingAttachment, RigPathAttachment } from './vertex-shapes.ts';

/**
 * The two types the format holds and rigc's emitter does not cover. They are
 * in the type so a spec can *say* them and get a named `NotImplementedError`;
 * the alternative is the parser's own behaviour, which is to return `null` for
 * an unknown `type` and drop the attachment without a word
 * (`SkeletonJson.ts:653`).
 *
 * 🚧 It appears nowhere in the benchmark corpus, so it is not on the ladder's
 * critical path — which is the reason it is deferred rather than an oversight.
 * `linkedmesh` stood here beside it until issue #691; `RigLinkedMeshAttachment`
 * is the shape that replaced it.
 */
export interface RigUnimplementedAttachment {
  type: 'point';
  [field: string]: unknown;
}

export type RigAttachment =
  | RigRegionAttachment
  | RigLinkedMeshAttachment
  | RigMeshAttachment
  | RigBoundingBoxAttachment
  | RigClippingAttachment
  | RigPathAttachment
  | RigUnimplementedAttachment;

/** `slotName -> placeholderName -> attachment` (`SkeletonJson.ts:431-439`). */
export type RigSkinAttachments = Record<string, Record<string, RigAttachment>>;

/**
 * A skin's full 4.3 shape: attachments, plus the bones and constraints this skin
 * **activates** (`SkeletonJson.ts:377-429`).
 *
 * ⭐ The lists are not a second way to declare a bone or a constraint. They are
 * the other half of a switch whose first half already existed: a bone's
 * `skin: true` and a constraint's `skin: true` set `skinRequired`, and
 * `Skeleton.updateCache` starts every `skinRequired` object **inactive**, turning
 * it on only for the skin that names it here (`Skeleton.ts:191-217`; a listed
 * bone activates its whole ancestor chain). So either half alone is dead data,
 * in opposite directions and both in silence — `skin: true` with no list is a
 * bone that never poses, a list without `skin: true` is a list that changes
 * nothing — which is why rigc refuses both halves by name and
 * `A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED` checks the artifact for them.
 */
export interface RigSkinEntry {
  /** `slotName -> placeholderName -> attachment`. */
  attachments?: RigSkinAttachments;
  /** Bone names this skin activates. Each one must declare `skin: true`. */
  bones?: string[];
  /** `ik` constraint names this skin activates. Each must declare `skin: true`. */
  ik?: string[];
  transform?: string[];
  path?: string[];
  physics?: string[];
  slider?: string[];
}

/**
 * One skin, in either of two spellings.
 *
 * The short one — `slotName -> placeholderName -> attachment` — is the shape
 * every rig spec in this repository already uses and it stays exactly that. The
 * long one carries the 4.3 lists beside the attachments and is recognised by its
 * own keys (`RIG_SKIN_KEYS`); see `splitRigSkin` for the one ambiguity that
 * creates and how it is refused rather than guessed.
 */
export type RigSkin = RigSkinAttachments | RigSkinEntry;

/** The two halves of a skin entry, whichever spelling the spec used. */
export interface RigSkinParts {
  attachments: RigSkinAttachments;
  bones: string[];
  constraints: Record<RigSkinConstraintKey, string[]>;
  /** True when the spec used the long form. Only the messages care. */
  explicit: boolean;
}
