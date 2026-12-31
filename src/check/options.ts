import type { MakeCorePoser, PoserName } from '../render_shared.ts';
import type { CheckPlates } from './plates.ts';
import type { FramingScope } from './types.ts';

export interface CheckOptions {
  skeletonText: string;
  /**
   * The candidate's atlas, or `null` when there is no file (issue #1020): a
   * rigc build the core poses from a `rigc-compiled/2` document is drawn
   * without one, and anything else is refused naming the file
   * (`CandidateAtlasError`).
   */
  atlasText: string | null;
  /** Where the atlas's page paths resolve from. */
  atlasDir: string;
  framesDir: string;
  /** Labels for the report; the texts above are what is actually read. */
  labels?: { skeleton: string; atlas: string };
  /** Only used when there is no sidecar to take the rate from. */
  fps?: number;
  /**
   * Pin the candidate's world box `x,y,width,height` instead of deriving it.
   *
   * Two uses, and the second is the one an authoring loop wants. It is the escape
   * hatch when the derivation cannot work — a candidate deliberately missing a
   * part has a different content box by construction, and pinning lets the rest
   * of the shot still be measured. And it is the way to hold the framing FIXED
   * across builds: the framing line is still reported, so a pinned run separates
   * "my keys moved" from "my framing moved" without either hiding the other.
   */
  viewport?: { x: number; y: number; width: number; height: number };
  /** Play this candidate animation against the frames, when the names differ. */
  as?: string;
  /**
   * Pose the candidate under this skin — see `PoseOptions.skin` (issue #571).
   *
   * Absent sets no skin, which resolves every slot through the default skin
   * alone: on a multi-skin rig that draws none of the art the named skins carry,
   * and a `check` of it compares blank against blank and reads 0.0000. A name
   * the candidate does not declare is refused with the ones it does, and the
   * reference frames' own recorded skin is checked against this — see the
   * `referenceSkin` field of `CheckReport` for what an absent record means.
   */
  skin?: string;
  /**
   * Fit one framing per frame set, or one across every set compared.
   *
   * Defaults to `per-shot`. See `FramingScope` for what the choice costs and why
   * this is the default; it has no effect when only one set is compared, and none
   * when `viewport` pins the box (a pin is a claim about the candidate's own
   * coordinates, and those do not change between shots).
   */
  framing?: FramingScope;
  /**
   * Also measure the run through **this atlas's texels**, keeping the candidate's
   * own geometry, and attribute the difference — see `TextureFloor`.
   *
   * ⚠️ Not the same thing as pointing `atlasText` at another atlas, which loads
   * the skeleton against it and moves the geometry too (issue #199). Nothing about
   * the graded figures changes when this is set: the framing is decided, and every
   * existing measure taken, from the candidate's own atlas exactly as before, and
   * this adds a second render per compared frame beside them.
   */
  textureFrom?: { atlasText: string; atlasDir: string; label: string };
  /**
   * Keep the rasters behind the frames the report will list, for `--out` — see
   * `CheckPlates`. Nothing about the report changes when this is set: it is filled
   * in beside the comparison, from the plates the comparison was computed on.
   */
  plates?: CheckPlates;
  /**
   * The files `skeletonText` and `atlasText` were read from — what chooses the
   * candidate's poser, exactly as `render` chooses its own (`candidatePosers`,
   * issue #968): rigc's core when the `skeleton.model.json` beside the skeleton
   * records these skeleton bytes, spine-core otherwise. They must be the files
   * the texts came from; `cli.ts` reads both from them. Absent, the candidate
   * is posed through spine-core and the report says why.
   */
  candidatePaths?: { skeleton: string; atlas: string };
  /** `--poser`: force one implementation — see `candidatePosers`. `core` on an input that cannot carry it throws `PoserChoiceError`. */
  poser?: PoserName;
  /**
   * What builds the core poser — `candidatePosers`' own `make`. The suite's
   * `CH01` passes a planted copy, and nothing else passes any.
   */
  makeCorePoser?: MakeCorePoser;
}
