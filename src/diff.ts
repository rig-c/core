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
 * Three properties the measures are built to have:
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
 * Pure JSON reading — no spine-core, no filesystem. Validity is `validate.ts`'s
 * job and this file assumes nothing about it. In particular the name-agnostic
 * measures resolve nothing through the atlas: see `attachments.region_size`.
 * The per-frame pose comparison that DOES need spine-core is a separate
 * instrument — [`bonedist.ts`](bonedist.ts), the ladder's stage 3.
 */
import { diffAnimations } from './diff/animations.ts';
import { attachmentFacts, diffAttachments } from './diff/attachments.ts';
import { diffConstraints } from './diff/constraints.ts';
import { isObj, type Json, num, objs, str } from './diff/json.ts';
import { agreement, jaccard, measure, sectionOf } from './diff/measures.ts';
import type { DiffAnimationPair, DiffMeasure, DiffReport, DiffReported, DiffSection } from './diff/report-types.ts';
import { diffBones, diffSlots } from './diff/setup.ts';
// Type only, and erased: the values themselves are read by `skeletonValues` in
// `src/validate.ts`, which is one of the three modules CLAUDE.md allows to link
// spine-core. This file stays what its header says it is — see
// `diffSkeletonValues` for why the reading and the comparing are split there.
import type { SkeletonValue } from './validate.ts';

export type { DiffAgnostic, DiffAnimationPair, DiffMeasure, DiffReport, DiffReported, DiffSection } from './diff/report-types.ts';

/**
 * What a caller may tell `diffSkeletons` that neither file can say itself.
 *
 * Only the animation pairing today, and it is an INPUT in the sense
 * `bonedist`'s correspondence file is one: two skeletons cannot derive which of
 * their shots are the same shot, so a value worked out here would be a guess
 * reported as a measurement.
 */
export interface DiffOptions {
  /** `--as <candidate>=<reference>`, in the order the caller stated them. */
  animationPairs?: readonly DiffAnimationPair[];
}

// ---------------------------------------------------------------------------
// events
// ---------------------------------------------------------------------------

function eventFacts(root: Json): Map<string, string> {
  const out = new Map<string, string>();
  if (!isObj(root.events)) return out;
  for (const [name, def] of Object.entries(root.events)) {
    const d = isObj(def) ? def : {};
    // The typed payload, in the parser's own defaults (`:469-484`), so that a
    // field written explicitly at its default reads the same as one omitted.
    out.set(
      name,
      JSON.stringify({
        int: num(d.int) ?? 0,
        float: num(d.float) ?? 0,
        string: str(d.string) ?? '',
        audio: str(d.audio) ?? '',
        volume: num(d.volume) ?? 1,
        balance: num(d.balance) ?? 0,
      }),
    );
  }
  return out;
}

function diffEvents(c: Json, r: Json): DiffSection {
  const a = eventFacts(c);
  const b = eventFacts(r);
  return sectionOf('events', [
    jaccard('events.names', 'the event names', new Set(a.keys()), new Set(b.keys())),
    agreement('events.payloads', 'each event carries the same typed payload', a, b, (x, y) => x === y),
  ]);
}

// ---------------------------------------------------------------------------
// the skeleton header
// ---------------------------------------------------------------------------

/**
 * The header's box: `x`, `y`, `width`, `height` of the setup-pose bounding box
 * — the box around the attachments at the setup pose, which is what the Spine
 * format says the four are — or the absence of all four.
 *
 * 🔁 **Renamed from `stage_present`/`stage_box` by issue #907, because the old
 * name had become a lie.** Until then `build` copied rigc's stage — the crop
 * the art was painted in — into these four fields, so on a rigc candidate the
 * measure read a stage and on an editor export it read a bounding box, under
 * one word. Since #907 `build` writes the setup-pose bounding box there too
 * (`headerBoundsOf` in `src/compile.ts`, held to spine-core's `getBounds`), so
 * both sides of every comparison carry the same kind of value, and the stage —
 * which a rig spec states and the model document carries — is not in the file
 * at all. A measure called `stage` would send a reader to change the stage,
 * which no longer moves this number.
 *
 * 🔍 **Why this measure exists at all** (issue #578). The header box was the
 * one value `build` required and no instrument in this tree could see:
 * `validate`, `check` and `render` all ignore it — `render` frames from the
 * posed bounds — and `diff` had no header measure, so a sweep that handed a
 * deliberately absurd unit stage `0,0,1,1` to 37 real exports read **1.000 on
 * every measure** for 32 of them.
 *
 * ⭐ **`bounds_present` is 1/1 or 0/1 and never `0/0`.** Both sides always have
 * a presence to compare, including when both say "none" — that is agreement,
 * not an absence of data, and `total: 0` here would be the vacuous 1.000 this
 * file refuses. `bounds_box` is the one that goes vacuous, and only when there
 * are not two boxes to compare.
 */
