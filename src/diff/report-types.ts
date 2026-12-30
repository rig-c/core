/** One comparable quantity. `total` 0 means neither side had anything to compare. */
export interface DiffMeasure {
  /** Stable dotted id, e.g. `bones.parent_by_name`. Tests name these. */
  id: string;
  matched: number;
  total: number;
  ratio: number;
  /** What the measure is, in one line, for the human table. */
  what: string;
  /** Set when the measure is vacuous or otherwise needs a caveat. */
  note?: string;
}

/**
 * A second comparison of one section, made without consulting a name anywhere.
 *
 * Its `ratio` is an unweighted mean of its OWN measures and is not comparable,
 * term for term, with the section's — the two sets overlap but neither contains
 * the other. `count` / `depth_histogram` / `degree_sequence` appear in both,
 * once under their section id and once under `<section>.agnostic.*`, so that
 * each report reads on its own without the other open beside it.
 */
export interface DiffAgnostic {
  /** Unweighted mean of the measures below. NOT a quality score either. */
  ratio: number;
  measures: DiffMeasure[];
  /**
   * How the two sides were put against each other, for a block that had to
   * choose — `animations` alone today. Absent where the correspondence is the
   * elements themselves and there was nothing to decide.
   *
   * ⚠️ It is data rather than a caption. A block whose figures depend on a
   * pairing, printed without the pairing beside it, is a measurement of
   * something the reader cannot name — and the two pairings say different
   * things: `--as` is the caller's claim, position is this file's reading of a
   * one-against-one roster.
   */
  pairedBy?: string;
}

/**
 * Measures that are **reported and never gate**, with no mean over them.
 *
 * `docs/GATE.md`'s *What never gates* seals off "anything unobservable by
 * construction", and its test is *could any reading of the frames have decided
 * it?* — mesh `edges` draw no pixel at all, and two keyings of one curve render
 * the same frames at every rate. Those measures still belong in the report:
 * `bench` is a structural comparison against the reference export and a feature
 * the reference declares that a candidate drops is a finding, whether or not a
 * clause may read it.
 *
 * ⚠️ No `ratio` field, deliberately, and not for lack of arithmetic. The
 * measures here have unlike units — a presence share, a keys-per-second
 * agreement — so their mean would be a number with no referent, and the one
 * number a stored ladder row quotes per section is `DiffSection.ratio`. Keeping
 * these out of it is what lets a measure be added without moving a figure
 * somebody has already recorded.
 */
export interface DiffReported {
  measures: DiffMeasure[];
}

export interface DiffSection {
  name: string;
  /** Unweighted mean of this section's measures. NOT a quality score. */
  ratio: number;
  measures: DiffMeasure[];
  /**
   * The same section compared with names thrown away — `bones` and `slots`
   * only, because they are the two sections whose measures are dominated by
   * name-keyed ones (#21). Absent elsewhere rather than empty: a section with
   * no name-agnostic comparison defined should say so by having none.
   */
  nameAgnostic?: DiffAgnostic;
  /**
   * Measures reported beside this section and folded into nothing. Absent
   * rather than empty, for the same reason `nameAgnostic` is.
   */
  reported?: DiffReported;
}

export interface DiffReport {
  sections: DiffSection[];
  /**
   * The `skeleton` block itself — measured, and reported beside the sections
   * rather than inside one (issue #578).
   *
   * ⭐ It is a `DiffReported` and not a seventh `DiffSection`, and the reason is
   * the one thing a section must have: a `ratio`. A section's mean is the figure
   * a stored `bench.json` row quotes, and these measures cannot be in one —
   * `docs/GATE.md`'s *What never gates* covers them twice over, so a `skeleton`
   * section would carry either a vacuous `mean 1.000 over 0 measures` (the false
   * green this file exists to refuse) or a nullable `ratio` every reader of every
   * other section would then have to handle. `DiffReported` already models
   * exactly "measures with no mean over them", which is what the header is.
   *
   * ⚠️ Not optional, deliberately: a block that may be absent is a block that can
   * silently stop being emitted, and `movedReportedMeasures` over an absent one
   * is the empty list — indistinguishable from one that is all 1.000. The
   * selftest asserts its COUNT for the same reason it does for the others.
   */
  header: DiffReported;
  /** Raw counts either side, for orientation. Never combined into anything. */
  candidate: Record<string, number>;
  reference: Record<string, number>;
}

/** One animation on each side, said to be the same shot. */
export interface DiffAnimationPair {
  candidate: string;
  reference: string;
}
