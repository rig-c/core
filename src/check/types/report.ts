import type { BoneChain } from '../../chains.ts';
import type { PoserName } from '../../render_shared.ts';
import type { RGBA } from '../../../tools/plate.ts';
import type { DeclaredBoxProbe, Framing, FramingHow, FramingReport, FramingScope } from './framing.ts';
import type { AnimationCheck } from './measurements.ts';

/** The substitution `--texture-from` made, and what it could not reach. */
export interface TextureFromReport {
  /** The atlas whose texels stood in, as it was named on the command line. */
  atlas: string;
  /** Every `scale:` its text declares — the line that says a pack is coarser. */
  scales: number[];
  /**
   * The same for the CANDIDATE's own atlas, so the two are read side by side —
   * `null` when the candidate has no atlas beside it to read them off (issue
   * #1020), which is not the same claim as declaring none.
   */
  candidateScales: number[] | null;
  /**
   * Regions the substituting atlas does not have, or the candidate packs rotated
   * so its own corner order cannot be inverted — see `artUvsOf`. Those pieces kept
   * their own texture, so a non-empty list means the floor below is a MIXTURE and
   * is not the whole of the resampling.
   */
  unmatched: string[];
}

export interface CheckReport {
  candidate: { skeleton: string; atlas: string };
  /**
   * Which implementation of the posing seam posed the CANDIDATE, and why
   * (issue #968): `core` — rigc's own, reading the `skeleton.model.json` a
   * build writes beside the pair — or `spine` (spine-core), with the reason the
   * core was not used. `note` is `render`'s `poser` line, word for word.
   *
   * In the report because a figure is only readable beside what produced it:
   * the reference side is pixels either way, and a report that did not say
   * which poser drew the candidate would be a number with two possible
   * subjects. The two are measured to give the same report on every tree row;
   * this field is what lets a reader see which one this is.
   */
  poser: { name: PoserName; note: string };
  framesDir: string;
  framesRoot: string;
  /**
   * The skin the CANDIDATE was posed under, or `null` for no skin at all.
   *
   * ⭐ In the report rather than only in the run's arguments because a figure is
   * only readable beside what produced it: on a multi-skin rig the same
   * candidate and the same frames give a different number per skin, and a
   * `check.json` that did not say which one it was is a number with no subject
   * (issue #571).
   */
  skin: string | null;
  /**
   * The skin `frames.json` records for the reference frames, or `null`.
   *
   * `null` covers two facts that are the same on disk — the frames set no skin,
   * and the frames were rendered before the field existed — which is why a
   * mismatch against it is refused and an absence is only noted. See `notes`.
   */
  referenceSkin: string | null;
  /** One framing per set, or one across every set — see `FramingScope`. */
  framingScope: FramingScope;
  /**
   * How the candidate's own world box was chosen, when ONE box covers the run.
   *
   * `null` under a per-shot scope with more than one set compared: there is no
   * single answer then, and each `AnimationCheck` carries its own. A run that
   * compared exactly one set fills these in whatever the scope, because for one
   * set the two scopes are the same measurement.
   */
  framing: FramingHow | null;
  /** The box the CANDIDATE was rendered into, at the reference's pixel size. */
  viewport: Framing | null;
  /** Where the candidate's drawn pixels ended up against the reference's. */
  framingFit: FramingReport | null;
  /**
   * The declared-box probe over every set pooled — see `DeclaredBoxProbe`.
   *
   * The run-level answer, which is the one a shared scope is measured by. Under a
   * per-shot scope each `AnimationCheck` carries its own and that is the one that
   * decided its framing; this stays reported because it is the figure the shared
   * box on the line beside it came from.
   */
  declaredBox: DeclaredBoxProbe | null;
  /**
   * The framing ONE shared box gives across every set compared.
   *
   * Under `per-shot` it is both reported and used: every set that cannot take the
   * frames' own declared box is measured in it. It is also the figure that says
   * *why* a whole-root run is a different measurement — a set that reads well in
   * the declared box and badly here is a set the old whole-root run was measuring
   * through somebody else's silhouette, which is what `idle` reading 41.59 against
   * 18.77 was (issue #100).
   *
   * `null` when the scope is already shared — `framingFit` is that number then —
   * and when only one set was compared, where the two scopes are the same thing.
   */
  sharedFraming: FramingReport | null;
  /**
   * The box the REFERENCE was rendered into, when the sidecar records one.
   *
   * Informational: the two skeletons do not share a coordinate system, so these
   * numbers are not comparable term by term. The pixel dimensions are — they are
   * the same grid — and a difference between them is the diagnostic.
   */
  referenceViewport: Framing | null;
  background: RGBA;
  /**
   * The candidate's bone tree, cut into chains — the roster the report prints.
   *
   * Printed rather than assumed, because a decomposition an author has to guess at
   * is one they will read wrong: the table says `front-thigh` and the roster says
   * which bones and which slots that name covers. `src/chains.ts` owns the rule.
   */
  chains: BoneChain[];
  animations: AnimationCheck[];
  /** The texture-only substitution, when one was asked for — `null` otherwise. */
  textureFrom: TextureFromReport | null;
  notes: string[];
}
