import { basename } from 'node:path';
import { hypot2 } from '../numeric.ts';
import { roundTo } from '../pose.ts';
import type { Anchors } from './anchors.ts';
import type { ChainFitInwardDeterminant, ChainFitInwardView } from './contract.ts';
import { applyBoneLocal, bonePlaceFromPart, childPlace, partPlaceOf, type Rig } from './geometry.ts';
import type { PartState } from './parts.ts';
import { type BoneLocal, type BonePlace, INWARD_MIN_DETERMINANTS, solveFromDescendants } from './similarity.ts';
import type { PartPlace } from './visibility.ts';

/**
 * A descendant's pivot expressed in an ancestor's own local space, or the reason
 * that cannot be done.
 *
 * 🚨 The refusal is the load-bearing half. A descendant's pivot is a function of
 * the ancestor's placement and of the SETUP offsets in between — and of the
 * in-between bones' own hinges and scales, which is where it can stop being
 * known. So a path is walked and every bone strictly between the two is
 * interrogated: art on it means its hinge is a searched unknown, a free scale
 * means the DISTANCE across it is unknown, and unsupported geometry means the
 * composition is not a similarity at all. Any of the three and the descendant is
 * not usable — named, not silently dropped, because "I had an anchor down there
 * and could not use it" is the sentence a caller needs.
 */
type RigidPath = { local: BoneLocal; carried: string[] } | { blocked: string };

/**
 * Compose from `from`'s local space down to `to`'s pivot, refusing by name.
 *
 * `hasArt` and `stretchFree` are passed in rather than recomputed so this stays a
 * pure function of the rig plus two predicates the caller already owns.
 */
function rigidPathTo(
  bones: Rig['bones'],
  unsupported: Map<string, string>,
  hasArt: (bone: string) => boolean,
  stretchFree: (bone: string) => boolean,
  from: string,
  to: string,
): RigidPath {
  // Up from `to` to `from`, so the path comes out parent-first when reversed. A
  // guard on the walk length rather than a visited set: a cycle in a skeleton's
  // parent links would otherwise spin here, and Spine data can be forged.
  const up: string[] = [];
  let cursor: string | undefined = to;
  for (let guard = 0; guard <= bones.size; guard++) {
    if (cursor === undefined) return { blocked: `"${to}" is not a descendant of "${from}"` };
    if (cursor === from) break;
    up.push(cursor);
    cursor = bones.get(cursor)?.parent;
  }
  if (cursor !== from) return { blocked: `"${to}" is not a descendant of "${from}"` };
  const path = up.reverse();
  if (path.length === 0) return { blocked: `"${to}" is "${from}" itself` };

  const carried: string[] = [];
  // Everything strictly between the two — `path` without its last entry, which is
  // `to` and whose OWN hinge and scale are irrelevant: a bone's pivot sits above
  // its own local transform.
  for (const mid of path.slice(0, -1)) {
    const bad = unsupported.get(mid);
    if (bad !== undefined) return { blocked: `bone "${mid}" lies between them and ${bad}` };
    if (hasArt(mid)) {
      return {
        blocked:
          `bone "${mid}" lies between them and carries art, so its hinge is one of the quantities this ` +
          'instrument searches rather than one it knows — the distance and direction across it are not fixed',
      };
    }
    if (stretchFree(mid)) {
      return {
        blocked:
          `bone "${mid}" lies between them and the candidate leaves its scale free, so the DISTANCE across it ` +
          'is unknown and the bone above it stays underdetermined',
      };
    }
    carried.push(mid);
  }

  // Identity in `from`'s local space, then one `childPlace` per link with the
  // hinge and the stretch at their setup values — which is exactly what `carried`
  // above has just certified is the only thing they can be.
  let acc: BonePlace = { x: 0, y: 0, rotDeg: 0, unit: 1 };
  for (const name of path) {
    const bone = bones.get(name);
    if (bone === undefined) return { blocked: `the skeleton does not declare "${name}"` };
    acc = childPlace(acc, bone, 0, 1);
  }
  // `applyBoneLocal` negated each local y on the way through, so `acc` is already
  // in (a, b) and no second negation belongs here.
  return { local: { a: acc.x, b: acc.y }, carried };
}

