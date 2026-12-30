import type { PartState } from './parts.ts';

interface CaveatInputs {
  undrawn: string[];
  blockedSlots: { slot: string; why: string }[];
  states: PartState[];
  hasDrawOrder: boolean;
  constraints: { name: string; type: string }[];
  determined: string[];
}

export function reportCaveats({
  undrawn, blockedSlots, states, hasDrawOrder, constraints, determined,
}: CaveatInputs): string[] {
  const caveats = [
    'No number here is a score and none of them has a pass bar. This reads a given condition — the pose you ' +
      'were handed — into spec coordinates an agent then states by construction. The residual and ' +
      '`visibleShare` say how far to trust a placement and where two answers are equally good.',
    'Every residual is over the part\'s VISIBLE pixels: what nothing drawn after it in the candidate\'s own ' +
      'setup draw order covered. That is the whole difference from `rigc pose`, whose residuals are charged for ' +
      'the occluder — so the two are NOT the same number on an occluded part, and this one always has to be read ' +
      'next to `visibleShare`. A low residual on a 0.08 share is a confident statement about a sliver.',
    'The occlusion is the CANDIDATE\'s, not the picture\'s, and so is the geometry. A wrong draw order masks the ' +
      'wrong pixels, and a joint offset the rig gets wrong moves the pivot every hinge below it turns about — an ' +
      'answer here is only as good as the structure it was read through. `pivotDisagreementPx` on an anchored ' +
      'bone is the one direct measurement of that: how far the rig\'s own prediction of the joint sits from ' +
      'where the anchor found it.',
    'Setup draw order, on one frame. A `drawOrder` timeline reorders the slots at runtime and this cannot know ' +
      'the time, so a candidate that has one is masked in the order its setup pose declares.',
    'The hinge is searched; the pivot is NOT. A bone the candidate keys a `translate` timeline on carries ' +
      '`dof.pivotFree`, which means the arc this answer sits on has a centre the rig itself moves — the ' +
      'placement is still read off pixels, but `localRotationDeg` alone will not reproduce it.',
    'The walk goes OUTWARD from a trunk, so a limb with no trusted part on it or above it is refused rather ' +
      'than guessed at. An anchor fixes its own bone completely; it says nothing about what the link above it ' +
      'did, so nothing above a SINGLE anchor is recoverable from it — that is `no-anchor` and `no-bracket`.',
    'The INWARD step is the one exception and it is one shape: a bone with two or more ANCHORED descendants on ' +
      "different sub-chains. A descendant's pivot depends on this bone and on the rig's own offsets and NOT on " +
      'the descendant\'s own hinge, so each one supplies two of the four numbers a placement is. Which means it ' +
      'reaches exactly the bones that BRANCH: a bone with one child sub-chain is `no-bracket` however good the ' +
      'anchor below it is. `inward.determined` names what it reached.',
    'An `inward` placement is NOT a measurement of the bone it places. Its evidence is the anchors below it, so ' +
      'what prices it is `bone.inward.disagreementPx` read next to `bone.inward.redundancy` — and at redundancy ' +
      '0 the disagreement is `null`, because two determinants and four unknowns fit each other exactly whether ' +
      'or not the rig is right. The bone\'s own `residual` and `visibleShare` say how much of the answer the ' +
      'frame can independently confirm, which on a bone drawn behind its own limbs can be very little.',
    'An `ambiguous` part has two or more hinge answers this instrument cannot separate — a limb that explains ' +
      'the picture forwards and again backwards. All of them are reported and none was picked.',
    'A part refused `occluded` is refused because too little of it survives the parts in front of it, and the ' +
      'best placement found is still in `placement`: the chain put it there and the pixels did not confirm it. ' +
      'A refusal names why not to trust a number; it does not hide it.',
    'An ANCHOR can be refused too, and it is not a contradiction: the anchor pass judged the placement over ' +
      "the part's WHOLE footprint — all `pose` can see, and blind to what covers it — while this instrument has " +
      'measured how much of the part is visible at all. A refused anchor means the placement may well be right ' +
      'and the CONFIRMATION is missing, and every part whose `anchoredTo` names that bone rests on it. ' +
      '`anchorVerdict` carries the pass\'s own numbers so the two readings can be compared rather than merged.',
  ];

  if (undrawn.length > 0) {
    caveats.push(
      `${undrawn.length} slot(s) hold no region this run could resolve in the setup pose, so they were neither ` +
        `placed nor treated as occluders: ${undrawn.join(', ')}.`,
    );
  }
  for (const { slot, why } of blockedSlots) {
    caveats.push(`slot "${slot}" was neither placed nor treated as an occluder: ${why}.`);
  }
  const unplacedOccluders = states.filter((s) => s.plate === null || s.place === null).map((s) => s.drawn.slot);
  if (unplacedOccluders.length > 0) {
    caveats.push(
      `${unplacedOccluders.length} drawn slot(s) could not be placed, so they masked nothing and every part ` +
        `behind them is reported MORE visible than the picture shows: ${unplacedOccluders.join(', ')}.`,
    );
  }
  if (hasDrawOrder) {
    caveats.push(
      'the candidate carries a `drawOrder` timeline, so the order the masks were built in is its setup order and ' +
        'not necessarily the order this frame was drawn in.',
    );
  }
  if (constraints.length > 0) {
    caveats.push(
      `the candidate declares ${constraints.length} constraint(s) (${constraints
        .map((c) => `${c.name}:${c.type}`)
        .join(', ')}). A constraint moves bones after their local transforms are composed, so a fitted ` +
        '`localRotationDeg` here is a placement, not necessarily a value you can key and reproduce.',
    );
  }

  if (determined.length > 0) {
    caveats.push(
      `${determined.length} bone(s) were determined INWARD rather than read or fitted ` +
        `(${determined.join(', ')}), and every placement whose \`anchoredToRole\` is "inward" hangs ` +
        'off one of them. The determinants are anchor-pass-eligible bones, so the caveat about a refused anchor ' +
        'applies to them too — a determinant this instrument can barely see is still a determinant.',
    );
  }
  return caveats;
}
