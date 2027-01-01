import type { EnvironmentStep } from '../../environment.ts';

/** Options for `piecesOf` and the samplers that call it. */
export interface PoseOptions {
  /** Suppress every physics constraint after animation application. */
  physicsMode?: 'off';
  /** Also read local bone/deform channels and mapped slider times, and retain original attachment source identity outside JSON, for --extremes. */
  channels?: boolean;
  /** Also record each piece's original-art UVs — see `PieceTexture`. */
  texture?: boolean;
  /**
   * Also record every bone's world transform — see `BoneSnapshot` and
   * `Frame.bones`. Off by default: nothing that draws needs it, and the
   * one instrument that does (`bonedist.ts`) needs it on every frame.
   */
  bones?: boolean;
  /**
   * Also record every slot's attachment geometry, whole — see `AttachmentPose`
   * and `Frame.attachments` (issue #864). Off by default for `bones`' reason:
   * nothing that draws reads it, and `render --geometry` is the one caller.
   *
   * ⭐ **It is not filtered by `slots`/`hidden` and not cut by a clip.** Those
   * are statements about which pixels are drawn; the geometry is a statement
   * about where the pose put each attachment, and it is the same pose whatever
   * a picture of it leaves out.
   */
  geometry?: boolean;
  /**
   * Pose under this skin, by the name the skeleton declares for it.
   *
   * ⭐ Absent means **no skin is set at all**, which is spine-core's own initial
   * state (`Skeleton.skin` is null) and resolves every slot through
   * `SkeletonData.defaultSkin` alone. That is not the same claim as "the default
   * skin was chosen": it is the absence of a choice, and the two are spelled
   * differently everywhere this travels — the frames sidecar omits the field
   * rather than writing `"default"` into it (issue #571).
   *
   * ⚠️ Read by the SAMPLERS, never by `piecesOf`, which is handed a skeleton
   * somebody else already posed; handing it one is refused by name rather than
   * ignored, because a skin quietly dropped here is exactly the silence this
   * whole flag exists to remove.
   */
  skin?: string;
  /**
   * Draw only these slots, by name (issue #835). `hidden` is the same statement
   * the other way round, and the two together are refused.
   *
   * ⭐ **It is a filter on what is DRAWN, never on what is framed.**
   * `framingViewport` takes both off before it samples, so a frame with `head`
   * hidden sits on exactly the pixel grid of the frame with it and the two
   * overlay — which is the whole use of the picture: *which part is this pixel*
   * is answered by the difference between two frames of one grid, and a subset
   * re-framed to its own extent would have no second frame to differ from.
   *
   * ⚠️ Applied in `piecesOf`, where the pieces are collected, and resolved there
   * against the posed skeleton's own slots and skin — see `slotSubsetOf` — so a
   * name that draws nothing is refused by name rather than quietly matching no
   * piece.
   */
  slots?: string[];
  /** Draw every slot but these — see `slots`. */
  hidden?: string[];
  /**
   * Pose every attachment whole, with no clipping attachment applied — set by
   * `framingViewport` and by nothing that draws.
   *
   * ⭐ **The framing box counts what a clip removes**, for the reason it counts
   * what `--slot`/`--hide` leave out: the box is a property of the shot, and a
   * clip is a statement about which pixels of it are drawn. Framed on the
   * clipped geometry, a rig's viewport would move the moment a clip is added or
   * keyed, and every frame set already on disk for it — `frames.json`'s world
   * box, the grid `check` compares on — would stop describing the frames a
   * second render writes.
   */
  unclipped?: boolean;
  /**
   * The world the physics answers, in time — `render --environment` (issue
   * #1416, `./environment.ts`): each step's change set before the step that
   * poses the first frame at or after its `t`, on the sampler's own frame grid,
   * on whichever poser draws. Absent, nothing is set and every pose is the one
   * it always was.
   *
   * ⭐ **It is part of the shot, so the framing reads it.** Unlike `slots` and
   * `hidden`, which say which pixels are drawn of one pose, an environment
   * changes the pose — a gust can carry a coat past the box a still rig fills —
   * so `framingViewport` keeps it and the box holds what the frames draw.
   */
  environment?: readonly EnvironmentStep[];
  /** Also record the physics constraints the step that posed each frame stepped — see `Frame.physics` (issue #1467). */
  physics?: boolean;
  /**
   * Whole loops walked before the loop recorded — `render --preroll` (issue
   * #1684): the track set looping, walked and drawn by no frame up to track
   * time `preroll · duration` (`prerollTimes`), then the `count + 1` frames of
   * the next loop, frame `i` the pose at track time `preroll · duration + i /
   * fps` — animation time `i / fps` — filed under index `i` and time `i / fps`.
   * The physics is carried across every wrap, as
   * a player's looping track carries it, so a spring that converges is warm
   * on the first frame recorded. Absent, the track holds at its duration and
   * every pose is the one it always was. A whole number at or above 1; not
   * with `environment`, whose clock under a pre-roll nothing settles.
   *
   * ⭐ **It is part of the shot, so the framing reads it**, for `environment`'s
   * reason: a spring warmed from rest swings differently from one released
   * from it, and the box holds what the frames draw.
   */
  preroll?: number;
}

/**
 * A slot subset resolved against a skeleton: which half was asked for, and the
 * names in the skeleton's **draw order** rather than the order they were typed.
 *
 * Draw order because the names are a set and the sidecar records them: `--hide
 * b,a` and `--hide a,b` are one picture, and a sidecar whose bytes depended on
 * the spelling would make two identical frame sets differ.
 */
export interface SlotSubset {
  mode: 'slots' | 'hidden';
  names: string[];
}
