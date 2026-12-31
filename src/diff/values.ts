import { UsageError } from '../cli/args.ts';
import { measure } from './measures.ts';
import type { DiffMeasure } from './report-types.ts';
// The runtime reader lives in validate.ts. Only its path/value type crosses this boundary.
import type { SkeletonValue } from '../validate.ts';

/**
 * The one absolute grid rigc still emits on: `onModelGrid` in
 * [`compile.ts`](../compile.ts), 1e-6 in a closed-form model's own unit, which a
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
  if (!Number.isFinite(magnitude)) {
    throw new UsageError(`DIFF_NUMBER: valueTolerance magnitude is ${magnitude}, expected a finite number`);
  }
  return VALUE_EMITTED_GRID + VALUE_PARSED_ULP * magnitude;
}

/** The parser walk spells an absent value '(none)'. Non-finite readings are not omissions. */
function indexValues(rows: SkeletonValue[], side: string): Map<string, number | string> {
  const index = new Map<string, number | string>();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Object.hasOwn(rows, i) || !row || typeof row.path !== 'string') {
      throw new UsageError(`DIFF_ENTRY: ${side} values[${i}] has no path, expected a path/value entry`);
    }
    const { path, value } = row;
    if (index.has(path)) {
      throw new UsageError(`DIFF_DUPLICATE: ${side} values[${i}] repeats ${JSON.stringify(path)}, expected one value per path`);
    }
    if (typeof value !== 'string' && !Number.isFinite(value)) {
      throw new UsageError(`DIFF_NUMBER: ${side} value at ${JSON.stringify(path)} is ${value}, expected a finite number or string`);
    }
    index.set(path, value);
  }
  return index;
}

function valuesAgree(a: number | string, b: number | string): boolean {
  if (typeof a !== 'number' || typeof b !== 'number') return a === b;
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
 * `skeletonValues` in [`validate.ts`](../validate.ts), and this function compares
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
  const left = indexValues(candidate, 'candidate');
  const right = indexValues(reference, 'reference');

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
