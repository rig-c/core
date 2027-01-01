/**
 * A planted wrong expansion, for the selftest's mutants (`LG` controls) — each
 * a mistake a hand-built network could carry and still build green.
 *
 *   - `swapRange` — inward taken the other way round, so the clamp holds the
 *     link off the side it should swing to and lets it into the leg;
 *   - `aimAtAgainst` — the frame aimed at the `against` bone's origin rather
 *     than at the point on it;
 *   - `appendConstraints` — every generated constraint at the end of the
 *     array, after the physics of the links below, which then swing from a
 *     drawn link not yet clamped.
 *
 * @internal
 */
export interface StopPlant {
  swapRange?: boolean;
  aimAtAgainst?: boolean;
  appendConstraints?: boolean;
}

/** The names one stop generates, all derived from its `chain` and its links' names. */
export interface StopNames {
  /** `<chain>_touch` — the point, a child of `against`. */
  point: string;
  /** `<chain>_stop` — the frame, aimed at the point. */
  frame: string;
  /** `<chain>_stop_aim` — the ik constraint that aims it. */
  aim: string;
  /** `<first link>_rel` — the first link's rotation, copied onto the frame. */
  rel: string;
  /** `<first link>_rel_copy` — the transform constraint that copies it. */
  copy: string;
  /** `<link>_d` per link — the drawn link. */
  drawn: string[];
  /** `<link>_clamp` per link — the transform constraint that holds it. */
  clamp: string[];
}

/** The generated names of a stop, in one place so the refusals and the expansion cannot spell them apart. */
export function stopNames(chain: string, links: readonly string[]): StopNames {
  return {
    point: `${chain}_touch`,
    frame: `${chain}_stop`,
    aim: `${chain}_stop_aim`,
    rel: `${links[0]}_rel`,
    copy: `${links[0]}_rel_copy`,
    drawn: links.map((l) => `${l}_d`),
    clamp: links.map((l) => `${l}_clamp`),
  };
}

/** One stop, read and checked: every field present, every name resolved. */
export interface ReadStop {
  who: string;
  chain: string;
  links: string[];
  against: string;
  at: [number, number];
  inward: number;
  outward: number;
  lower: StopRange | null;
  names: StopNames;
}

export interface StopRange {
  inward: number;
  outward: number;
}
