import type { RigSkin } from './attachment-types.ts';
import type { RigConstraint } from './constraint-types.ts';
import type { RigInvariants } from './invariant-types.ts';
import type { RigBone, RigSkeletonHeader, RigSlot } from './setup-types.ts';

// ---------------------------------------------------------------------------
// events — `root.events` (SkeletonJson.ts:469-484), an OBJECT, not an array
// ---------------------------------------------------------------------------

/**
 * One event **definition**: a name the skeleton owns, plus the payload a firing
 * carries when the animation does not override it.
 *
 * ⭐ The declaration lives in the rig spec and the firings live in the motion
 * spec, for the same reason slots live here and their colour keys live there:
 * the name is structure — the runtime looks it up, the game listens for it —
 * and *when* it fires is time. `skeletonData.findEvent` resolves an animation's
 * key against this table and **throws** on a miss (`:1244`), so an animation
 * that names an event nobody declared does not load at all. rigc refuses it at
 * compile instead, where the message can name the file that has to change.
 *
 * ⚠️ `volume` and `balance` are read **only when `audio` is set** (`:478-481`).
 * Declared without one they are dropped in silence, so rigc refuses that pairing
 * rather than emitting two numbers the runtime will never look at.
 */
export interface RigEvent {
  /** Default 0. The `int` payload every firing inherits unless it overrides it. */
  int?: number;
  /** Default 0. */
  float?: number;
  /** Default `""`. */
  string?: string;
  /**
   * Audio path the editor recorded for this event. Nonessential to playback —
   * no runtime here loads it — but it is what makes `volume`/`balance` legible.
   */
  audio?: string;
  /** Only read when `audio` is set. */
  volume?: number;
  balance?: number;
}

// ---------------------------------------------------------------------------
// stops — a swinging chain held off a leg (issue #1413)
// ---------------------------------------------------------------------------

/**
 * One chain held off a leg: the network [`src/stop.ts`](../stop.ts) expands it to,
 * written once instead of by hand. Spine has no collider and no angle limit, so
 * a physics-driven skirt chain swings its hem through the thigh it hangs in
 * front of; this holds the chain's DRAWN links — the bones its mesh is
 * weighted to — so they may swing away from the leg and not toward it past
 * their rest angle.
 *
 * It expands, before anything else reads the rig, to exactly:
 *
 *   - `<chain>_touch` — a point bone, child of `against`, at `at`;
 *   - `<chain>_stop` — a frame hung where the first link hangs (its parent,
 *     `x`, `y` and `length`), aimed at the point by the ik constraint
 *     `<chain>_stop_aim`;
 *   - `<link>_rel` — a child of the frame that the transform constraint
 *     `<link>_rel_copy` gives the first link's world rotation;
 *   - `<link>_d` — the first link's drawn link, a child of the frame, which the
 *     transform constraint `<link>_clamp` gives `_rel`'s turn in the frame,
 *     clamped to the range;
 *   - for each link below the first, `<link>_d` — its drawn link, a sibling
 *     with its stated transform — and `<link>_clamp`, which gives it the link's
 *     own turn, clamped to `lower`.
 *
 * So a chain's next link hangs from the drawn link above it: author the chain
 * with each link's parent below `<previous link>_d`, and weight the mesh to the
 * `_d` bones. What the expansion derives, it derives from the setup pose this
 * file states (`src/stop.ts` lists it); nothing is measured off the art.
 */
export interface RigStop {
  /** The name the point, the frame and the aim are called after. */
  chain: string;
  /**
   * The chain's swinging links, root first: each one written by a constraint
   * in `constraints` (its swing), each below the first hanging from the drawn
   * link of the one above. Resolved by name.
   */
  links: string[];
  /** The bone the point rides on — the leg. Resolved by name. */
  against: string;
  /** The point, `[x, y]` in `against`'s local space. Required: the compiler places no point. */
  at: [number, number];
  /**
   * The first drawn link's range, as its two ends: degrees from its rest angle
   * to the aim line, counted positive AWAY from the point. `inward: 0,
   * outward: 60` — never past rest toward the leg, up to 60° away from it.
   * Both required, `inward` not above `outward`.
   */
  inward: number;
  outward: number;
  /** Each lower drawn link's range off its own rest bend, the same way round. Required when `links` has more than one. */
  lower?: RigStopLower;
}

/** A lower link's range — `RigStop.lower`. */
export interface RigStopLower {
  inward: number;
  outward: number;
}

// ---------------------------------------------------------------------------
// the file
// ---------------------------------------------------------------------------

export interface RigSpec {
  spec: 'rigc-rig/1';
  /**
   * The rig's own name. A motion spec's `archetype` field must equal it: the
   * spec was authored against one formation, and pairing it with a different rig
   * silently produces keys aimed at bones that mean something else.
   */
  name: string;
  note?: string;
  skeleton?: RigSkeletonHeader;
  /**
   * Base directory for every `image` in this file, relative to the rig file
   * itself. The CLI's `--images <dir>` overrides it (and is then relative to the
   * working directory), which is how a foreign corpus is compiled without
   * editing its rig spec.
   */
  images?: string;
  bones: RigBone[];
  slots: RigSlot[];
  /**
   * `default`, if the rig has one, becomes `skeletonData.defaultSkin` (`:441`).
   * It is emitted exactly when this map carries the key — an empty `{}` included
   * — or a manifest part files its states under it; a rig whose art is all in
   * named skins states no `default` and gets none, which is what the editor's
   * export of such a rig declares (issue #801).
   *
   * Each entry is either the short form — `slotName -> placeholderName ->
   * attachment` — or the long one, `{ "attachments": {…}, "bones": [...],
   * "ik": [...] }`, which also says which bones and constraints the skin
   * activates. `splitRigSkin` normalises the two.
   */
  skins?: Record<string, RigSkin>;
  constraints?: RigConstraint[];
  /**
   * `eventName -> payload defaults`. Emitted as `root.events`, which is an
   * OBJECT keyed by name and not an array. The motion spec's per-animation
   * `events` timeline fires them; a firing whose name is not a key here is a
   * compile error, because the parser throws on it at load.
   */
  events?: Record<string, RigEvent>;
  invariants?: RigInvariants;
  /**
   * Chains held off a leg — see `RigStop`. Expanded by `parseRigSpec` into
   * bones and constraints before anything else reads them; kept as written,
   * and emitted nowhere.
   */
  stops?: RigStop[];
}
