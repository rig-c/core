import { type ProbeDirs, refusal } from '../../support/probe-refusal.ts';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { probeDetail } from '../../support/report.ts';
import { sliderPairDirs, pairSlider, sliderPairMotion } from './slider-pair.ts';
import type { createContext } from './context.ts';

export function runAnimationOrder({ say }: ReturnType<typeof createContext>) {
  // --- the order `animations` is emitted in, and what a re-sort of it does to
  //     a slider (issue #535) ------------------------------------------------
  //
  // 🔑 A slider names its animation and the emitted JSON carries that name on
  // both sides — but the same reference is an ORDINAL in the format's binary
  // half (`SkeletonBinary.js`: `constraint.animation = animations[readInt()]`),
  // so an editor holding the ordinal writes back whatever stands at that
  // position when it exports. Measured: `gallery/look` went into a licensed
  // editor as `turn, tilt, sweep` with `yaw -> "turn"` and came back
  // `sweep, tilt, turn` with `yaw -> "sweep"`. The compiler now emits in the
  // editor's own order, so its re-sort moves no index and repoints nothing.
  //
  // ⚠️ **This is here and not in `bench`, `check` or `diff` because all three
  // were measured blind to it**, which is the whole reason the defect could
  // land: re-ordering every gallery example left `bench 4 --frames` identical
  // to the byte, `check` reported MAE 0.00 against the frames of the build it
  // replaced, and all 52 `diff` measures read 1.000 on all seven examples. A
  // green gate and an unmoved `diff` over a silently repointed reference is
  // issue #45 again, one collection over.
  const sortedByCodepoint = (names: string[]): string[] => [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  /**
   * What the editor's re-sort would do to every slider in an emitted skeleton:
   * hold each slider's INDEX into the animation list and read the name back at
   * that index once the list is sorted. A row means the slider comes back
   * applying a different animation; no rows means the sort is a no-op.
   */
  const repointedByASort = (skeleton: Record<string, unknown>): string[] => {
    const names = Object.keys(skeleton.animations as Record<string, unknown>);
    const sorted = sortedByCodepoint(names);
    const constraints = (skeleton.constraints ?? []) as Array<Record<string, unknown>>;
    return constraints
      .filter((c) => c.type === 'slider')
      .map((c) => {
        const was = String(c.animation);
        return { slider: String(c.name), was, becomes: sorted[names.indexOf(was)] };
      })
      .filter((r) => r.becomes !== r.was)
      .map((r) => `${r.slider}: "${r.was}" -> "${r.becomes}"`);
  };
  const orderDirs = sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial')]);
  const orderMotion = sliderPairMotion();
  const orderMotionPath = join(orderDirs.dir, 'probe.motion.json');
  writeFileSync(orderMotionPath, `${JSON.stringify(orderMotion, null, 2)}\n`);
  const orderEmitted = JSON.parse(
    compile({
      rigPath: orderDirs.rigPath,
      motionPath: orderMotionPath,
      outDir: orderDirs.outDir,
      imagesDir: orderDirs.dir,
    }).skeletonText,
  ) as Record<string, unknown>;
  const declaredOrder = Object.keys(orderMotion.animations as Record<string, unknown>);
  const emittedOrder = Object.keys(orderEmitted.animations as Record<string, unknown>);
  const emittedRepointed = repointedByASort(orderEmitted);
  say(
    'PS47_THE_EMITTED_ANIMATION_ORDER_IS_A_FIXED_POINT_OF_THE_EDITORS_SORT',
    emittedRepointed.length === 0 &&
      JSON.stringify(emittedOrder) === JSON.stringify(sortedByCodepoint(emittedOrder)) &&
      JSON.stringify(declaredOrder) !== JSON.stringify(emittedOrder),
    `the motion spec declares [${declaredOrder.join(', ')}] and the emit is keyed [${emittedOrder.join(', ')}], ` +
      `which a codepoint sort leaves at [${sortedByCodepoint(emittedOrder).join(', ')}]; ` +
      `${emittedRepointed.length} slider(s) would be repointed by that sort` +
      (emittedRepointed.length ? ` — ${emittedRepointed.join('; ')}` : ''),
    'the claim is not that the keys are sorted but that sorting them moves nothing, which is the property the ' +
      'editor exercises. The third clause is what stops the case being vacuous: a fixture whose declaration order ' +
      'already matched would pass without the emitter doing anything at all',
  );

  // The plant is the emit this repair replaced: the same skeleton re-keyed into
  // the motion spec's own declaration order, which is what rigc wrote until
  // #535. It is tested by the fault it raises, and the fault is the measured
  // one — the slider naming the animation at index 0 comes back naming
  // whichever animation sorts first.
  const declaredKeyed: Record<string, unknown> = { ...orderEmitted };
  const byDeclaration: Record<string, unknown> = {};
  const emittedAnimations = orderEmitted.animations as Record<string, unknown>;
  for (const name of declaredOrder) byDeclaration[name] = emittedAnimations[name];
  declaredKeyed.animations = byDeclaration;
  const declaredRepointed = repointedByASort(declaredKeyed);
  const wouldMove = declaredOrder.filter(
    (name, i) => sortedByCodepoint(declaredOrder)[i] !== name,
  );
  say(
    'PS48_THE_SORT_REPOINTS_A_SLIDER_WHEN_THE_EMIT_IS_IN_DECLARATION_ORDER',
    declaredRepointed.length > 0 && wouldMove.length > 0 && declaredOrder.length === emittedOrder.length,
    `keyed [${Object.keys(byDeclaration).join(', ')}] the sort moves ${wouldMove.length} of ` +
      `${declaredOrder.length} name(s) off their index and reports ${declaredRepointed.length} repointed slider(s)` +
      (declaredRepointed.length ? `: ${declaredRepointed.join('; ')}` : ''),
    'a detector that never fires is not a detector, and one that fires on everything is not either — the case above ' +
      'is the silent half over the same rig and the same reader, so the two together say the reader can tell them apart',
  );

  // --- the names that order IS unambiguous for (issue #539) -----------------
  //
  // #537 sorted by codepoint on the stated assumption that codepoint was the
  // editor's rule, and #539 measured the assumption false. Two rigs, each
  // varying one axis: `Turn, sweep, wave` came back **`sweep, Turn, wave`**,
  // and `turn10, turn2, zoom` came back **`turn2, turn10, zoom`**. Natural
  // order, case-insensitive, is the only hypothesis both leave standing.
  //
  // ⇒ rigc emitted a member of that family and refused every name set on which
  // the family's four UNMEASURED choices — leading zeros, a pure case tie,
  // digits against words, what a separator is worth — could decide a pair.
  //
  // ⚠️ It emitted **codepoint** until issue #543, with the refusal widened to
  // cover every pair codepoint and the family could order differently. That is
  // sound and it over-refuses by construction, because codepoint is not in the
  // family — so the two rigs above, the only ones the editor was ever measured
  // on, were refused rather than emitted in the order it returned. `PS52` is
  // that correction.
  //
  // ⭐ All four of those choices are MEASURED since issue #728 — five stored
  // round trips, `PS165`-`PS172` — so none of them is a row below any more. The
  // rows that are left are what the round trips still leave open, and each of
  // them is a pair two readings of the SAME measurement order differently.
  const named = (names: string[]): { dirs: ProbeDirs; motion: Record<string, unknown> } => {
    const base = sliderPairMotion();
    const body = (base.animations as Record<string, unknown>)['yaw-pose'];
    const animations: Record<string, unknown> = {};
    for (const name of names) animations[name] = body;
    return { dirs: sliderPairDirs([pairSlider('yaw', names[0], 'yaw-dial')]), motion: { ...base, animations } };
  };

  // Every branch of the predicate, one rig each, and the two names each rig's
  // message has to carry. One row per choice the round trips leave open, which
  // is what the refusal is now stated on.
  const ambiguous: Array<[string, string[], [string, string], string]> = [
    ['two digit runs deferred in opposite directions', ['x01y1', 'x1y01'], ['x01y1', 'x1y01'], 'number'],
    ['whitespace that is not a space', ['gust\tx', 'gustx'], ['gust\tx', 'gustx'], 'separator'],
    ['two sibling folders one fold apart', ['Fx/a', 'fx/b'], ['Fx/a', 'fx/b'], 'folder'],
  ];
  const refused = ambiguous.map(([label, names, [x, y], kind]) => {
    const rig = named(names);
    const message = refusal(rig.dirs, rig.motion);
    const missing = [
      message === null ? 'compiled instead of being refused' : null,
      message?.includes(`"${x}"`) ? null : `does not name "${x}"`,
      message?.includes(`"${y}"`) ? null : `does not name "${y}"`,
      message?.includes(kind) ? null : `does not say which kind (${kind})`,
      message && /\b(rename|pad)\b/.test(message) ? null : 'says nothing to do about it',
    ].filter((m): m is string => m !== null);
    return { label, names, kind, message, missing };
  });
  const kindsRaised = [...new Set(refused.filter((r) => !r.missing.length).map((r) => r.kind))].sort();
  // The kinds are not a list kept here: they are read off the union the compiler
  // declares, so a fourth one added there with no rig above it is a fault.
  const kindsDeclared = (
    readFileSync('src/compile/editor-name-order.ts', 'utf8').match(/kind:\s*((?:'[a-z]+'\s*\|\s*)*'[a-z]+')/) ?? ['', '']
  )[1]
    .split('|')
    .map((k) => k.trim().replace(/'/g, ''))
    .filter(Boolean)
    .sort();
  const unraised = kindsDeclared.filter((k) => !kindsRaised.includes(k));
  const shortfall = refused.filter((r) => r.missing.length);
  say(
    'PS49_A_NAME_SET_THE_EDITOR_COULD_KEY_TWO_WAYS_IS_REFUSED_BY_BOTH_NAMES',
    shortfall.length === 0 && kindsDeclared.length > 0 && unraised.length === 0,
    shortfall.length === 0
      ? `${refused.length} rigs refused, each naming both names, its kind and a repair — ` +
        `${refused.map((r) => `[${r.names.join(', ')}] ${r.kind}`).join('; ')}; the compiler declares ` +
        `${kindsDeclared.length} kind(s) (${kindsDeclared.join(', ')}) and every one has a rig above that raises it`
      : shortfall.map((r) => `[${r.names.join(', ')}] ${r.missing.join(', ')}`).join(' | ') +
        (unraised.length ? ` | kind(s) the compiler declares and no rig raises: ${unraised.join(', ')}` : ''),
    'the message is the whole interface here: an author who cannot see the rig cannot act on "ambiguous animation ' +
      'names". Both names, which of the three things decides them, and what to do are each asserted, and the kind ' +
      'list is read off the compiler rather than kept here, so a fourth kind with no rig is a fault',
  );

  /** The order a name set is actually keyed in once emitted, or `null` if refused. */
  const emittedOrderOf = (names: string[]): string[] | null => {
    const rig = named(names);
    if (refusal(rig.dirs, rig.motion) !== null) return null;
    const skeleton = JSON.parse(
      compile({
        rigPath: rig.dirs.rigPath,
        motionPath: join(rig.dirs.dir, 'probe.motion.json'),
        outDir: rig.dirs.outDir,
        imagesDir: rig.dirs.dir,
      }).skeletonText,
    ) as Record<string, unknown>;
    return Object.keys(skeleton.animations as Record<string, unknown>);
  };

  // ⭐ The two rigs the editor was ACTUALLY measured on, and the case that says
  // rigc now reproduces what it returned rather than refusing to guess. Until
  // issue #543 both of these were a `CompileError` whose only repair was a
  // rename — which is the one repair a transcription cannot take, and the whole
  // of that card.
  //
  // 🔒 The second clause is what stops it being vacuous, and it is the reason
  // the pair is worth a case at all: on both rigs a CODEPOINT sort produces a
  // different order, so a case that only asserted "it compiled" would pass on
  // the emit this replaced, and one that only asserted the emitted order would
  // pass on any rig whose two orders happen to agree.
  const measuredRigs: Array<[string[], string[]]> = [
    [['Turn', 'sweep', 'wave'], ['sweep', 'Turn', 'wave']],
    [['turn10', 'turn2', 'zoom'], ['turn2', 'turn10', 'zoom']],
  ];
  const reproduced = measuredRigs.map(([names, editorReturned]) => {
    const order = emittedOrderOf(names);
    const codepointOrder = sortedByCodepoint(names);
    return {
      names,
      editorReturned,
      order,
      codepointOrder,
      faults: [
        order === null ? 'was refused instead of being emitted' : null,
        order !== null && JSON.stringify(order) !== JSON.stringify(editorReturned)
          ? `is keyed [${order.join(', ')}] and the editor returned [${editorReturned.join(', ')}]`
          : null,
        JSON.stringify(codepointOrder) === JSON.stringify(editorReturned)
          ? 'a codepoint sort produces the same order, so this rig discriminates nothing'
          : null,
      ].filter((f): f is string => f !== null),
    };
  });
  const notReproduced = reproduced.filter((r) => r.faults.length);
  say(
    'PS52_THE_TWO_RIGS_THE_EDITOR_WAS_MEASURED_ON_ARE_EMITTED_IN_THE_ORDER_IT_RETURNED',
    notReproduced.length === 0 && reproduced.length > 0,
    probeDetail(
      notReproduced.length === 0,
      notReproduced.map((r) => `[${r.names.join(', ')}] ${r.faults.join('; ')}`),
      reproduced
        .map(
          (r) =>
            `[${r.names.join(', ')}] declared, [${(r.order ?? []).join(', ')}] emitted, which is what the editor ` +
            `returned and is not [${r.codepointOrder.join(', ')}], the codepoint order`,
        )
        .join('; '),
    ),
    'these are the only two name sets anyone has put through a licensed editor and read the answer back, so they ' +
      'are the only two where "the emitted order is the editor\'s order" is a measured claim rather than a ' +
      'quantifier over comparators. A tool that refuses the pairs it knows most about is refusing its own evidence',
  );

  // 🎯 The shape issue #543 was filed about, and the reason it was a 1.0 blocker
  // rather than a curiosity: a numbered series that crosses 9 → 10. It is the
  // commonest naming scheme there is, the editor writes it itself — `spineboy-pro`
  // keys `portal-flare9` **before** `portal-flare10`, in its default skin's
  // attachment map and in two of `portal`'s timeline maps — and under the
  // codepoint rule every such series was a refusal whose only repair was to
  // rename every member of it. A transcription cannot take that repair without
  // ceasing to be one, and neither can a name a consumer already calls by string.
  const series = Array.from({ length: 12 }, (_, i) => `shot${i + 1}`);
  const seriesOrder = emittedOrderOf(series);
  const seriesCodepoint = sortedByCodepoint(series);
  // The rule this replaced, stated here rather than imported, so the case says
  // what changed rather than asserting the compiler agrees with itself: two digit
  // runs of unequal width were refused however they compared.
  const widthsRefused = series.filter((name, i) =>
    series.some((other, j) => i !== j && name.replace(/\d+$/, '') === other.replace(/\d+$/, '') &&
      (name.match(/\d+$/) ?? [''])[0].length !== (other.match(/\d+$/) ?? [''])[0].length),
  );
  const seriesFaults = [
    seriesOrder === null ? 'the series was refused' : null,
    seriesOrder !== null && JSON.stringify(seriesOrder) !== JSON.stringify(series)
      ? `is keyed [${seriesOrder.join(', ')}] rather than in its own numeric order`
      : null,
    JSON.stringify(seriesCodepoint) === JSON.stringify(series)
      ? 'a codepoint sort produces the same order, so this series discriminates nothing'
      : null,
    widthsRefused.length === 0 ? 'no member of this series is one the digit-run-width rule would have refused' : null,
  ].filter((f): f is string => f !== null);
  say(
    'PS53_A_NUMBERED_SERIES_CROSSING_NINE_TO_TEN_BUILDS_IN_ITS_OWN_NUMERIC_ORDER',
    seriesFaults.length === 0,
    probeDetail(
      seriesFaults.length === 0,
      seriesFaults,
      `[${series.join(', ')}] is keyed exactly as declared, where a codepoint sort gives ` +
        `[${seriesCodepoint.join(', ')}]; ${widthsRefused.length} of the ${series.length} name(s) are ones the ` +
        'digit-run-width rule refused, and the repair it offered was to rename all of them',
    ),
    'the last two clauses are the two ways this could be vacuous — a series codepoint already orders correctly ' +
      'would pass without the emitter doing anything, and a series the old rule never refused would not be ' +
      'evidence that anything was unblocked',
  );

  // The other side, and the one that says the rule refuses AMBIGUITY rather than
  // refusing capitals and digits: a set carrying both, unambiguous, still builds.
  const fine = named(['Sweep', 'Turn', 'Wave', 'Zoom02', 'Zoom10']);
  const fineNames = Object.keys(fine.motion.animations as Record<string, unknown>);
  const fineRefusal = refusal(fine.dirs, fine.motion);
  const fineMotionPath = join(fine.dirs.dir, 'probe.motion.json');
  const fineOrder =
    fineRefusal === null
      ? Object.keys(
          (
            JSON.parse(
              compile({
                rigPath: fine.dirs.rigPath,
                motionPath: fineMotionPath,
                outDir: fine.dirs.outDir,
                imagesDir: fine.dirs.dir,
              }).skeletonText,
            ) as Record<string, unknown>
          ).animations as Record<string, unknown>,
        )
      : [];
  say(
    'PS50_CAPITALS_AND_DIGITS_ARE_NOT_WHAT_IS_REFUSED',
    fineRefusal === null &&
      fineNames.some((n) => /[A-Z]/.test(n)) &&
      fineNames.some((n) => /\d/.test(n)) &&
      JSON.stringify(fineOrder) === JSON.stringify(sortedByCodepoint(fineNames)),
    fineRefusal === null
      ? `[${fineNames.join(', ')}] compiled and is keyed [${fineOrder.join(', ')}] — a set the stored round ` +
        'trips settle, so the editor\'s comparator and a codepoint sort agree on it; ' +
        `${fineNames.filter((n) => /[A-Z]/.test(n)).length} of them carry a capital and ` +
        `${fineNames.filter((n) => /\d/.test(n)).length} carry digits`
      : `a set with no ambiguous pair was refused: ${fineRefusal}`,
    'a rule that refused every capital and every digit would pass the case above and be a far worse tool. The two ' +
      'properties are tested for rather than read off the spelling, so the case cannot quietly lose them',
  );

  // 🌱 The plant, and it is the predicate #539 PROPOSED. That card named two
  // shapes to look for — names differing only in case, and a shared prefix
  // followed by digit runs of unequal length — and the first rig the editor was
  // measured on is neither: `Turn` and `sweep` differ in far more than case and
  // carry no digits. A hazard list is open-ended, which is why the compiler
  // certifies the deciding position instead.
  const asProposed = (names: string[]): string[] => {
    const hits: string[] = [];
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [names[i], names[j]];
        const onlyCase = a !== b && a.toLowerCase() === b.toLowerCase();
        const prefix = a.match(/^(\D*)(\d+)$/);
        const other = b.match(/^(\D*)(\d+)$/);
        const digitRuns = prefix !== null && other !== null && prefix[1] === other[1] && prefix[2].length !== other[2].length;
        if (onlyCase || digitRuns) hits.push(`${a}/${b}`);
      }
    }
    return hits;
  };
  const [measuredCase, caseReturned] = measuredRigs[0];
  const [measuredDigits] = measuredRigs[1];
  const proposedOnCase = asProposed(measuredCase);
  const proposedOnDigits = asProposed(measuredDigits);
  const shippedOnCase = emittedOrderOf(measuredCase);
  say(
    'PS51_THE_SHAPES_539_PROPOSED_MISS_THE_RIG_539_WAS_MEASURED_ON',
    proposedOnCase.length === 0 &&
      proposedOnDigits.length > 0 &&
      shippedOnCase !== null &&
      JSON.stringify(shippedOnCase) === JSON.stringify(caseReturned),
    `over [${measuredCase.join(', ')}] — the rig the editor returned as [${caseReturned.join(', ')}] — the ` +
      `proposed shapes find ${proposedOnCase.length} pair(s), so under them the rig would have been keyed ` +
      `[${sortedByCodepoint(measuredCase).join(', ')}] and its slider repointed; the compiler keys it ` +
      `[${(shippedOnCase ?? []).join(', ')}]. Over [${measuredDigits.join(', ')}] the proposed shapes do find ` +
      `${proposedOnDigits.join(', ')}`,
    'the second clause is what stops this being vacuous: a predicate that never fires would satisfy the first on ' +
      'its own. Together they say the proposed rule is blind to the one rig anybody actually round-tripped, and ' +
      'that the compiler now emits what the editor returned on it rather than a codepoint order it would re-sort',
  );

  return { emittedOrderOf };
}
