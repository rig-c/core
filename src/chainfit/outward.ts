import type { Plate } from '../../tools/plate.ts';
import { type Level, normaliseDegrees } from '../pose.ts';
import type { Anchors } from './anchors.ts';
import { AMBIGUITY_HINGE_DEG } from './contract.ts';
import { childPlace, linkOf, partPlaceOf, type Rig } from './geometry.ts';
import type { Walk } from './inward.ts';
import { type ScoredLink, searchOver, type Sweep, type Target } from './objective.ts';
import type { PartState } from './parts.ts';
import { targetSampler } from './targets.ts';
import { stampCover, visibleMask } from './visibility.ts';

/** Alternates beyond this many are not printed; the count is still stated. */
export const MAX_ALTERNATES = 3;

export function fitChains(
  { bones, boneOrder, unsupported }: Rig, states: PartState[], { anchorForBone }: Anchors,
  { placedBones, targetsOfBone, inwardBones, placeOf, boneStretchFree }: Walk,
  frame: Plate, level: Level, material: Plate, sweep: Sweep,
  { stretchRatio, minVisible, passes }: { stretchRatio: number; minVisible: number; passes: number },
): Map<string, number> {
  const sample = targetSampler(states, frame);
  for (let pass = 0; pass < passes; pass++) {
    // Pass 0 seeds every chain bone on the rig's own prediction from the anchors;
    // every later pass seeds on the previous pass's answers, which is what makes
    // the frozen visible set and the answer converge on the same place.
    //
    // The inward step is NOT repeated: its determinants are the anchored bones,
    // which no pass moves, so the second pass would compute the same four numbers.

    for (const name of boneOrder) {
      const bone = bones.get(name);
      if (bone === undefined || unsupported.has(name) || anchorForBone.has(name) || inwardBones.has(name)) continue;
      const parentPlace = bone.parent === undefined ? undefined : placedBones.get(bone.parent);
      if (parentPlace === undefined) continue;
      const boneTargets = targetsOfBone.get(name) ?? [];
      const stretchFree = boneStretchFree(name);
      const stretchBounds = stretchFree ? { min: 1 / stretchRatio, max: stretchRatio } : { min: 1, max: 1 };

      const { freezeHere, bareTargets } = sample(boneTargets);
      const search = (targets: Target[]): ScoredLink[] =>
        searchOver(targets, level, material, parentPlace, bone, stretchBounds, sweep);

      /** Move the bone, and its parts with it. */
      const put = (cand: ScoredLink): void => {
        placedBones.set(name, childPlace(parentPlace, bone, cand.hingeDeg, cand.stretch));
        for (const state of boneTargets) state.place = placeOf(state);
      };

      // What to fall back to, saved before anything moves. On pass 0 this is the
      // rig's own prediction from the anchor; on every later pass it is the
      // previous pass's answer, and either is a better fallback than resetting the
      // hinge to zero — which would throw away a relocation the first pass found.
      const seedBone = placedBones.get(name);
      const seedPlaces = boneTargets.map((st) => st.place);
      const restoreSeed = (): void => {
        if (seedBone !== undefined) placedBones.set(name, seedBone);
        boneTargets.forEach((st, i) => {
          st.place = seedPlaces[i];
        });
      };

      let frozenHere = freezeHere();
      let relocated = false;
      // 🚨 A part the RIG predicts is invisible would otherwise never be looked
      // for. The seed of the first pass is the candidate's own setup, and a setup
      // pose routinely hides a limb the frame shows — a spineboy setup has both
      // arms hanging down the body, so the thigh's visible set freezes at 4% and a
      // search over 202 pixels lands 78° out. So a bone whose frozen share is
      // under the floor gets ONE unmasked look first — `pose`'s own question,
      // restricted to this arc — purely to decide WHERE to freeze. The answer is
      // then re-searched with the mask in place, so nothing is ever ranked on a
      // denominator the search could shrink.
      if (frozenHere.visible < minVisible * frozenHere.whole) {
        const bare = bareTargets();
        if (bare.some((t) => t.weight > 0)) {
          const wasVisible = frozenHere.visible;
          const prevFrozenHere = frozenHere;
          const seedFrozen = boneTargets.map((st) => st.frozen);
          const relocation = search(bare);
          if (relocation.length > 0) {
            put(relocation[0]);
            const after = freezeHere();
            // ⚠️ Kept only if it actually helped. An unmasked look at a part that
            // is genuinely behind something reads the occluder and can land
            // somewhere even more covered than the rig's guess; taking that would
            // trade a useful fallback — "the chain put it here" — for a wandered
            // number, and the refusal below would then name a placement nobody
            // has a reason to believe.
            if (after.visible > wasVisible) {
              frozenHere = after;
              relocated = true;
              for (const state of boneTargets) {
                state.link = { hingeDeg: relocation[0].hingeDeg, stretch: relocation[0].stretch };
              }
            } else {
              restoreSeed();
              boneTargets.forEach((st, i) => {
                st.frozen = seedFrozen[i];
              });
              frozenHere = prevFrozenHere;
            }
          }
        }
      }

      // ⚠️ Still under the floor after that look: nothing more is searched, and
      // what gets reported is where the chain put it. The honest answer there is
      // "the chain put it here and the pixels could not confirm it", which is what
      // the `occluded` refusal says — and the placement is printed anyway.
      if (frozenHere.targets.every((t) => t.weight <= 0) || frozenHere.visible < minVisible * frozenHere.whole) {
        for (const state of boneTargets) {
          state.role = 'chain';
          state.alternates = [];
          state.relocated = relocated;
          // The seed is already what is placed — the relocation either stuck or
          // was undone — so all this settles is how it gets described.
          state.link = state.link ?? { hingeDeg: 0, stretch: 1 };
        }
        continue;
      }

      const polished = search(frozenHere.targets);
      const distinct: ScoredLink[] = [];
      for (const cand of polished) {
        const same = distinct.some(
          (d) =>
            Math.abs(normaliseDegrees(d.hingeDeg - cand.hingeDeg)) <= AMBIGUITY_HINGE_DEG &&
            Math.abs(Math.log(d.stretch / cand.stretch)) <= Math.log(1.03),
        );
        if (!same) distinct.push(cand);
      }

      put(distinct[0]);
      for (const state of boneTargets) {
        state.role = 'chain';
        state.link = { hingeDeg: distinct[0].hingeDeg, stretch: distinct[0].stretch };
        state.relocated = relocated;
        state.alternates =
          state.plate === null
            ? []
            : distinct.slice(1, 1 + MAX_ALTERNATES).map((cand) => ({
                place: partPlaceOf(
                  childPlace(parentPlace, bone, cand.hingeDeg, cand.stretch),
                  state.drawn.geometry,
                  (state.plate as Plate).width,
                ),
                link: { hingeDeg: cand.hingeDeg, stretch: cand.stretch },
              }));
      }
    }

    // Anchored parts keep the anchor's own placement — nothing here re-fits it.
    // The LINK is still derived where the parent is placed, because "what local
    // rotation does this anchor imply" is a number the caller wants and the chain
    // above it can answer.
    //
    // ⬆️ An INWARD part goes through the same block for the same reason: nothing
    // fitted it either, its placement is wherever the determination put its bone,
    // and its `hingeDeg` exists only if the bone above it happens to be placed —
    // which, for a bone the inward step reached, it is not. So the link comes back
    // `null` and the report says the quantity does not exist rather than printing
    // a zero.
    for (const state of states) {
      if (state.plate === null) continue;
      const anchor = anchorForBone.get(state.drawn.bone);
      const determined = inwardBones.has(state.drawn.bone);
      if (anchor === undefined && !determined) continue;
      const bonePlace = placedBones.get(state.drawn.bone);
      const bone = bones.get(state.drawn.bone);
      state.role = anchor === undefined ? 'inward' : 'anchor';
      state.isAnchorSource = anchor !== undefined && anchor.state === state;
      state.place = state.isAnchorSource && anchor !== undefined ? anchor.entry.place : placeOf(state);
      const parentPlace =
        bone === undefined || bone.parent === undefined ? undefined : placedBones.get(bone.parent);
      state.link =
        bone !== undefined && bonePlace !== undefined && parentPlace !== undefined
          ? linkOf(parentPlace, bonePlace, bone)
          : null;
    }
  }

  // What each part shows WHERE IT LANDED, as opposed to where its visible set was
  // frozen. One reverse-draw-order sweep over the fitted placements, and it does
  // double duty: it is `visibleShareAtFit` for a fitted part, and it IS the frozen
  // set for a part nothing searched — an anchor's placement is its own seed, so
  // "frozen at the seed" and "measured where it landed" are the same set there.
  const shareAtFit = new Map<string, number>();
  {
    const cover = new Uint8Array(frame.width * frame.height);
    for (let i = states.length - 1; i >= 0; i--) {
      const state = states[i];
      if (state.plate === null || state.place === null) continue;
      const set = visibleMask(state.plate, state.place, cover, frame.width, frame.height);
      shareAtFit.set(state.drawn.slot, set.total > 0 ? set.weight / set.total : 0);
      if (state.frozen === null) state.frozen = set;
      stampCover(cover, frame.width, frame.height, state.plate, state.place);
    }
  }
  return shareAtFit;
}