interface HeaderBox {
  present: boolean;
  /**
   * The four fields as the header MEANS them: the extent exactly as stated, and
   * the origin of a stated box as stated or `0` where it is omitted. See
   * `headerBox` for why the second half is a reading and not a fallback.
   */
  box: Array<number | null>;
}

const BOX_FIELDS = ['x', 'y', 'width', 'height'] as const;

/**
 * A header states a box by its EXTENT: a numeric `width` and `height`.
 *
 * `x`/`y` alone are an origin for a box that is not there — no export carries
 * that shape, and rigc never emits it — so they do not make a box on their own.
 *
 * ⭐ **Inside a stated box, an omitted `x`/`y` IS `0`** (issue #620). That is a
 * reading of the format, not a value invented for a gap — the distinction this
 * file lives or dies by — and three measurements carry it, none of them
 * anybody's word for the convention:
 *
 * - **The header's writer omits a field at its default.** All twelve exports
 *   under `examples/` omit `referenceScale`, whose default the parser itself
 *   spells two lines below the four raw assignments (`SkeletonJson.js:74`,
 *   `getValue(skeletonMap, "referenceScale", 100)`), and none of the 389 bone
 *   `x`/`y`/`rotation`/`shearX`/`shearY` values those same files DO write is an
 *   explicit `0`. A box at the origin therefore has no spelling but the
 *   omission, so reading the omission as absence reads a value the format cannot
 *   express. (An editor round trip of a header stating `"x": 0, "y": 0` wrote
 *   neither back — measured through a licensed 4.3.26 editor for issue #907.)
 * - **The binary reader supplies it unconditionally.** `SkeletonBinary.js:69-72`
 *   reads the four as four floats with no key to be missing, so one skeleton's
 *   origin is `0` in a `.skel` and absent in a `.json`. A measure that called
 *   those two different boxes would be reporting the container.
 * - **The JSON reader's silence is an oversight rather than a meaning.**
 *   `SkeletonJson.js:70-73` is `skeletonData.x = skeletonMap.x`, a raw
 *   assignment that overwrites `SkeletonData`'s own `0` with `undefined`. The
 *   line beside it does the same to `fps`, whose default is `30` and which every
 *   one of the twelve omits — so taking `undefined` for a meaning would say the
 *   editor has never exported a frame rate.
 *
 * ⚠️ **The default is the ORIGIN's alone**, and the guard is the paragraph above
 * it: the extent is what states a box, so defaulting it would turn the box-less
 * header of issue #578 into a `0x0` box at `0,0` and answer the question
 * instead of reading it.
 */
function headerBox(root: Json): HeaderBox {
  const header = isObj(root.skeleton) ? root.skeleton : {};
  const box = BOX_FIELDS.map((k) => num(header[k]));
  const present = box[2] !== null && box[3] !== null;
  return { present, box: present ? [box[0] ?? 0, box[1] ?? 0, box[2], box[3]] : box };
}

/**
 * The two header measures.
 *
 * ⚠️ **The box is compared EXACTLY, and that is a measurement rather than a
 * choice.** The structural measures in this file have exactly one tolerance —
 * `FRAME`, one sixtieth of a second, used once, for `animations.duration` — and
 * no spatial one anywhere, because they compare no position at all (that is
 * `bonedist.ts`). Each side's box is a number its writer computed: rigc's is
 * spine-core's `getBounds` on the header's 1e-6 grid at float32 (`headerBoxNumber`; `tools/core_gate.ts` holds it), and
 * the editor's is its own arithmetic, which on the twelve examples sits up to
 * 0.0071 units from `getBounds` on the same skeleton and agrees with its
 * float32 on 13 of the 48 numbers (issue #907's measurement). A rebuild and its
 * export therefore read below 4/4 here by the editor's arithmetic alone, and an
 * epsilon chosen to hide that would be a number nobody measured, in the file
 * whose whole job is to report measured ones. The measure is reported and gates
 * nothing on the ladder.
 *
 * ⭐ `diffSkeletonValues` (issue #615) is the second tolerance in the file and
 * it does not weaken this one. It compares positions, so it needs one; both its
 * terms are read off other code — the 1e-6 grid rigc's closed-form models are
 * evaluated on and the parser's float32 storage — rather than chosen here; and
 * the four numbers above are the one place the two overlap, where `bounds_box`
 * stays the stricter reading and says so by staying exact.
 */