export function seedWalk(
  { bones, boneOrder, unsupported, keyed }: Rig, states: PartState[], { anchorForBone }: Anchors,
  stretchEverywhere: boolean, minLeverPx: number,
) {
  const placedBones = new Map<string, BonePlace>();
  const depthOf = new Map<string, number>();
  const anchoredTo = new Map<string, string>();
  const carried = new Map<string, string[]>();
  const pivotDisagreement = new Map<string, number>();
  const targetsOfBone = new Map<string, PartState[]>();
  for (const state of states) {
    if (state.plate === null) continue;
    const list = targetsOfBone.get(state.drawn.bone) ?? [];
    list.push(state);
    targetsOfBone.set(state.drawn.bone, list);
  }
  /** Bones the inward step determined, and the account of each determination. */
  const inwardBones = new Map<string, ChainFitInwardView>();
  /** Why a bone the inward step LOOKED at could not be determined, for its refusal. */
  const inwardAttempt = new Map<string, string>();
  const hasArt = (bone: string): boolean => (targetsOfBone.get(bone) ?? []).length > 0;
  const boneStretchFree = (bone: string): boolean => stretchEverywhere || (keyed.get(bone)?.has('scale') ?? false);

  /** Where the rig currently puts a part, given the placed bones. */
  const placeOf = (state: PartState): PartPlace | null => {
    const bp = placedBones.get(state.drawn.bone);
    if (bp === undefined || state.plate === null) return null;
    return partPlaceOf(bp, state.drawn.geometry, state.plate.width);
  };

  /**
   * Seed every bone: trunk bones from their own answer, the rest from the rig.
   *
   * ⭐ Two kinds of trunk now, and they are seeded identically on purpose. An
   * ANCHORED bone's four numbers were read off the picture; an INWARD bone's were
   * determined from two anchored descendants. Either way the bone is fixed, its
   * `depth` is 0 and everything under it follows from the rig — so the only thing
   * that distinguishes them downstream is `anchoredToRole`, which is exactly the
   * field a caller reads to decide how much to trust a subtree.
   *
   * Idempotent, and run more than once: the inward step needs the anchored bones
   * placed before it can determine anything, and its determinations then need
   * propagating to everything below them.
   */
  const seedBones = (): void => {
    for (const name of boneOrder) {
      const bone = bones.get(name);
      if (bone === undefined || unsupported.has(name)) continue;
      const anchor = anchorForBone.get(name);
      const parentPlace = bone.parent === undefined ? undefined : placedBones.get(bone.parent);
      const chainPlace = parentPlace === undefined ? null : childPlace(parentPlace, bone, 0, 1);
      if (anchor !== undefined && anchor.state.plate !== null) {
        const place = bonePlaceFromPart(anchor.entry.place, anchor.state.drawn.geometry, anchor.state.plate.width);
        placedBones.set(name, place);
        depthOf.set(name, 0);
        anchoredTo.set(name, name);
        carried.set(name, []);
        if (chainPlace !== null) {
          pivotDisagreement.set(name, hypot2(chainPlace.x - place.x, chainPlace.y - place.y));
        }
        continue;
      }
      if (inwardBones.has(name)) {
        // Already in `placedBones` — put there by `inwardStep`, which is the only
        // writer of it. Its own bookkeeping is set here so the two trunk kinds go
        // through one code path.
        depthOf.set(name, 0);
        anchoredTo.set(name, name);
        carried.set(name, []);
        continue;
      }
      if (chainPlace === null || bone.parent === undefined) continue;
      placedBones.set(name, chainPlace);
      depthOf.set(name, (depthOf.get(bone.parent) ?? 0) + 1);
      const root = anchoredTo.get(bone.parent);
      if (root !== undefined) anchoredTo.set(name, root);
      const inherited = carried.get(bone.parent) ?? [];
      const fittable = (targetsOfBone.get(name) ?? []).length > 0;
      carried.set(name, fittable ? inherited : [...inherited, name]);
    }
  };

  /**
   * The inward step: bones with two or more ANCHORED descendants, determined.
   *
   * ⬆️ Run after `seedBones` and before anything is fitted, so what it sees is
   * exactly the anchored bones and the rig's own prediction below them. A bone it
   * reaches is a bone the outward walk left unplaced, which — because seeding
   * propagates through every placed parent — means a bone with **no placed
   * ancestor at all**. So there is no parent side to bracket against, and the
   * whole determination comes from below.
   *
   * 🚨 The determinants are ANCHORED bones and nothing else. A bone the outward
   * walk placed is sitting at whatever hinge the rig's setup happens to declare
   * until it is fitted, and a bone this step determined is itself derived —
   * reading either as evidence would compound a guess into a placement and there
   * would be no field that said so. `criterion.determinantsMustBeAnchored` states
   * it in the report.
   */
  const inwardStep = (): void => {
    for (const name of boneOrder) {
      if (placedBones.has(name) || unsupported.has(name)) continue;
      const bone = bones.get(name);
      if (bone === undefined) continue;

      const usable: { bone: string; part: string; local: BoneLocal; carried: string[]; place: BonePlace }[] = [];
      const rejected: { bone: string; why: string }[] = [];
      for (const [anchoredBone, held] of anchorForBone) {
        const place = placedBones.get(anchoredBone);
        if (place === undefined) continue;
        const path = rigidPathTo(bones, unsupported, hasArt, boneStretchFree, name, anchoredBone);
        if ('blocked' in path) {
          // Only worth reporting for an anchor that IS below this bone: "not a
          // descendant" is true of most of the skeleton and says nothing.
          if (!path.blocked.includes('is not a descendant of')) rejected.push({ bone: anchoredBone, why: path.blocked });
          continue;
        }
        usable.push({
          bone: anchoredBone,
          part: basename(held.state.path),
          local: path.local,
          carried: path.carried,
          place,
        });
      }

      const listed = (): string =>
        rejected.length === 0
          ? ''
          : `; ${rejected.length} anchored descendant(s) could not be used — ${rejected
              .map((r) => `"${r.bone}" (${r.why})`)
              .join('; ')}`;

      if (usable.length + rejected.length === 0) continue; // nothing below it: `no-anchor`, unchanged
      if (usable.length < INWARD_MIN_DETERMINANTS) {
        inwardAttempt.set(
          name,
          `bone "${name}" has ${usable.length} usable anchored descendant(s) ` +
            `(${usable.length === 0 ? 'none' : usable.map((u) => `"${u.bone}"`).join(', ')}) and an inward ` +
            `determination needs ${INWARD_MIN_DETERMINANTS}: four numbers fix a placement and each anchored ` +
            'descendant supplies two. One anchor below a bone says nothing about the link above it' +
            listed(),
        );
        continue;
      }

      const solved = solveFromDescendants(usable.map((u) => ({ local: u.local, X: u.place.x, Y: u.place.y })));
      let lever = 0;
      for (let i = 0; i < usable.length; i++) {
        for (let j = i + 1; j < usable.length; j++) {
          lever = Math.max(lever, hypot2(usable[i].place.x - usable[j].place.x, usable[i].place.y - usable[j].place.y));
        }
      }
      if (solved === null) {
        inwardAttempt.set(
          name,
          `bone "${name}" has ${usable.length} usable anchored descendant(s) (${usable
            .map((u) => `"${u.bone}"`)
            .join(', ')}) and they do not fix a rotation: the rig places their pivots at the same point in ` +
            `"${name}"'s own local space, so there is no direction to read one from` + listed(),
        );
        continue;
      }
      if (lever < minLeverPx) {
        inwardAttempt.set(
          name,
          `bone "${name}"'s anchored descendants (${usable.map((u) => `"${u.bone}"`).join(', ')}) sit ` +
            `${roundTo(lever, 3)} px apart in the frame, below the lever floor ${minLeverPx}: a rotation read ` +
            'across that span turns a half-pixel anchor error into several degrees, so nothing is printed rather ' +
            'than printed and disowned' +
            listed(),
        );
        continue;
      }

      // What the adopted answer PREDICTS for each determinant's own pivot, against
      // where that anchor actually put it. At two determinants this is zero by
      // construction; above two it is the diagnostic.
      const determinants: ChainFitInwardDeterminant[] = usable.map((u) => {
        const [px, py] = applyBoneLocal(solved, u.local.a, -u.local.b);
        return {
          bone: u.bone,
          part: u.part,
          leverPx: roundTo(hypot2(u.place.x - solved.x, u.place.y - solved.y), 3),
          offsetPx: roundTo(hypot2(px - u.place.x, py - u.place.y), 4),
          carried: u.carried,
        };
      });
      const redundancy = 2 * usable.length - 4;
      placedBones.set(name, solved);
      inwardBones.set(name, {
        form: 'descendants',
        determinants,
        rejected,
        redundancy,
        leverPx: roundTo(lever, 3),
        minLeverPx,
        disagreementPx: redundancy > 0 ? roundTo(Math.max(...determinants.map((d) => d.offsetPx)), 4) : null,
      });
      inwardAttempt.delete(name);
    }
  };

  seedBones();
  // ⬆️ Then inward, then seed again to carry each determination down its own
  // subtree — and around, because determining one bone can put a NEW anchored
  // descendant within a rigid path of the next one up. The loop settles in one
  // extra round on every rig measured so far; the guard is there because a
  // forged skeleton is allowed to be strange, not because this is expected to
  // iterate.
  for (let round = 0; round < 4; round++) {
    const before = inwardBones.size;
    inwardStep();
    if (inwardBones.size === before) break;
    seedBones();
  }
  // An attempt recorded for a bone that a LATER round then placed — through a
  // determination above it — would refuse a part that is in the report with a
  // placement. The refusal is only for what is still unplaced.
  for (const name of [...inwardAttempt.keys()]) if (placedBones.has(name)) inwardAttempt.delete(name);
  for (const state of states) state.place = placeOf(state);

  return {
    placedBones, depthOf, anchoredTo, carried, pivotDisagreement, targetsOfBone,
    inwardBones, inwardAttempt, placeOf, boneStretchFree,
  };
}

export type Walk = ReturnType<typeof seedWalk>;
