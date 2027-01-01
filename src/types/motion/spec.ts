import type { MotionDeformTrack, MotionSequenceTrack } from './attachment-tracks.ts';
import type { MotionIkTrack, MotionPhysics, MotionTransformTrack } from './constraints.ts';
import type { EasingHandles, MotionTrack } from './value-tracks.ts';

/**
 * One slot moved, at one draw-order key: `offset` positions later in the array.
 *
 * ⚠️ The offset is counted against the SETUP order, not against wherever the
 * slot ended up at the previous key — `readDrawOrder` rebuilds the whole
 * permutation from the setup array every time (SkeletonJson.ts:1336-1374). A key
 * is a complete statement of the change, not an edit to the one before it.
 */
export interface MotionDrawOrderOffset {
  slot: string;
  /** How many places later this slot is drawn. Negative moves it earlier. */
  offset: number;
}

/**
 * One key of the whole-animation draw-order timeline.
 *
 * A key with **no** `offsets` restores the setup draw order — that is the
 * parser's own encoding (`readDrawOrder` returns null, and the timeline sets the
 * setup array), and it is how an animation that has swapped two slots puts them
 * back.
 */
export interface MotionDrawOrderKey {
  /** Time in seconds. */
  t: number;
  offsets?: MotionDrawOrderOffset[];
}

/**
 * One firing of a declared event, at one time.
 *
 * ⚠️ Like `drawOrder` and unlike a `track`, this timeline names **no target**:
 * 4.3 writes it as `animations.<a>.events` beside `bones` and `slots`
 * (SPEC_COVERAGE part 1-8), and there is one per animation. The `name` picks
 * an entry out of the rig spec's `events` table; the optional payload fields
 * override that entry's defaults for this firing only.
 *
 * A key with no `int`/`float`/`string` inherits the event's setup payload
 * (`:1250-1252`) — which is what the editor writes, and why `{ "t": 0.5,
 * "name": "footstep" }` is the common shape.
 */
export interface MotionEventKey {
  /** Time in seconds. */
  t: number;
  /** An event the rig spec declares. A miss throws in the parser; rigc refuses it. */
  name: string;
  /** Payload overrides for this firing. Omit to inherit the event's defaults. */
  int?: number;
  float?: number;
  string?: string;
  /** Read only when the declared event carries an `audio` path — see `RigEvent`. */
  volume?: number;
  balance?: number;
}

export interface MotionAnimation {
  /** Declared, then verified against the compiled result (rule 4). */
  duration: number;
  /**
   * Player hint only; not expressible in skeleton JSON, and therefore optional.
   *
   * ⚠️ It was declared required until issue #307 put a parser in front of this
   * type and the corpus disagreed: 20 of the 37 motion specs in the repository
   * name no `loop` at all. Nothing in the emitted artifact depends on it, so a
   * required-field refusal here would have refused most of the benchmark corpus
   * over a field the compiler never reads.
   */
  loop?: boolean;
  note?: string;
  tracks: MotionTrack[];
  /**
   * IK constraint timelines, one entry per constraint.
   *
   * ⭐ Not a `track`, and the reason is the key rather than the target. A track's
   * key is one `v` — an array, a name, or nothing — and these three families each
   * carry a shape of their own: five named fields for IK, six for a transform
   * constraint, and for a deform a sparse run whose meaning depends on the
   * attachment. Folding them into `MotionKey` would make `v` mean four different
   * things depending on `property`, and the type would stop documenting any of
   * them. So they sit beside `tracks`, where 4.3 also writes them
   * (`animations.<a>.ik`, `.transform`, `.attachments`).
   */
  ik?: MotionIkTrack[];
  /** Transform constraint timelines, one entry per constraint. */
  transform?: MotionTransformTrack[];
  /** Deform timelines, one entry per skin/slot/attachment triple. */
  deform?: MotionDeformTrack[];
  /**
   * Sequence timelines, one entry per skin/slot/attachment triple — the other
   * of the two timelines an attachment carries, beside `deform` for the same
   * reason: a key of three named fields aimed at an attachment rather than at a
   * slot.
   */
  sequence?: MotionSequenceTrack[];
  /**
   * The draw-order timeline. **One per animation, and it names no target** —
   * which is why it is not a `track`: 4.3 writes it as `animations.<a>.drawOrder`
   * beside `bones` and `slots`, not inside either (SPEC_COVERAGE part 1-8).
   *
   * Draw order is the one thing about a slot that the slots array already
   * states (rule R4), so this timeline is the only way to say it changes over
   * time. First needed at ladder rung 5.
   */
  drawOrder?: MotionDrawOrderKey[];
  /**
   * The event timeline. One per animation, names no target, and for the same
   * reason `drawOrder` is not a `track`. First needed at the spineboy rung.
   */
  events?: MotionEventKey[];
}

/**
 * Setup pose per slot. Declared, never inferred — rule 5. It decides which of
 * the two overlay mechanisms a slot uses:
 *   - an attachment + alpha 0  => the lid tier, driven by rgba timelines;
 *   - attachment null          => the swap tier, driven by attachment timelines
 *                                 (null = the untouched base pixels show).
 */
export interface MotionSetupSlot {
  attachment?: string | null;
  /** [r, g, b, a] in 0..1. Omit for opaque white. */
  color?: [number, number, number, number];
}

export interface MotionSpec {
  spec: 'rigc-motion/1';
  /**
   * The rig this spec was authored against — it must equal the rig spec's
   * `name`, and a mismatch is a compile error rather than a silent pairing.
   *
   * It named a hard-coded table until 2026-08-22; now it names a file's own
   * name, and the file's path comes from the cuts table. The check is kept
   * because the keys in here are aimed at bones by NAME: pair the spec with
   * another rig whose names happen to overlap and every one of them lands on
   * something that means something else.
   */
  archetype: string;
  cut: string;
  note?: string;
  easings: Record<string, EasingHandles>;
  groups?: Record<string, string[]>;
  setup?: Record<string, MotionSetupSlot>;
  /** Physics constraints by name. Emitted into the 4.3 `constraints` array. */
  physics?: Record<string, MotionPhysics>;
  animations: Record<string, MotionAnimation>;
  /** Player-side AnimationStateData config; not emitted into skeleton JSON. */
  mix?: MotionMix;
}

/**
 * The player-side mix table — a default crossfade and the pairs that override
 * it. Never emitted, which is why nothing had ever looked at it before issue
 * #307's parse.
 *
 * ⭐ Named rather than inline so that `MOTION_KEYS` can pair a key set with it:
 * `CUR17` resolves each set against an interface of the same name, and an
 * anonymous shape is one the pairing cannot reach.
 */
export interface MotionMix {
  default: number;
  pairs?: Array<[string, string, number]>;
}