function diffHeader(c: Json, r: Json): DiffReported {
  const a = headerBox(c);
  const b = headerBox(r);
  const both = a.present && b.present;
  const agreed = both ? a.box.filter((v, i) => v === b.box[i]).length : 0;
  const side = (f: HeaderBox): string => (f.present ? `${f.box[2]}x${f.box[3]} at ${f.box[0]},${f.box[1]}` : 'none');
  return {
    measures: [
      measure(
        'skeleton.bounds_present',
        'both headers carry a setup-pose bounding box, or neither does',
        a.present === b.present ? 1 : 0,
        1,
        `candidate ${side(a)}; reference ${side(b)}. A header carries a box by stating a width and a height`,
      ),
      measure(
        'skeleton.bounds_box',
        'the header carries the same box (x, y, width, height — the extent as stated, an omitted origin as the 0 it means)',
        agreed,
        both ? BOX_FIELDS.length : 0,
        both
          ? `candidate ${side(a)}; reference ${side(b)}`
          : a.present === b.present
            ? 'neither header carries a box, so there is no box to compare — `bounds_present` carries that'
            : 'only one header carries a box, so there is no second box to compare — `bounds_present` carries that',
      ),
    ],
  };
}

// ---------------------------------------------------------------------------
// the report
// ---------------------------------------------------------------------------

function orientation(root: Json): Record<string, number> {
  const attachments = attachmentFacts(root);
  return {
    bones: objs(root.bones).length,
    slots: objs(root.slots).length,
    skins: objs(root.skins).length,
    attachments: attachments.byKey.size,
    constraints: objs(root.constraints).length,
    animations: isObj(root.animations) ? Object.keys(root.animations).length : 0,
    events: isObj(root.events) ? Object.keys(root.events).length : 0,
  };
}

export function diffSkeletons(candidate: unknown, reference: unknown, options?: DiffOptions): DiffReport {
  const c = isObj(candidate) ? candidate : {};
  const r = isObj(reference) ? reference : {};
  const animationPairs = options?.animationPairs ?? [];
  return {
    sections: [
      diffBones(c, r),
      diffSlots(c, r),
      diffAttachments(c, r),
      diffConstraints(c, r),
      diffAnimations(c, r, animationPairs),
      diffEvents(c, r),
    ],
    header: diffHeader(c, r),
    candidate: orientation(c),
    reference: orientation(r),
  };
}

/**
 * Every NAME-MATCHED measure that is not a perfect match, by id. What a test
 * asserts on.
 *
 * The name-agnostic reports are deliberately not folded in here. They are a
 * separate comparison with its own measure set, and a single flattened list
 * would make one edit's footprint depend on how many measures the other report
 * happens to define — which is the opposite of what these assertions are for.
 * `movedAgnosticMeasures` is the other half, and a case pins both.
 */
export function movedMeasures(report: DiffReport): string[] {
  return report.sections.flatMap((s) => s.measures.filter((m) => m.ratio < 1).map((m) => m.id));
}

/** The same, over the name-agnostic reports. Empty when every shape agrees. */
export function movedAgnosticMeasures(report: DiffReport): string[] {
  return report.sections.flatMap((s) => (s.nameAgnostic?.measures ?? []).filter((m) => m.ratio < 1).map((m) => m.id));
}

/**
 * The same, over the reported measures.
 *
 * A third list rather than a third of one flattened list, for the reason
 * `movedAgnosticMeasures` gives: a case's expectation should not depend on how
 * many measures a different report happens to define. Pinned on every case and
 * not only the ones about a mesh or a curve — a figure nothing asserts on is a
 * figure that can quietly stop moving, and these gate nothing, so nothing else
 * would notice.
 */
