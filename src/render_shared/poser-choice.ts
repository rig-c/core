import { CoreInputError } from '../core/index.ts';
import type { Poser, SkeletonData, SkinRoster } from './poser.ts';
import { skinRosterOf, spinePoser } from './spine.ts';

// ---------------------------------------------------------------------------
// which poser a render poses through (issue #968, step 3d of #380)
// ---------------------------------------------------------------------------
//
// ⭐ Two implementations of the seam, chosen by what the input carries and
// never guessed: a rigc build writes `skeleton.model.json` beside the Spine
// pair, and that document is what the core poses (`./render_core.ts`); a
// Spine export (`bench/reference/*`, `examples/*/export/*`) has none and
// poses through spine-core. The choice, and the reason for it, is returned
// beside the result so the caller can say it (`render` prints it as its
// `poser` line) — a render that fell back without saying so would be a
// second opinion about the pose that nobody could see.

/** Which implementation of the seam posed a render: rigc's own core, or spine-core. */
export type PoserName = 'core' | 'spine';

/** The `--poser` spellings, in the order the usage lists them. */
export const POSER_NAMES: readonly PoserName[] = ['core', 'spine'];

/**
 * A `--poser` the input cannot carry — `--poser core` on a Spine export, or on
 * a build whose document the core refuses. A class of its own so `cli.ts`
 * refuses it as a usage error (exit 2, nothing written).
 */
export class PoserChoiceError extends Error {}

/** Both posers for one input, and why the core one is or is not there. */
export interface PoserChoice {
  /** What `--poser` asked for, or `undefined` for the input's own choice. */
  forced: PoserName | undefined;
  /** The core poser, or `null` when the input cannot carry it (`why`). */
  core: Poser | null;
  /** For a core poser, the document it poses; otherwise why there is none. */
  why: string;
  /**
   * spine-core's poser over the same skeleton — loaded the first time it is
   * read (issue #1014), which on a rigc build the core poses is a fallback the
   * poser line names, or never.
   */
  readonly spine: Poser;
  /**
   * The skin roster behind `poser` (`SkinRoster`): the model document's for
   * the core poser (`coreSkinRoster`), the parsed skeleton's for spine-core's
   * (`skinRosterOf`) — so a render the core poses reads its framing's roster
   * without loading the runtime (issue #1014).
   */
  rosterOf(poser: Poser): SkinRoster;
}

/** What builds the core poser — `corePoser`, or a planted copy the suite passes (`RC02`, `CH01`). */
export type MakeCorePoser = (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }) => Poser;

/**
 * A `PoserChoice` over a core poser (or none) and a skeleton spine-core loads
 * only when something reads its side — `spine`, or the roster behind it.
 */
export function posersOver(
  forced: PoserName | undefined,
  core: { poser: Poser; roster: SkinRoster } | null,
  why: string,
  spineData: () => SkeletonData,
): PoserChoice {
  let spine: Poser | null = null;
  let spineRoster: SkinRoster | null = null;
  return {
    forced,
    core: core === null ? null : core.poser,
    why,
    get spine(): Poser {
      spine ??= spinePoser(spineData());
      return spine;
    },
    rosterOf: (poser) => {
      if (core !== null && poser === core.poser) return core.roster;
      spineRoster ??= skinRosterOf(spineData());
      return spineRoster;
    },
  };
}

/**
 * `--poser core` on an input that cannot carry it, refused by name
 * (`PoserChoiceError`) — said by the caller where its refusals have always
 * stood, after the flags that refuse before it. Returns the choice otherwise.
 */
export function refuseUnchosen(choice: PoserChoice): PoserChoice {
  if (choice.forced === 'core' && choice.core === null) throw new PoserChoiceError(`--poser core: ${choice.why}`);
  return choice;
}

/**
 * `run` through the chosen poser: the core one when there is one, and
 * spine-core otherwise — or when the core refuses the input partway
 * (`CoreInputError`, e.g. a clip polygon that is not simple), in
 * which case `run` starts again from nothing on spine-core and `note` names the
 * refusal. Under `--poser core` that refusal is a `PoserChoiceError` instead.
 * `run` must write nothing: a fallback re-runs it whole. It is handed the
 * skin roster behind the poser it runs (`PoserChoice.rosterOf`), so a run
 * through the core reads nothing through spine-core (issue #1014).
 */
export function throughPoser<T>(choice: PoserChoice, run: (poser: Poser, roster: SkinRoster) => T): { value: T; poser: PoserName; note: string } {
  const through = (poser: Poser): T => run(poser, choice.rosterOf(poser));
  if (choice.core !== null) {
    try {
      return { value: through(choice.core), poser: 'core', note: `rigc core — ${choice.why}` };
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      if (choice.forced === 'core') throw new PoserChoiceError(`--poser core: the core refused this input: ${err.message}`);
      return { value: through(choice.spine), poser: 'spine', note: `spine-core — the core refused this input: ${err.message}` };
    }
  }
  return { value: through(choice.spine), poser: 'spine', note: `spine-core — ${choice.why}` };
}
