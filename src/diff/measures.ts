import { UsageError } from '../cli/args.ts';
import type { DiffMeasure, DiffSection } from './report-types.ts';

function ratioOf(matched: number, total: number): number {
  return total === 0 ? 1 : matched / total;
}

export function measure(id: string, what: string, matched: number, total: number, note?: string): DiffMeasure {
  return {
    id,
    what,
    matched,
    total,
    ratio: ratioOf(matched, total),
    ...(total === 0 ? { note: note ?? 'neither side has any' } : note ? { note } : {}),
  };
}

/** |A ∩ B| over |A ∪ B| — the set measure. */
export function jaccard(id: string, what: string, a: Set<string>, b: Set<string>): DiffMeasure {
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return measure(id, what, shared, a.size + b.size - shared);
}

/**
 * Histogram intersection: sum of the per-bucket minima over the larger total.
 * Used for every name-agnostic comparison, because it degrades smoothly — one
 * bone in the wrong bucket costs one bone, not the whole measure.
 */
export function histogram(id: string, what: string, a: Map<string, number>, b: Map<string, number>): DiffMeasure {
  let shared = 0;
  for (const [k, v] of a) shared += Math.min(v, b.get(k) ?? 0);
  const sum = (m: Map<string, number>) => [...m.values()].reduce((x, y) => x + y, 0);
  return measure(id, what, shared, Math.max(sum(a), sum(b)));
}

/** Longest common subsequence length — order agreement that survives an insert. */
export function lcs(a: string[], b: string[]): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = a[i - 1] === b[j - 1] ? rows[i - 1][j - 1] + 1 : Math.max(rows[i - 1][j], rows[i][j - 1]);
    }
  }
  return rows[a.length][b.length];
}

export function counted(values: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of values) out.set(v, (out.get(v) ?? 0) + 1);
  return out;
}

/**
 * Agreement over the names both sides have, scored against the larger roster.
 *
 * ⚠️ The denominator is deliberately `max(candidate, reference)` rather than the
 * shared count. Scoring only the shared names would let a candidate with two of
 * twenty bones report 1.000 for "parents agree", which is the shape of a
 * measurement that flatters whatever is missing.
 */
export function agreement<T>(
  id: string,
  what: string,
  a: Map<string, T>,
  b: Map<string, T>,
  same: (x: T, y: T) => boolean,
): DiffMeasure {
  let agree = 0;
  for (const [k, v] of a) {
    const other = b.get(k);
    if (other !== undefined && same(v, other)) agree++;
  }
  return measure(id, what, agree, Math.max(a.size, b.size));
}

function meanRatio(measures: DiffMeasure[]): number {
  return measures.length === 0 ? 1 : measures.reduce((s, m) => s + m.ratio, 0) / measures.length;
}

export function sectionOf(
  name: string,
  measures: DiffMeasure[],
  nameAgnostic?: DiffMeasure[],
  reported?: DiffMeasure[],
  pairedBy?: string,
): DiffSection {
  return {
    name,
    ratio: meanRatio(measures),
    measures,
    ...(nameAgnostic === undefined
      ? {}
      : {
          nameAgnostic: {
            ratio: meanRatio(nameAgnostic),
            measures: nameAgnostic,
            ...(pairedBy === undefined ? {} : { pairedBy }),
          },
        }),
    ...(reported === undefined ? {} : { reported: { measures: reported } }),
  };
}

/**
 * How many decimal places a reported RATE is compared at.
 *
 * The counts column prints `matched`/`total` verbatim, so a rate measured to
 * full float precision would print seventeen digits of it. Rounding here rather
 * than at print time keeps `ratio === matched / total` true in the data — a
 * printed figure that is not the compared quantity is the same defect as a
 * measure nobody asserts on, one layer down.
 */
export const RATE_PLACES = 3;

export function atPlaces(n: number): number {
  const scale = 10 ** RATE_PLACES;
  return Math.round(n * scale) / scale;
}

/**
 * Two rates compared as `min / max`, so that identity reads 1.000 and either
 * direction of disagreement reads below it.
 *
 * ⚠️ The direction is the whole point of the measure and a ratio cannot carry
 * it, so `note` states both rates and which side is the bigger one. A histogram
 * intersection over the same quantity reads 421/1339 whether the candidate has
 * a third of the reference's keys or three times them — that ambiguity is what
 * [issue #20](https://github.com/rig-c/core/issues/20) turned on, and a
 * figure that repeated it would be the second copy of the same defect.
 */
export function rateAgreement(id: string, what: string, unit: string, a: number, b: number, convention: string): DiffMeasure {
  const candidate = atPlaces(a);
  const reference = atPlaces(b);
  // Even a finite rate can overflow when rounded at RATE_PLACES.
  for (const [side, rate, rounded] of [['candidate', a, candidate], ['reference', b, reference]] as const) {
    if (!Number.isFinite(rounded)) {
      throw new UsageError(`DIFF_NUMBER: ${side} ${id} is ${rate} ${unit}, expected a finite rate at ${RATE_PLACES} decimal places`);
    }
  }
  const lo = Math.min(candidate, reference);
  const hi = Math.max(candidate, reference);
  const direction =
    hi === 0
      ? 'neither side has any'
      : candidate === reference
        ? 'the two agree'
        : reference === 0
          ? 'the reference has none'
          : candidate === 0
            ? 'the candidate has none'
            : `candidate carries ${(candidate / reference).toFixed(2)}x — ${candidate > reference ? 'OVER' : 'UNDER'}-keyed`;
  return {
    id,
    what,
    matched: lo,
    total: hi,
    ratio: ratioOf(lo, hi),
    note: `candidate ${candidate} vs reference ${reference} ${unit}; ${direction}. ${convention}`,
  };
}