export function movedReportedMeasures(report: DiffReport): string[] {
  return [...report.sections.flatMap((s) => s.reported?.measures ?? []), ...report.header.measures]
    .filter((m) => m.ratio < 1)
    .map((m) => m.id);
}

// ---------------------------------------------------------------------------
// The value level — what the structural measures above are blind to
// ---------------------------------------------------------------------------

/**
 * The one absolute grid rigc still emits on: `onModelGrid` in
 * [`compile.ts`](compile.ts), 1e-6 in a closed-form model's own unit, which a
 * deform `transform` and a track `derive` are evaluated onto before they are
 * written. So a value a model produced may sit up to one step of it from a
 * reading that evaluated the same model in float64 — through no fault of
 * anything this measure is looking for.
 *
 * ⚠️ **Restated, not retired, by issue #716.** This said `r6` until then — the
 * six fixed decimals every emitted number took, and `keyTime` rounding a key
 * time down over the same step. Both are gone: every number is now its
 * float32's shortest name, whose distance from its double the second term
 * already covers, and a key time steps at most one float down. What survives
 * is the models' grid, which is absolute because a model's identities are
 * exact zeros and a float's grid is relative. On the corpus, where nothing is
 * a model, the term is idle: the twelve rebuilds read identical to their
 * sources, value for value (`valueTolerance`'s figure).
 */
export const VALUE_EMITTED_GRID = 1e-6;

/**
 * One float32 ULP, relative. `spine-core` holds every frame, curve sample and
 * vertex in a `Float32Array` (`Utils.newFloatArray`), so two decimals that
 * differ by the grid above can land on adjacent float32s, and the difference
 * the walk sees is the decimal gap plus that step.
 *
 * ⚠️ It is also the floor of what this measure can see AT ALL: a difference
 * smaller than one float32 step is invisible to the parser and therefore to
 * this. The tolerance states that rather than hiding it.
 */
export const VALUE_PARSED_ULP = 2 ** -23;

/**
 * What two readings of one number are allowed to differ by, and nothing more.
 *
 * Both terms are derived rather than fitted: the first is rigc's models' grid,
 * the second is the parser's storage. Measured over the twelve editor exports
 * in `examples/`, the widest gap between a rebuild and the file it was read
 * from is **0** — none of 189,699 numeric values differs at all, since issue
 * #716 made every emitted number its float's own name (it was 0.81 of this
 * bound, over 56,951 values that differed, while rigc emitted six decimals) —
 * so the corpus sits inside a bound that was not drawn around it, and no
 * longer tests its width: `IG21` does.
 */
export function valueTolerance(magnitude: number): number {
  return VALUE_EMITTED_GRID + VALUE_PARSED_ULP * magnitude;
}

/** Whether two readings of one path agree. `NaN` on both sides is agreement: neither file states it. */
function valuesAgree(a: number | string, b: number | string): boolean {
  if (typeof a !== 'number' || typeof b !== 'number') return a === b;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b;
  return Math.abs(a - b) <= valueTolerance(Math.max(Math.abs(a), Math.abs(b)));
}

/**
 * The measures `diffSkeletonValues` defines, in the order it prints them, and
 * what each one is. The set is fixed rather than derived from the paths in
 * front of it, so that a run can say a measure compared NOTHING — the same
 * distinction `DiffMeasure.total` draws everywhere else in this file.
 */
const VALUE_MEASURES: ReadonlyArray<{ id: string; what: string; prefix: string }> = [
  { id: 'values.skeleton', what: 'the header and its setup-pose bounding box', prefix: 'skeleton/' },
  { id: 'values.bones', what: 'every bone setup pose, its length and its colour', prefix: 'bones/' },
  { id: 'values.slots', what: 'every slot colour, dark colour, blend mode and setup attachment', prefix: 'slots/' },
  { id: 'values.attachments', what: 'every attachment offset, size, vertex, weight, uv and triangle', prefix: 'skins/' },
  {
    id: 'values.constraints',
    what: 'every constraint field the parser reads: pose, flags, offsets, and the property map and its kinds',
    prefix: 'constraints/',
  },
  { id: 'values.events', what: 'every event payload in the setup pose', prefix: 'events/' },
  { id: 'values.key_times', what: 'every key time, and each animation\'s duration', prefix: 'animations/' },
  { id: 'values.key_values', what: 'every keyed value: poses, deform vertices, draw orders, event payloads', prefix: 'animations/' },
  { id: 'values.curves', what: 'every curve type and the Bezier samples the parser built from its handles', prefix: 'animations/' },
];

