/**
 * rigc diff — structural comparison of two skeletons, section by section.
 *
 * The benchmark ladder needs a yardstick, and a yardstick that reports one
 * number is not one. A single "87% match" cannot distinguish a rig with the
 * right skeleton and the wrong timing from a rig with the right timing and the
 * wrong skeleton, and those are opposite diagnoses. So this reports a ratio per
 * MEASURE, grouped into sections, and refuses to combine them: the section
 * ratios are means of their own measures and are labelled as such, and there is
 * no report-wide score at all.
 *
 * Four properties the measures are built to have:
 *
 * 1. **`diff X X` is 1.000 everywhere.** Every measure is a comparison of two
 *    derived quantities, never a judgement, so a file against itself has
 *    nothing to differ on. The CLI has a `--self-check` for exactly this, and
 *    the selftest runs it: a comparison tool that cannot recognise identity is
 *    reporting noise, and noise looks like a small honest gap.
 * 2. **A difference moves as few measures as possible.** Reordering slots must
 *    not disturb the slot-to-bone binding figure, so bindings are compared by
 *    name and order is a separate measure. This is what makes the report
 *    diagnostic rather than merely quantitative.
 * 3. **Name-agnostic figures sit beside name-matched ones.** A candidate that
 *    builds the right tree with its own names scores zero on `parent_by_name`
 *    and full marks on `depth_histogram` / `degree_sequence`. Reporting only
 *    the first would call a correct rig a total failure; reporting only the
 *    second would call any 14-bone tree a match. Both, separately, or neither
 *    is honest.
 *
 *    ⭐ That held at the MEASURE level and not at the SECTION level, which is
 *    where a reader actually looks (issue #21). `bones` rolled eight measures
 *    into one mean, five of them gated on the same one-name-in-common
 *    condition — the naming figure counted five times, not five findings — so
 *    a rig with a structurally identical tree and its own vocabulary read
 *    `bones=0.567` and a reader who did not open the table under it read "the
 *    skeleton is wrong" when the skeleton was right. So `bones` and `slots`
 *    now carry a SECOND, independent comparison in `nameAgnostic`: the same
 *    two skeletons compared with names thrown away entirely.
 *
 *    The two are not a partition of one mean. They are two comparisons of one
 *    section, with their own measure sets, and neither is a subset of the
 *    other — `section.ratio` is unchanged, to the digit, from what it has
 *    always been, so every `bench.json` already on disk stays comparable.
 *    Read them as a pair: name-agnostic 1.000 with name-matched low says the
 *    shape is right and the vocabulary differs; both low says the rig is
 *    wrong; name-agnostic low alone is impossible, since a wrong shape cannot
 *    have right names.
 *
 *    ⭐ `animations` carries the same second comparison, and it arrived last
 *    because it needs something the other two do not: a PAIRING. A bone is
 *    paired with a bone by its depth and its child count, which the file
 *    states; two animations have no such shape to be matched on, so the
 *    candidate's `take01` and the reference's `arcs` are the same shot only
 *    because somebody says they are. Until that was said, every animation
 *    measure was keyed on the name — and a candidate that followed a brief
 *    withholding it read `count` 1/1 and **0.000 on all eight measures below**,
 *    on a shot with the same duration, the same timeline families and the same
 *    key counts (issue #720). That is the *gate that cannot be passed* shape on
 *    the measuring instrument rather than on the gate.
 *
 *    Two things say it, and nothing else does. `--as <candidate>=<reference>`
 *    pairs them outright; failing that, **one animation each side** pairs by
 *    position, because there is exactly one reading of which shot is which and
 *    no name is consulted to reach it. Anything else — two against two, three
 *    against one — has several readings, so the block is ABSENT rather than
 *    guessed at, which is what `DiffSection.nameAgnostic` means by *"should say
 *    so by having none"*. ⚠️ Guessing there is the failure this file is built
 *    against: pairing two-against-two by position would score a candidate whose
 *    two shots are declared in the other order 0.000 across the block and call
 *    it a measurement.
 *
 *    🔒 `names` stays in the name-matched block alone, and that is the whole
 *    point of the split rather than an oversight: the pair is read as *agnostic
 *    1.000 with `names` 0.000*, which says the shot is right and its name is the
 *    author's own.
 *
 * 4. **A measure that cannot gate is not in the mean.** `section.reported`
 *    carries the measures `docs/GATE.md`'s *What never gates* calls
 *    unobservable by construction — *"could any reading of the frames have
 *    decided it?"*, and for these the answer is no whatever the frames are.
 *    They are printed beside the section, with their conventions, and they have
 *    **no mean at all**: an average of "does this mesh declare edges" and "how
 *    many keys per second" is a number with no referent, and a section mean is
 *    the one figure a stored ladder row quotes. Same discipline as point 3 and
 *    the same reason — `section.ratio` does not move when a reported measure is
 *    added, so every `bench.json` already on disk stays comparable — with one
 *    addition of its own: *reports, never gates* becomes a property of where the
 *    measure sits rather than of a sentence somebody has to remember.
 *
 * Pure JSON reading — no spine-core, no filesystem. Validation belongs to
 * `validate.ts`. The comparison requires unambiguous, measurable inputs.
 * Name-agnostic measures resolve nothing through the atlas: see
 * `attachments.region_size`.
 * The per-frame pose comparison that DOES need spine-core is a separate
 * instrument — [`bonedist.ts`](bonedist.ts), the ladder's stage 3.
 */
export { diffLines, reportedFigures, sectionFigures, valueFigures } from './diff/format.ts';
export { movedAgnosticMeasures, movedMeasures, movedReportedMeasures, movedValueMeasures } from './diff/moved.ts';
export { type DiffOptions, diffSkeletons } from './diff/report.ts';
export type { DiffAgnostic, DiffAnimationPair, DiffMeasure, DiffReport, DiffReported, DiffSection } from './diff/report-types.ts';
export { diffSkeletonValues, VALUE_EMITTED_GRID, VALUE_PARSED_ULP, valueTolerance } from './diff/values.ts';
