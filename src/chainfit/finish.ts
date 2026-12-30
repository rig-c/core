import { basename } from 'node:path';
import type { Plate } from '../../tools/plate.ts';
import { AMBIGUITY_ABSOLUTE, AMBIGUITY_RELATIVE, type Level, roundTo } from '../pose.ts';
import type { Anchors } from './anchors.ts';
import type { ChainFitBoneView, ChainFitPart } from './contract.ts';
import type { Rig } from './geometry.ts';
import type { Walk } from './inward.ts';
import { measure, toPlacement } from './measure.ts';
import { MAX_ALTERNATES } from './outward.ts';
import type { PartState } from './parts.ts';

/**
 * How far the visible share may move between the seed and the fit before the
 * report says the measurement and the answer are not in the same place.
 */
const VISIBILITY_DRIFT_TOLERANCE = 0.15;

interface FinishContext extends Rig, Walk, Anchors {
  walkPhrase: string;
  shareAtFit: Map<string, number>;
  level: Level;
  material: Plate;
  hinge: { minDeg: number; maxDeg: number; stepDeg: number };
  stretchRatio: number;
  minVisible: number;
  maxResidual: number;
}

export function finishPart(state: PartState, ctx: FinishContext): ChainFitPart {
  const name = basename(state.path);
  const bone = ctx.bones.get(state.drawn.bone);
  const anchored = ctx.anchorForBone.has(state.drawn.bone);
  const determined = ctx.inwardBones.get(state.drawn.bone) ?? null;
  const stretchFree = ctx.boneStretchFree(state.drawn.bone);
  const trunk = ctx.anchoredTo.get(state.drawn.bone) ?? null;
  const view: ChainFitBoneView = {
    name: state.drawn.bone,
    parent: bone?.parent ?? null,
    setupRotationDeg: bone?.rotation ?? 0,
    depth: ctx.depthOf.get(state.drawn.bone) ?? -1,
    anchoredTo: trunk,
    anchoredToRole: trunk === null ? null : ctx.inwardBones.has(trunk) ? 'inward' : 'anchor',
    inward: determined,
    dof: {
      // Neither an anchor nor a determination searched anything, so neither
      // reports a searched degree of freedom. `dof` is what was SEARCHED, not
      // what the rig leaves free.
      rotation: !anchored && determined === null,
      stretch: stretchFree && !anchored && determined === null,
      pivotFree: ctx.keyed.get(state.drawn.bone)?.has('translate') ?? false,
    },
    window: {
      hingeMinDeg: ctx.hinge.minDeg,
      hingeMaxDeg: ctx.hinge.maxDeg,
      hingeStepDeg: ctx.hinge.stepDeg,
      stretchMin: stretchFree ? roundTo(1 / ctx.stretchRatio, 5) : 1,
      stretchMax: stretchFree ? ctx.stretchRatio : 1,
    },
    sharedWith: (ctx.targetsOfBone.get(state.drawn.bone) ?? [])
      .filter((s) => s !== state)
      .map((s) => basename(s.path))
      .sort(),
    carriedBones: ctx.carried.get(state.drawn.bone) ?? [],
    pivotDisagreementPx: ctx.pivotDisagreement.has(state.drawn.bone)
      ? roundTo(ctx.pivotDisagreement.get(state.drawn.bone) as number, 3)
      : null,
  };
  const out: ChainFitPart = {
    part: name,
    path: state.path,
    slot: state.drawn.slot,
    attachment: state.drawn.attachment,
    width: state.plate?.width ?? 0,
    height: state.plate?.height ?? 0,
    role: state.role,
    bone: view,
    refusal: state.blocked,
    placement: null,
    alternates: [],
    ambiguous: false,
    anchorVerdict: ctx.anchors.get(name)?.verdict ?? null,
    notes: [],
  };
  if (state.blocked !== null) {
    out.notes.push(`${name} was not searched: ${state.blocked.detail}.`);
    return out;
  }
  const plate = state.plate as Plate;
  const frozen = state.frozen;
  if (state.place === null || frozen === null || !ctx.placedBones.has(state.drawn.bone)) {
    out.role = 'unplaced';
    // ⭐ Two refusals, and which one it is says where the repair lives. The inward
    // step recorded an attempt exactly when it found something anchored below this
    // bone and could not use it — so an attempt present means "there WAS evidence
    // down there", and a caller reads a different sentence and takes a different
    // action than the one who has nothing anywhere on the limb.
    const attempt = ctx.inwardAttempt.get(state.drawn.bone);
    if (attempt !== undefined) {
      out.refusal = { reason: 'no-bracket', detail: `${name}: ${attempt}` };
      out.notes.push(
        `${name} was not placed, and not for want of an anchor: something below it WAS trusted. Two anchored ` +
          'descendants on different sub-chains would determine this bone outright — so the repair is either one ' +
          'more anchor on a sub-chain that has none, or a rig whose topology branches here at all. A single ' +
          'anchored descendant, however good, carries nothing about the link above it.',
      );
      return out;
    }
    out.refusal = {
      reason: 'no-anchor',
      detail:
        `${name} hangs off bone "${state.drawn.bone}", which has no placed ancestor and no anchored descendant: ` +
        'no part on it, above it or below it came back from the anchor pass inside the anchor criterion, so there ' +
        'was nothing to walk a chain from and nothing to determine it inward from either',
    };
    out.notes.push(
      `${name} was not placed. A chain needs a trunk — supply --anchor with a report that reads at least one part ` +
        'of this limb or above it, or loosen --anchor-residual. Nothing above a single anchor is recoverable from ' +
        'it, so one trusted part further out does not help this one; TWO of them on different sub-chains below ' +
        'this bone would, and that is the inward step.',
    );
    return out;
  }

  const stats = measure(plate, state.place, frozen, ctx.level, ctx.material);
  const atFit = ctx.shareAtFit.get(state.drawn.slot) ?? stats.visibleShare;
  const placement = toPlacement(state.place, state.link, view.setupRotationDeg, stats, atFit);
  out.placement = placement;

  const margin = Math.max(AMBIGUITY_ABSOLUTE, placement.residual * AMBIGUITY_RELATIVE);
  out.alternates = state.alternates
    .map((alt) =>
      toPlacement(alt.place, alt.link, view.setupRotationDeg, measure(plate, alt.place, frozen, ctx.level, ctx.material), atFit),
    )
    .filter((alt) => alt.residual - placement.residual <= margin)
    .slice(0, MAX_ALTERNATES);
  out.ambiguous = out.alternates.length > 0;
  if (out.ambiguous) {
    out.notes.push(
      `${name} has ${out.alternates.length + 1} hinge answers within ${roundTo(margin, 4)} residual of each other ` +
        '— all of them are reported and none was picked. A limb that explains the picture forwards and again ' +
        'backwards looks exactly like this.',
    );
  }

  if (out.role === 'anchor') {
    out.notes.push(
      `${name} is an ANCHOR: this placement is the anchor pass's own answer, taken because it cleared the anchor ` +
        'criterion, and nothing here re-fitted it. Its residual and visible share are this instrument\'s, measured ' +
        'over the masked pixels.',
    );
    if (view.pivotDisagreementPx !== null && view.pivotDisagreementPx > 2) {
      out.notes.push(
        `the chain above it predicts this bone's pivot ${view.pivotDisagreementPx} px from where the anchor put ` +
          "it — the candidate's own joint offset and the picture disagree by that much.",
      );
    }
  } else if (out.role === 'inward' && view.inward !== null) {
    const inward = view.inward;
    out.notes.push(
      `${name} is on a bone this run determined INWARD: nothing searched it and the anchor pass never saw it. ` +
        `Its four numbers come from ${inward.determinants.length} anchored descendant(s) — ` +
        `${inward.determinants.map((d) => `${d.bone} (${d.part})`).join(', ')} — read across a ` +
        `${inward.leverPx} px lever, with ${inward.redundancy} surplus equation(s).`,
    );
    out.notes.push(
      inward.disagreementPx === null
        ? `redundancy 0, so \`disagreementPx\` is null rather than zero: ${inward.determinants.length} determinants ` +
          'supply exactly the four numbers a placement is, and a solve with nothing left over fits its own points ' +
          'exactly whether or not the rig is right. One more anchored descendant on a third sub-chain is what ' +
          'would make this checkable.'
        : `the determination disagrees with itself by ${inward.disagreementPx} px at worst ` +
          `(${inward.determinants.map((d) => `${d.bone} ${d.offsetPx}`).join(', ')} px): over ` +
          `${inward.redundancy} surplus equation(s), that is the rig's own joint offsets and the anchors below ` +
          'this bone disagreeing by that much. It is a rig diagnostic in the same sense as ' +
          '`pivotDisagreementPx`, not an error bar on the placement.',
    );
    for (const d of inward.determinants) {
      if (d.carried.length === 0) continue;
      out.notes.push(
        `the path to determinant "${d.bone}" runs through ${d.carried.join(', ')}, which carry nothing scoreable — ` +
          'their setup rotation was composed through, and this determination inherits that assumption.',
      );
    }
    for (const r of inward.rejected) {
      out.notes.push(`anchored descendant "${r.bone}" was not usable as a determinant: ${r.why}.`);
    }
    if (placement.hingeDeg === null) {
      out.notes.push(
        `"${view.name}" has no placed parent — that is why the inward step had to determine it — so \`hingeDeg\` ` +
          'and `localRotationDeg` are null: there is no link above it to measure a local rotation against. The ' +
          'placement is a world one, and `src/transform.ts` converts it.',
      );
    }
  } else {
    const dof = view.dof.stretch ? 'a hinge and a stretch' : 'one hinge';
    out.notes.push(
      `${name} was read by walking ${view.depth} link(s) out from ${view.anchoredTo ?? 'an anchor'} and searching ` +
        `${dof} over ${ctx.hinge.minDeg}°…${ctx.hinge.maxDeg}° ${ctx.walkPhrase} — not the four degrees of ` +
        'freedom `pose` has to search.',
    );
  }
  if (view.anchoredToRole === 'inward' && out.role !== 'inward') {
    const trunk = view.anchoredTo === null ? null : ctx.inwardBones.get(view.anchoredTo);
    out.notes.push(
      `⚠️ the trunk this hangs off — "${view.anchoredTo}" — was DETERMINED inward from ` +
        `${trunk?.determinants.length ?? 0} anchored descendant(s), not read off the picture` +
        (trunk?.disagreementPx === null
          ? ' with no surplus equation to check it against'
          : ` (worst self-disagreement ${trunk?.disagreementPx} px)`) +
        '. Every number here rests on that determination.',
    );
  }
  if (state.relocated) {
    out.notes.push(
      `the rig predicted ${name} almost entirely covered, so its visible set was frozen at an UNMASKED look ` +
        "instead — `pose`'s own question restricted to this arc — and the masked search ran from there. The share " +
        'below is what that relocation left scoreable.',
    );
  }
  if (view.carriedBones.length > 0) {
    out.notes.push(
      `${view.carriedBones.join(', ')} carry nothing scoreable, so their hinge could not be fitted and their setup ` +
        'rotation was carried through. Every number here inherits that assumption.',
    );
  }
  if (view.dof.pivotFree) {
    out.notes.push(
      `the candidate keys a \`translate\` timeline on "${view.name}", so the pivot this hinge turned about is ` +
        'itself something the rig moves; `localRotationDeg` alone will not reproduce this placement.',
    );
  }

  if (placement.visibleShare < ctx.minVisible) {
    // ⚠️ An ANCHOR gets this refusal too, and the wording carries why rather than
    // leaving a reader to reconcile two rows. The two criteria disagree on
    // purpose: the anchor pass judged this placement over the part's WHOLE
    // footprint, which is all `pose` can see and which does not know what covers
    // it, and this instrument has just measured that almost nothing of the part is
    // visible. Both are true. Suppressing the refusal because "no search happened
    // here" was tried and is worse — measured on the 2026-09-03 corpus it printed
    // `rear-bracer` as READ on 82 of 147 frames at a median visible share of 0.1%,
    // which is the number this floor exists to stop anybody quoting.
    out.refusal = {
      reason: 'occluded',
      detail:
        `${name}: only ${(placement.visibleShare * 100).toFixed(1)}% of it survives the parts drawn over it, ` +
        `below the visibility floor ${ctx.minVisible}; the residual ${placement.residual.toFixed(4)} is a ` +
        `statement about ${placement.scoredPixels} part pixel(s)` +
        (state.isAnchorSource
          ? ` — and it is an ANCHOR, accepted by the anchor pass on its own criterion (residual ` +
            `${(out.anchorVerdict?.residual ?? 0).toFixed(4)}, unexplained ` +
            `${((out.anchorVerdict?.unexplained ?? 0) * 100).toFixed(0)}% over the part's WHOLE footprint, which ` +
            'cannot know what covers it), so every placement hung off it inherits this doubt'
          : out.role === 'inward'
            ? ` — and it is an INWARD determination, so the residual is not what the placement rests on ` +
              `(that is ${view.inward?.determinants.length ?? 0} anchored descendant(s) across a ` +
              `${view.inward?.leverPx ?? 0} px lever). What this floor refuses is the CONFIRMATION: the frame ` +
              'cannot check the answer either way'
            : ''),
    };
    out.notes.push(
      state.isAnchorSource
        ? `${name} anchors this chain and this instrument can barely see it. The placement is the anchor pass's ` +
          'and may well be right; what is refused is the confirmation, and everything with ' +
          `\`anchoredTo\` = "${view.name}" rests on it.`
        : out.role === 'inward'
          ? // ⚠️ The floor is kept here deliberately, and this is the second time
            // that call has been made in this file: exempting a placement nothing
            // searched was tried for anchors in `2ff80af` and reverted in
            // `0ff25ea` because it prints a part nobody can see as READ. An inward
            // determination has a better provenance than an anchor's sliver and
            // the floor still applies, because the floor is about what the PICTURE
            // can confirm, not about how the number was obtained — and a count of
            // "readable" that includes bones the frame cannot check is exactly the
            // figure this floor exists to keep out of a table.
            `${name} sits on a bone that was determined inward, and this frame cannot confirm it: the geometry ` +
            'says where it goes and the pixels are not there to agree or disagree. The determination is in ' +
            '`bone.inward` and the placement is still in `placement`; what is refused is the confirmation.'
          : `${name} is too far behind other parts to measure on this frame. The best placement found is still in ` +
            '`placement`.',
    );
  } else if (placement.residual > ctx.maxResidual) {
    out.refusal = {
      reason: 'no-match',
      detail:
        `${name}: the best placement found has residual ${placement.residual.toFixed(4)} over its visible pixels, ` +
        `above --max-residual ${ctx.maxResidual}`,
    };
    out.notes.push(
      out.role === 'inward'
        ? // No window was searched here, so the usual advice about it would be
          // wrong: this is the determination and the picture disagreeing, and the
          // determination is the thing to look at.
          `${name} was DETERMINED inward and its visible pixels do not agree with the frame where the ` +
          'determination put it. That is a real disagreement between the anchors below this bone and the ' +
          "candidate's own joint offsets — read `bone.inward.disagreementPx` and the determinants' own " +
          '`anchorVerdict`s before believing either side.'
        : `${name}'s visible pixels do not agree with the frame at any hinge in the window. Check the window, the ` +
          "candidate's joint offset for this limb, and its draw order.",
    );
  }
  if (Math.abs(placement.visibleShareAtFit - placement.visibleShare) > VISIBILITY_DRIFT_TOLERANCE) {
    out.notes.push(
      `the visible set was frozen where ${(placement.visibleShare * 100).toFixed(1)}% of ${name} showed and the ` +
        `answer landed where ${(placement.visibleShareAtFit * 100).toFixed(1)}% does — the measurement and the ` +
        'answer are not quite in the same place. Another --passes is the repair.',
    );
  }
  if (placement.offCanvas > 0.01) {
    out.notes.push(
      `${roundTo(placement.offCanvas * 100, 1)}% of ${name}'s material falls outside the frame canvas at this placement.`,
    );
  }
  return out;
}