/**
 * Which measure a path belongs to. The first path segment decides it, except
 * under `animations/`, where the three arms are the three questions that fail
 * differently: a timing that moved, a value that moved, and an easing that
 * moved. A segment nothing here names becomes a measure of its own rather than
 * disappearing into one of these — a walk that grows a top-level kind should
 * arrive as a new line, not as a silently wider denominator.
 */
function valueMeasureFor(path: string): string {
  const head = path.slice(0, path.indexOf('/') + 1);
  if (head === 'animations/') {
    if (path.endsWith('/duration') || /\/key\/\d+\/time$/.test(path)) return 'values.key_times';
    if (/\/curves\/\d+$/.test(path)) return 'values.curves';
    return 'values.key_values';
  }
  const known = VALUE_MEASURES.find((m) => m.prefix === head);
  return known === undefined ? `values.${head.slice(0, -1) || path}` : known.id;
}

/** How many offending paths a note spells out before it counts the rest. */
const VALUE_OFFENDERS_SPELLED_OUT = 3;

/**
 * The value-level comparison: are the numbers inside the structure the same
 * numbers?
 *
 * ## Why it is a separate call rather than a section of `diffSkeletons`
 *
 * Because its inputs are not JSON. Every default in the format — `time` absent
 * is 0, `scaleX` absent is 1, a physics key's `value` absent is 0 while its
 * `mix` is 1 — has to be applied before two files can be compared value by
 * value, and writing that table here would be a second spelling of the format
 * inside the gate. So the defaults come from the parser, through
 * `skeletonValues` in [`validate.ts`](validate.ts), and this function compares
 * what it returns: an ordered list of `path → value` with every default already
 * applied by the one reader that owns them.
 *
 * ⚠️ **It reports; it does not gate the ladder.** A rung's brief withholds
 * coordinates on purpose, so no reading of the reference frames could decide
 * these — `docs/GATE.md`'s *What never gates* applies word for word. The corpus
 * gate is the one place they DO decide a verdict, and for the reason `IG16`
 * already gives about `mesh_edges`: there the reference is the very file the
 * specs were read from, so a value that moved is a decompiler loss rather than
 * a candidate's entitlement.
 *
 * ## What a difference means, and what it cannot mean
 *
 * A path missing on one side is counted as unmatched and named as such: it is a
 * structural finding too, and the measures above it are where that is
 * diagnosed. A number present on both sides is compared under
 * `valueTolerance`, which is derived from rigc's quantiser and the parser's
 * float32 storage — never from the corpus.
 */
