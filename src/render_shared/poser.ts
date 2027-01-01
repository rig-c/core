import type { EnvironmentChange } from '../environment.ts';
import type { SpineSkeletonData } from '../spine_side.ts';
import type { AttachmentPose, BoneSnapshot, ChannelValue, Piece, PoseOptions, SlotSubset } from './pose.ts';

/** A skeleton spine-core parsed — opaque here (`SpineSkeletonData`); `./render.ts` reads it as the runtime's `SkeletonData`. */
export type SkeletonData = SpineSkeletonData;

/** What a sampler hands a posed frame's draw walk — `PoseOptions` with the subset already resolved. */
export interface DrawOptions {
  /** Texture-scale only: atlas identity and stored texture size on whole regions. */
  regionInfo?: boolean;
  /** The slots drawn, resolved against the posed skeleton (`slotSubsetOf`); `undefined` draws every slot. */
  subset: SlotSubset | undefined;
  /** Every attachment whole, no clip applied — the framing box's reading. */
  unclipped: boolean;
  /** Also record each piece's original-art UVs — see `PieceTexture`. */
  texture: boolean;
}

/**
 * One posed moment, readable only while the `Poser` call that produced it is
 * running: an implementation may step one skeleton in place, so a reader takes
 * what it needs before the next frame is posed.
 */
export interface Posed {
  /** Optional channel read, on the very pose drawn; no extra stepping. */
  channels?(): ChannelValue[];
  /** The drawables in draw order — see `piecesOf` for the walk and the clip. */
  pieces(draw: DrawOptions): Piece[];
  /** Every bone's world transform, in the skeleton's declaration order. */
  bones(): BoneSnapshot[];
  /** Every slot's region or mesh attachment, whole, in draw order; identity=true retains the original source in an out-of-JSON registry for --extremes. */
  attachments(identity?: boolean): AttachmentPose[];
  /**
   * The physics constraints the step that posed this moment stepped, by name in
   * code-unit order (issue #1467). A constraint is stepped when, after a step
   * that moved the skeleton's clock, its own clock reads the skeleton's: the
   * physics update sets it there, and every way of not running — inactive, a
   * mix of 0, the step skipped — leaves it behind. Read off the posed state on
   * both posers, never off which call was made, so a step removed reads 0. The
   * setup pose and a reset pose, where the clock has not moved, step none.
   */
  physics(): string[];
}

/**
 * The posing seam: one skeleton, posed on demand.
 *
 * Named for what it does rather than for the runtime behind it, because the
 * point of the name is that there are two: `spinePoser` today, the core's at
 * #968. Every sampler, the framing, the geometry export and the non-finite
 * sentence take one (or a `SkeletonData`, which they wrap in `spinePoser`).
 */
export interface Poser {
  /** Every animation, in declaration order, with its duration in seconds. */
  readonly animations: ReadonlyArray<{ name: string; duration: number }>;
  /** Every bone in declaration order, and its parent's name. */
  readonly bones: ReadonlyArray<{ name: string; parent: string | null }>;
  /** Every slot in declaration order, and the bone it hangs from. */
  readonly slots: ReadonlyArray<{ name: string; bone: string }>;
  /** `slotSubsetOf` against this skeleton posed under `skin` — refused by `SlotSubsetError`. */
  subset(opts: Pick<PoseOptions, 'slots' | 'hidden'> | undefined, skin: string | undefined): SlotSubset | undefined;
  /** The setup pose under `skin` (absent: no skin set at all). */
  setup(skin: string | undefined, channels?: boolean, physicsMode?: 'off'): Posed;
  /**
   * Animation `name` under `skin`, not looping: `visit(i, posed)` for every
   * `i` from 0 to `count`, the pose at `i/fps`. The caller has checked `name`.
   * `environment(i)`, when given, is the change to the world the physics
   * answers set before the step that poses frame `i` (issue #1416).
   * Optional `times` replaces the uniform grid with increasing absolute times
   * starting at 0 (count = times.length - 1), stepped by adjacent differences.
   * Used by texture-scale to include key times, and by a pre-roll to land on
   * the wrap (`prerollTimes`); ordinary renders are unchanged.
   * `loop` (issue #1684, `render --preroll`) sets the track looping — the
   * animation time the track time wrapped by the duration, the physics carried
   * across every wrap, as a player's looping track carries it; absent, the
   * track holds at its duration as it always did.
   * `clockSteps` (issue #1687, `render --preroll`), beside `times`, is what
   * each step moves the physics clock by before the lead: step `i` (from 1)
   * moves it by `physicsClockStep(clockSteps[i - 1])` in place of
   * `physicsClockStep(times[i] - times[i - 1])`, while the track time still
   * follows `times` (`prerollTimes` says why the two part). Absent, every
   * step moves the physics clock by its own length, as it always did.
   */
  animation(name: string, skin: string | undefined, fps: number, count: number, visit: (index: number, posed: Posed) => void, environment?: (index: number) => EnvironmentChange | undefined, channels?: boolean, times?: readonly number[], loop?: boolean, clockSteps?: readonly number[], physicsMode?: 'off'): void;
  /** The rest table for the (slot, attachment) pairs `shown` holds — see `AttachmentRest`. */
  rest(skin: string | undefined, shown: readonly AttachmentPose[][]): AttachmentRest[];
}

/**
 * What every sampler takes: a poser, or spine-core's parsed skeleton, which is
 * posed through `spinePoser` — the seam's (`./render.ts` declares the same
 * union over the runtime's own `SkeletonData`).
 */
export type PoseSource = Poser | SkeletonData;

/**
 * One attachment's rest geometry and its topology — the half of a stretch ratio
 * no frame carries.
 *
 * ⭐ **Rest is the setup pose's bones with no deform**, taken for every
 * attachment any frame of the file shows — including one the setup pose does not
 * show, which a slot only swaps to later. For an attachment the setup pose does
 * show, these vertices are the `setup` entry's own, bit for bit: both come off
 * one skeleton posed by `setupPosed`.
 */
export interface AttachmentRest {
  slot: string;
  attachment: string;
  kind: 'region' | 'mesh';
  vertices: number[];
  /** Vertex index triplets. A region's are the runtime's own `0 1 2 2 3 0`. */
  triangles: number[];
  /** A mesh's hull vertex count — the first `hull` vertices, as the format's `hull` field counts them. */
  hull?: number;
  /** A mesh's `uvs`, `u, v` per vertex over the untrimmed drawing, y down — the attachment's own, not a page's. */
  uvs?: number[];
}

/**
 * Which bones a skin leaves unposed, and which skins there are — the rig
 * structure the unframeable sentence names a skin from (issue #997). Not a
 * poser's: the `Poser` seam carries no skin roster, and both posers pose the one
 * Spine file this is read from (the core's document is bound to it by hash).
 * Two readings stand behind it — the runtime's (`skinRosterOf`) and the model
 * document's (`coreSkinRoster` in `./render_core.ts`, issue #1014), measured
 * to name the same bones under every skin — and `PoserChoice.rosterOf` hands
 * each poser its own.
 */
export interface SkinRoster {
  /** Every skin, in declaration order. */
  readonly skins: readonly string[];
  /** The bones left unposed under `skin` (absent: no skin set) — inactive, or below an inactive bone. */
  unposedUnder(skin: string | undefined): Set<string>;
}
