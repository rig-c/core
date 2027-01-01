import { subsetOver, type SubsetRoster } from '../render_core.ts';
import { walkTimelines } from '../timelines.ts';
import { atlasScales } from './atlas-pages.ts';
import type { Poser } from './poser.ts';
import type { PoseOptions, SlotSubset } from './pose.ts';

// ---------------------------------------------------------------------------
// what a render and a check read off a candidate besides its pose (issue #1014)
// ---------------------------------------------------------------------------
//
// ⭐ `render` and `check` read a handful of facts off the candidate before and
// beside the pose: the animation and skin names their flags are checked
// against, the slot subset's roster, whether a stage is declared, the bone
// tree `check` draws its chains from, the skin roster the framing reads, and
// the atlas pages the rasteriser samples. Until issue #1014 every one of them
// came off the skeleton spine-core had parsed, so a rigc build the core poses
// still loaded and ran the runtime before its poser was chosen. Now the choice
// comes first (`loadCandidate`), and a build the core poses reads each fact
// where it is written: the names, the tree, the subset's roster and the stage
// off the skeleton's own JSON (`skeletonFacts`), the pages off rigc's atlas
// reader, and the skin roster off the model document (`coreSkinRoster` in
// `./render_core.ts`). Every one of those readings was measured equal to the
// spine-core reading it replaces on every input the tree carries — the
// nineteen built corpus rows and the twelve editor exports (the PR of #1014
// carries the counts). A Spine export, `--poser spine` and a fallback the
// poser line names load spine-core as before and read every fact off it.
//
// Since issue #1020 a build the core poses reads what its model document
// states off the document (`coreFacts`): the bone tree, the slot list and the
// subset's roster, and the page images by the names its `pages` section gives
// — so with a `rigc-compiled/2` document the atlas file is not needed at all.
// Since issue #1026 a `rigc-compiled/3` document also states what only the
// Spine files held — the order the animations and skins are listed in (the
// emitter's, not the model's), the stage, and each page's `scale:` line — so
// a build the core poses reads every fact off its document. A `/2` or `/1`
// document's reader still takes those off `skeleton.json` and the atlas, and
// the poser line says so (`unstatedClause`).

/** What `render` and `check` read off a candidate's skeleton besides its pose. */
export interface SkeletonFacts {
  /** Every animation name, in the skeleton's own order. */
  readonly animations: readonly string[];
  /** Every skin name, in the skeleton's own order. */
  readonly skins: readonly string[];
  /** Whether the header states a numeric `width` and `height` — a setup stage (issue #714). */
  readonly declaresStage: boolean;
  /** Every bone in declaration order, and its parent's name. */
  readonly bones: ReadonlyArray<{ name: string; parent: string | null }>;
  /** Every slot in declaration order, and the bone it hangs from. */
  readonly slots: ReadonlyArray<{ name: string; bone: string }>;
  /** `slotSubsetOf` over this skeleton — refused by `SlotSubsetError`. */
  subset(opts: Pick<PoseOptions, 'slots' | 'hidden'> | undefined, skin: string | undefined): SlotSubset | undefined;
  /**
   * The `scale:` lines the candidate's atlas declares (`atlasScales`), or, for
   * a build posed from a `rigc-compiled/3` document, the ones its pages state
   * (issue #1026); `null` where neither was read — a `/2` or `/1` build drawn
   * with its atlas gone (issue #1020). `check`'s texture note reads it.
   */
  readonly atlasScales: readonly number[] | null;
}

type JsonObject = Record<string, unknown>;

/** A JSON value as an object, or an empty one where it is not one. */
function objectOf(value: unknown): JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonObject) : {};
}

/** A JSON value as a list of objects, or an empty list where it is not one. */
function objectsOf(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.map(objectOf) : [];
}

/**
 * The same facts off the skeleton's own JSON — a candidate the core poses
 * (issue #1014), whose skeleton spine-core never loads.
 *
 * Each is the file's own statement, read in the file's order: the animation
 * names are the keys of `animations` (the order the parser iterates them), the
 * skins `skins[].name` (the default skin the one named `default`), a slot's
 * carriers the skins whose `attachments` give it at least one entry, the tree
 * `bones[]` and `slots[]`, and the stage `skeleton.width`/`height`. The core
 * poses only a rigc build whose `skeleton.json` hashes to the digest its model
 * document records, so the file read here is the one `build` wrote and the
 * gate round-tripped.
 */