export function diffSkeletonValues(candidate: SkeletonValue[], reference: SkeletonValue[]): DiffMeasure[] {
  const left = new Map<string, number | string>();
  for (const v of candidate) left.set(v.path, v.value);
  const right = new Map<string, number | string>();
  for (const v of reference) right.set(v.path, v.value);

  interface Tally {
    matched: number;
    total: number;
    offenders: string[];
    unpaired: number;
  }
  const tallies = new Map<string, Tally>();
  const order: string[] = VALUE_MEASURES.map((m) => m.id);
  const tallyFor = (id: string): Tally => {
    const held = tallies.get(id);
    if (held !== undefined) return held;
    const fresh: Tally = { matched: 0, total: 0, offenders: [], unpaired: 0 };
    tallies.set(id, fresh);
    if (!order.includes(id)) order.push(id);
    return fresh;
  };
  for (const id of order) tallyFor(id);

  // The candidate's paths in the candidate's own order, then whatever the
  // reference has that the candidate does not — an iteration over the two
  // lists as they were built, never over a set.
  for (const { path, value } of candidate) {
    const tally = tallyFor(valueMeasureFor(path));
    tally.total++;
    const other = right.get(path);
    if (other === undefined) {
      tally.unpaired++;
      if (tally.offenders.length < VALUE_OFFENDERS_SPELLED_OUT) tally.offenders.push(`${path} (candidate only)`);
      continue;
    }
    if (valuesAgree(value, other)) {
      tally.matched++;
      continue;
    }
    if (tally.offenders.length < VALUE_OFFENDERS_SPELLED_OUT) {
      const gap =
        typeof value === 'number' && typeof other === 'number'
          ? `, off by ${Math.abs(value - other).toExponential(3)} against ${valueTolerance(
              Math.max(Math.abs(value), Math.abs(other)),
            ).toExponential(3)} allowed`
          : '';
      tally.offenders.push(`${path} ${JSON.stringify(value)} vs ${JSON.stringify(other)}${gap}`);
    }
  }
  for (const { path } of reference) {
    if (left.has(path)) continue;
    const tally = tallyFor(valueMeasureFor(path));
    tally.total++;
    tally.unpaired++;
    if (tally.offenders.length < VALUE_OFFENDERS_SPELLED_OUT) tally.offenders.push(`${path} (reference only)`);
  }

  return order.map((id) => {
    const tally = tallyFor(id);
    const defined = VALUE_MEASURES.find((m) => m.id === id);
    const missed = tally.total - tally.matched;
    const note =
      tally.total === 0
        ? 'neither side carries one'
        : missed === 0
          ? undefined
          : `${missed} moved` +
            (tally.unpaired === 0 ? '' : `, ${tally.unpaired} of them on one side only`) +
            `: ${tally.offenders.join('; ')}` +
            (missed > tally.offenders.length ? `; …and ${missed - tally.offenders.length} more` : '');
    return measure(id, defined?.what ?? 'values under a path kind this report does not define', tally.matched, tally.total, note);
  });
}

/** Every value measure that is not a perfect match, by id. What a test asserts on. */
export function movedValueMeasures(measures: DiffMeasure[]): string[] {
  return measures.filter((m) => m.ratio < 1).map((m) => m.id);
}

/**
 * `skeleton 1.000 · bones 1.000 · …`, the same one-line shape `reportedFigures`
 * has, and with no roll-up for the same reason: a mean over "did the times move"
 * and "did the vertices move" is a number with no referent.
 */
export function valueFigures(measures: DiffMeasure[]): string {
  return measures.map((m) => `${m.id.slice(m.id.indexOf('.') + 1)} ${fmt(m.ratio)}`).join(' · ');
}

const fmt = (n: number): string => n.toFixed(3);

/**
 * `mesh_edges 1.000 · key_density 0.333`, or `null` when nothing is reported.
 *
 * Every reported measure by name, and no roll-up of any kind: these have unlike
 * units, so a digest over them would be the mean `DiffReported` exists to
 * refuse. The section is dropped from the id because the ids are unique across
 * the report and the line is a summary.
 */
export function reportedFigures(report: DiffReport): string | null {
  const measures = [...report.sections.flatMap((s) => s.reported?.measures ?? []), ...report.header.measures];
  if (measures.length === 0) return null;
  return measures.map((m) => `${m.id.slice(m.id.indexOf('.') + 1)} ${fmt(m.ratio)}`).join(' · ');
}

/** `bones 0.567 (name-matched) · 1.000 (name-agnostic)`, or just the one figure. */
export function sectionFigures(section: DiffSection): string {
  const matched = `${fmt(section.ratio)} (name-matched)`;
  return section.nameAgnostic === undefined
    ? `${section.name} ${matched}`
    : `${section.name} ${matched} · ${fmt(section.nameAgnostic.ratio)} (name-agnostic)`;
}

function measureLines(measures: DiffMeasure[], strip: number): string[] {
  return measures.map((m) => {
    const counts = `${m.matched}/${m.total}`;
    return `      ${fmt(m.ratio)}  ${m.id.slice(strip).padEnd(28)} ${counts.padEnd(11)} ${m.what}${m.note ? `  — ${m.note}` : ''}`;
  });
}

