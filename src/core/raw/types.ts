import type { CoreSlotRow } from '../index.ts';
import type { ShownGeometry } from '../vertices.ts';

/** One bone, posed: the world transform and the runtime getters' four readings (the header's `bones`). */
export interface RawBone {
  name: string;
  parent: string | null;
  active: boolean;
  a: number;
  b: number;
  c: number;
  d: number;
  worldX: number;
  worldY: number;
  rotationX: number;
  rotationY: number;
  scaleX: number;
  scaleY: number;
}

/** One region or mesh drawn, in draw order (the header's `drawn`). */
export interface RawDrawn {
  slot: string;
  attachment: string;
  kind: 'region' | 'mesh';
  vertices: number[];
  /** Frozen, and the same array on every pose of the document view (issue #1530): `REGION_UVS` for a region, `meshArraysOf` for a mesh. */
  uvs: readonly number[];
  /** Frozen and identity-stable, as `uvs` is. */
  triangles: readonly number[];
  hull: number | null;
  sequenceIndex: number;
  colour: [number, number, number, number];
}

/** One clip polygon: `[slot, attachment, end, polygon]` as doubles. */
export type RawClip = [string, string, string | null, number[]];
/** One attachment drawn under a clip: `[slot, attachment, clipped, vertices, uvs, triangles]` as the clipper returns them. */
export type RawClipped = [string, string, 0 | 1, number[], number[], number[]];
/** One event fired: `[name, time, int, float, string]`. */
export type RawEvent = [string, number, number, number, string | null];

/**
 * Where a walk's physics is reset (the header's *One step*): `animation` —
 * the animation applied at 0 and the reset taken there (`src/render.ts`'s
 * frame 0); `setup` — the reset taken at the setup pose before the animation
 * is applied (`src/deformmeasure.ts`'s `poseAt`), pose 0 then the setup pose.
 */
export type RawReset = 'animation' | 'setup';

/** One pose — the setup's, or one step of an animation's walk. */
export interface RawPose {
  /** The track time (the running sum of the steps), 0 for the setup pose. */
  trackTime: number;
  /** The time the animation was applied at: the track time held at the duration. */
  animationTime: number;
  bones: RawBone[];
  slots: CoreSlotRow[];
  drawOrder: string[];
  drawn: RawDrawn[];
  clips: RawClip[];
  clipped: RawClipped[];
  events: RawEvent[];
  // --- #968 render: begin ---
  /**
   * What each slot shows, in draw order — the records `drawn` was posed from
   * (skin, placeholder, series frame, deform). `src/render_core.ts` resolves
   * each drawn attachment's atlas region and page UVs through it, with
   * `../uvs.ts`'s `drawnRegions` (issue #967's gated rule), rather than walking
   * which record a slot shows a second time.
   */
  shown: ShownGeometry[];
  // --- #968 render: end ---
}

/**
 * One bone as the scan reads it (issue #1179, the second part): the world
 * matrix and origin `RawBone` carries, and none of the readings it forms from
 * them. `A10_NO_NAN_AFTER_STEPPING` reads these six numbers and the name off a
 * bone, and nothing else (`firstNonFinite` in `src/nonfinite.ts`).
 */
export interface ScanBone {
  name: string;
  a: number;
  b: number;
  c: number;
  d: number;
  worldX: number;
  worldY: number;
}

/**
 * One pose as the scan reads it (issue #1179, the second part) — the scan's
 * walk (`scanWalkIn`, `scanSetupIn`): the time the animation was applied at,
 * and the bones, slot rows and drawn attachments computed exactly as a
 * `RawPose`'s are. Internal to A10's walk (`../walk.ts`); no exported pose type
 * changed for it.
 */
export interface ScanPose {
  animationTime: number;
  bones: ScanBone[];
  slots: CoreSlotRow[];
  drawn: ScanDrawn[];
}

/** One region or mesh drawn, as the scan reads it: its slot, its name and its world vertices, as `RawDrawn` carries them. */
export interface ScanDrawn {
  slot: string;
  attachment: string;
  vertices: number[];
}
