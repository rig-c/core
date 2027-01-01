import type { DeclaredBoxProbe, Framing, FramingHow, FramingReport } from '../framing.ts';
import type { ChainCheck } from './chain.ts';
import type { FrameCheck, TextureFloor } from './frame.ts';
import type { SheetCheck } from './sheet.ts';

export interface AnimationCheck {
  dir: string;
  /** The animation the frames show, per the sidecar. */
  animation: string | null;
  /** The candidate animation played against it. */
  candidateAnimation: string | null;
  fps: number;
  referenceFrames: number;
  candidateFrames: number;
  compared: number;
  meanMae: number;
  /** Mean of the per-frame reference-denominator MAE — see `FrameCheck.maeReference`. */
  meanMaeReference: number;
  /**
   * How much this set draws, against how much the reference draws: the mean over
   * its frames of `candidatePixels / referencePixels`.
   *
   * 1 means the two shots put ink on the same amount of the frame. Above 1 the
   * candidate is drawing more than the reference does, which is the move that
   * makes the union MAE cheaper — see `OVERDRAW_RATIO`, which is where the
   * threshold and the corpus it came from are written down.
   */
  drawnRatio: number;
  /** Mean of the per-frame whole-frame MAE — see `FrameCheck.maeFrame`. */
  meanMaeFrame: number;
  /**
   * The mean over this set's frames of each frame's own decomposition — see
   * `TextureFloor`. `null` without `--texture-from`.
   */
  textureFloor: TextureFloor | null;
  worstMae: number;
  worstMaeFrame: number;
  worstDrift: number;
  worstDriftFrame: number;
  worstDriftSlot: string | null;
  /** Frames in which no slot at all could be attributed — the drift's denominator. */
  framesWithoutDrift: number;
  /** Adjacent frame pairs a frame-to-frame change could be measured across. */
  changePairs: number;
  /** How many of those the candidate's own change disagrees with the reference's. */
  changeDisagreements: number;
  /** The widest of those disagreements, and `-1` when there is none. */
  worstChangeFrame: number;
  /**
   * This set, broken down by the candidate's own bone chains — see `ChainCheck`.
   *
   * Chains that own no slot at all are left out: they have nothing to attribute.
   * They are still in `CheckReport.chains`, so the roster stays a complete account
   * of where every bone went.
   */
  chains: ChainCheck[];
  /**
   * The set's whole difference over the reference's own drawn pixels — the
   * denominator every `ChainCheck.maeShare` divides by.
   *
   * The same numerator `meanMaeReference` averages, kept as a total because a
   * share needs the total and a mean has already divided it away.
   */
  chainDenominator: number;
  /** The part of it no chain could take, because the candidate drew nothing at all. */
  unattributedError: number;
  frames: FrameCheck[];
  /**
   * The box THIS set's candidate frames were rendered into.
   *
   * Under the default per-shot scope every set carries its own, and they are
   * different boxes; under `--framing shared` they are all the same one. Either
   * way it is here rather than only at the top of the report, because it is
   * upstream of every number in this row.
   */
  viewport: Framing;
  /** How this set's box was chosen — see `FramingSource`. */
  framing: FramingHow;
  /** Where this set's drawn pixels ended up against the reference's. */
  framingFit: FramingReport | null;
  /**
   * What the declared-box probe measured for this set, taken or not — see
   * `DeclaredBoxProbe`. Reported either way, because "refused, and by this much,
   * on this ground" is the fact issue #194 found missing.
   */
  declaredBox: DeclaredBoxProbe | null;
  /**
   * The whole shot against the contact sheet, when the set ships one and does not
   * ship every frame — see `SheetCheck`. `null` when there is nothing to add: no
   * sheet, or every sampled frame already on disk as a frame of its own.
   */
  sheet: SheetCheck | null;
  notes: string[];
}
