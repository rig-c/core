import { SLOT_TRACKS as EMITTED_SLOT_TRACKS } from '../compile.ts';
import { RIG_KEYS } from '../rig.ts';
import { CHANNELS_BY_KIND } from '../timelines.ts';
import { ANIMATION_GROUPS, BONE_TRACK_NAMES, PATH_TRACKS, PHYSICS_TRACKS, SLIDER_TRACKS } from './timeline-keys.ts';

// ---------------------------------------------------------------------------
// field tables — DERIVED from the rig spec's own key sets, never retyped
// ---------------------------------------------------------------------------
//
// ⭐ `RIG_KEYS` is already the statement of which fields a rig spec holds, and
// `checkRigSpecKeys` refuses everything outside it. Reading the carry list off
// that table rather than copying it means a field added to the spec becomes
// carryable here with no edit, and — the half that matters — a skeleton field
// that has no rig-spec home is refused BY NAME instead of being dropped in
// silence. A second list would be two lists that have to agree, which is the
// defect `RIG_KEYS`'s own comment is about.

/** Everything `RIG_KEYS` names for a shape, minus the keys this file handles itself. */
function carried(shape: keyof typeof RIG_KEYS, ...handled: string[]): string[] {
  return (RIG_KEYS[shape] as readonly string[]).filter((key) => !handled.includes(key));
}

/**
 * Bone fields carried verbatim. Inverts `buildBone` in `compile.ts`.
 *
 * `from` is excluded because it is rigc's own: a bone position taken from a
 * manifest anchor, resolved to `x`/`y` at compile time (`cropPointOf`). A
 * skeleton holds the resolved numbers and nothing else, so carrying them as
 * `x`/`y` is the inversion and a `from` here would be an invention.
 */
export const BONE_FIELDS = carried('RigBone', 'name', 'from');

/** Slot fields carried verbatim. Inverts the slot loop in `compile()` step 4. */
export const SLOT_FIELDS = carried('RigSlot', 'name');

/** Per constraint type, the fields carried verbatim. Inverts `buildRigConstraint`. */
export const CONSTRAINT_FIELDS: Record<string, string[]> = {
  ik: carried('RigIkConstraint', 'name', 'type'),
  transform: carried('RigTransformConstraint', 'name', 'type'),
  path: carried('RigPathConstraint', 'name', 'type'),
  physics: carried('RigPhysicsConstraint', 'name', 'type'),
  slider: carried('RigSliderConstraint', 'name', 'type'),
};

/**
 * The per-skin member lists (`SkeletonJson` reads them before `attachments`).
 *
 * `RIG_KEYS.RigSkinEntry` is `attachments` plus the five constraint lists plus
 * `bones`; the long form of a skin is exactly those, so the list is that set
 * minus the table itself.
 */
export const SKIN_LISTS = carried('RigSkinEntry', 'attachments');

/** The attachment types this module inverts. Everything else is refused by name. */
export const ATTACHMENT_TYPES = ['region', 'mesh', 'linkedmesh', 'boundingbox', 'clipping', 'path'];

/**
 * The slot timelines the motion spec carries — `compileTrack`'s own table,
 * rather than a second list of the same two names.
 *
 * ⚠️ It was that second list until issue #650, spelled `['rgba', 'attachment']`
 * with a comment saying where it had been copied from. The copy was true, which
 * is the point: the emitter had no list at all — one `if` and a fall-through —
 * so this module's blocker was the only place in `src/` that said what a slot
 * track may be, and it said it about a compiler that accepted anything. Now
 * there is one list and both sides read it.
 */
export const SLOT_TRACKS = Object.keys(EMITTED_SLOT_TRACKS);

/**
 * The slot timelines the FORMAT has and the motion spec has no track for —
 * **none** since issue #730 spelled `rgb`, `alpha` and `rgb2`, which were the
 * last three. It stays derived rather than deleted, because an empty
 * difference of two tables is a measurement and a deleted one is a claim: the
 * day the format grows a seventh slot timeline, this is where it appears, and
 * the blocker's sentence names it without an edit.
 *
 * ⭐ Both sides are derived, and that is the whole reason it exists rather than
 * being spelled into the blocker's sentence. `docs/INGEST.md`'s row for this
 * code named `rgba2` among the timelines nobody carries for as long as that was
 * true, and went on saying it after issue #690 made it false — a hand-kept list
 * beside a derived one, which is the shape this repository refuses everywhere
 * else. The format's own list is `CHANNELS_BY_KIND.slot`, the emitter's is
 * `SLOT_TRACKS`, and the difference is the answer.
 */
export const UNSPELT_SLOT_TRACKS = Object.keys(CHANNELS_BY_KIND.slot).filter((name) => !(name in EMITTED_SLOT_TRACKS));

/**
 * Everything this module has a branch for, as the branches themselves state it.
 *
 * ⭐ It exists so that a gate can ask the question a suite cannot answer from a
 * list somebody typed: **is every construct `ingest` claims to carry actually
 * exercised by a rig somebody builds?** A decompiler branch no rig reaches is a
 * branch nobody has seen work, which is this repository's own definition of not
 * a gate — and the vocabulary has to come from here, because a second copy in
 * `selftest.ts` would go stale in exactly the direction that hides the hole.
 */
export const INGEST_VOCABULARY = {
  attachments: ATTACHMENT_TYPES,
  constraints: Object.keys(CONSTRAINT_FIELDS),
  boneTracks: BONE_TRACK_NAMES,
  slotTracks: SLOT_TRACKS,
  path: Object.keys(PATH_TRACKS),
  physics: Object.keys(PHYSICS_TRACKS),
  slider: Object.keys(SLIDER_TRACKS),
  animationGroups: ANIMATION_GROUPS,
} as const satisfies Record<string, readonly string[]>;