export function skeletonFacts(skeletonText: string, atlasText: string | null): SkeletonFacts {
  const root = objectOf(JSON.parse(skeletonText));
  const skins = objectsOf(root.skins);
  const slots = objectsOf(root.slots).map((slot) => ({ name: String(slot.name), bone: String(slot.bone) }));
  const header = objectOf(root.skeleton);
  const roster: SubsetRoster = {
    declared: slots.map((slot) => slot.name),
    carriers: (slot) => skins.filter((skin) => Object.keys(objectOf(objectOf(skin.attachments)[slot])).length > 0).map((skin) => String(skin.name)),
    defaultSkin: skins.some((skin) => skin.name === 'default') ? 'default' : null,
  };
  return {
    atlasScales: atlasText === null ? null : atlasScales(atlasText),
    animations: Object.keys(objectOf(root.animations)),
    skins: skins.map((skin) => String(skin.name)),
    declaresStage: typeof header.width === 'number' && typeof header.height === 'number',
    bones: objectsOf(root.bones).map((bone) => ({ name: String(bone.name), parent: typeof bone.parent === 'string' ? bone.parent : null })),
    slots,
    subset: (opts, skin) => subsetOver(roster, opts, skin),
  };
}

/**
 * Each animation's duration off the skeleton's own JSON, in the file's order —
 * what `rosterDifference` holds a model document's durations to without
 * loading the skeleton through spine-core (issue #1014).
 *
 * ⚠️ Skeleton JSON carries no duration, so this is the parser's derivation of
 * one, and it is stated as measured rather than as read: the LAST key time of
 * each timeline, the largest of them, held as a float32 — equal to
 * spine-core's `Animation.duration` on every animation of every input the tree
 * carries (the PR of #1014). The timelines are the ones `walkTimelines` walks,
 * the walk `A05` and `A12` stand on, so a group it did not descend would be
 * missing from both.
 */
function skeletonDurations(root: JsonObject): Array<{ name: string; duration: number }> {
  return Object.entries(objectOf(root.animations)).map(([name, animation]) => {
    let duration = 0;
    walkTimelines({ animations: { [name]: animation } }, (_path, _kind, _timeline, keys) => {
      if (keys.length === 0) return;
      const last = objectOf(keys[keys.length - 1]);
      duration = Math.max(duration, Math.fround(typeof last.time === 'number' ? last.time : 0));
    });
    return { name, duration };
  });
}

/** A skeleton's three rosters, as `rosterDifference` compares them. */
interface SkeletonRosters {
  bones: ReadonlyArray<{ name: string; parent: string | null }>;
  slots: ReadonlyArray<{ name: string; bone: string }>;
  animations: ReadonlyArray<{ name: string; duration: number }>;
  /** Every skin name, in the skeleton's order — the roster `coreSkinRoster` names skins in. */
  skins: readonly string[];
}

/**
 * The rosters off the skeleton's own JSON (issue #1014): its bones, slots and
 * skins as `skeletonFacts` reads them, and its animations' durations as
 * `skeletonDurations` derives them. Before #1014 these were spine-core's parse
 * of the same file; the two were measured equal on every input the tree
 * carries.
 */
export function skeletonRosters(skeletonText: string): SkeletonRosters {
  const facts = skeletonFacts(skeletonText, null);
  return { bones: facts.bones, slots: facts.slots, animations: skeletonDurations(objectOf(JSON.parse(skeletonText))), skins: facts.skins };
}

/**
 * The first way a model document's rosters differ from the Spine skeleton they
 * sit beside, or `null` — a document from another build would pose another
 * rig in the same files' name, so it is refused rather than drawn.
 */
export function rosterDifference(core: Poser, skeleton: SkeletonRosters): string | null {
  const bones = (list: ReadonlyArray<{ name: string; parent: string | null }>): string => list.map((b) => `${b.name}<${b.parent ?? ''}`).join('|');
  const slots = (list: ReadonlyArray<{ name: string; bone: string }>): string => list.map((x) => `${x.name}@${x.bone}`).join('|');
  if (bones(core.bones) !== bones(skeleton.bones)) return 'the bones (names, parents or order) differ';
  if (slots(core.slots) !== slots(skeleton.slots)) return 'the slots (names, bones or draw order) differ';
  const animations = (list: ReadonlyArray<{ name: string; duration: number }>): string =>
    list.map((a) => `${a.name}=${a.duration}`).sort().join('|');
  if (animations(core.animations) !== animations(skeleton.animations)) return 'the animations (names or durations) differ';
  return null;
}