export function diffLines(report: DiffReport, labels: { candidate: string; reference: string }): string[] {
  const lines: string[] = [];
  lines.push(`  candidate  ${labels.candidate}`);
  lines.push(`  reference  ${labels.reference}`);
  const keys = Object.keys(report.reference);
  lines.push(`  ..         ${keys.map((k) => `${k}=${report.candidate[k]}/${report.reference[k]}`).join('  ')}   (candidate/reference)`);
  lines.push('');
  // The `skeleton` block, first because that is where it sits in the file, and
  // with `(no mean)` for the same reason a section's `(reported)` block has one.
  lines.push(
    `  ${'skeleton (reported)'.padEnd(21)} (no mean)   over ${report.header.measures.length} measures` +
      '  — the header\'s setup-pose bounding box, which no reading of the frames could decide',
  );
  lines.push(...measureLines(report.header.measures, 'skeleton.'.length));
  lines.push('');
  // Wide enough for `bones (name-agnostic)` and `animations (reported)`, both
  // exactly 21, so that most of a section's headings line their figures up
  // under each other and read as a pair.
  //
  // ⚠️ Two headings are longer and push their own figure right instead:
  // `attachments (reported)`, which has done so since that block existed, and
  // `animations (name-agnostic)` (issue #720). Widening the column is the
  // obvious repair and it is the wrong one — it moves every heading line of
  // every report, and those lines are quoted verbatim in `docs/LADDER.md` and
  // in the landed run records under `bench/runs/`, which are sealed. A
  // cosmetic alignment is not worth a byte change in every transcript already
  // written, and the overflow is visible rather than silent.
  const head = (label: string, ratio: number, n: number): string =>
    `  ${label.padEnd(21)} mean ${fmt(ratio)}  over ${n} measures`;
  for (const section of report.sections) {
    lines.push(head(section.name, section.ratio, section.measures.length));
    lines.push(...measureLines(section.measures, section.name.length + 1));
    const agnostic = section.nameAgnostic;
    if (agnostic) {
      lines.push('');
      lines.push(
        `${head(`${section.name} (name-agnostic)`, agnostic.ratio, agnostic.measures.length)}` +
          '  — the same two skeletons compared with names thrown away' +
          // The pairing is part of the figure, not decoration: see `DiffAgnostic.pairedBy`.
          (agnostic.pairedBy === undefined ? '' : `, ${agnostic.pairedBy}`),
      );
      lines.push(...measureLines(agnostic.measures, section.name.length + '.agnostic.'.length));
    }
    // No mean on this heading, and the absence is the statement: see
    // `DiffReported`. `(no mean)` sits where `mean 0.000` would, so the column
    // the eye follows down the report is unbroken.
    const reported = section.reported;
    if (reported) {
      lines.push('');
      lines.push(
        `  ${`${section.name} (reported)`.padEnd(21)} (no mean)   over ${reported.measures.length} ` +
          `measure${reported.measures.length === 1 ? '' : 's'}` +
          '  — unobservable from the frames, so reported and folded into nothing',
      );
      lines.push(...measureLines(reported.measures, section.name.length + 1));
    }
    lines.push('');
  }
  lines.push('  There is no overall score, on purpose: a section mean is an average of the');
  lines.push('  measures printed under it, and averaging those together would hide which');
  lines.push('  half of a rig is wrong. Read the measures.');
  lines.push('');
  lines.push('  `bones` and `slots` carry two figures because most of their measures are');
  lines.push('  keyed on names, and a candidate is entitled to its own. They are two');
  lines.push('  comparisons, not two halves of one: name-agnostic 1.000 beside a low');
  lines.push('  name-matched figure means the shape is right and the vocabulary differs.');
  lines.push('');
  lines.push('  `animations` carries the same pair, and only once something has PAIRED the two');
  lines.push('  sides\' shots: `--as <candidate>=<reference>`, or one animation each side, which');
  lines.push('  pairs by position. With neither there is no reading of which shot is which, so');
  lines.push('  the block is absent rather than guessed — and its absence beside `names` 0.000');
  lines.push('  is the report saying the candidate named its shots itself and nothing said how.');
  lines.push('');
  lines.push('  `skeleton` is the file\'s own header block and reports two measures for its box.');
  lines.push('  It has no mean for the reason a `(reported)` block never does, and it never');
  lines.push('  gates for two: no reading of the frames recovers a setup-pose bounding box, and');
  lines.push('  each side\'s box is its writer\'s own arithmetic.');
  lines.push('');
  lines.push('  A `(reported)` block has no mean because its measures have unlike units, and');
  lines.push('  it stays out of the section mean above it for the same reason no clause may');
  lines.push('  read it: no reading of the reference frames could have decided these. They are');
  lines.push('  findings against the reference export all the same — each states its own');
  lines.push('  convention, and a rate states which side is the bigger one.');
  return lines;
}
