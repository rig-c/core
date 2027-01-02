import type { Plate } from '../../tools/plate.ts';
import { errBilinear, errNearest, type Level, type Samples } from '../pose.ts';
import { type AttachmentGeometry, type BoneSetup, childPlace } from './geometry.ts';
import type { PartState } from './parts.ts';
import { type BonePlace, DEG } from './similarity.ts';

export type ScoredLink = NonNullable<PartState['link']> & { residual: number };

type StretchBounds = { min: number; max: number };

/** The same coarse sweep seeds both the unmasked relocation and the masked fit. */
export interface Sweep {
  min: number;
  max: number;
  wraps: boolean;
  stepCeiling: number;
  seeds(bounds: StretchBounds, score: (hingeDeg: number, stretch: number) => number): ScoredLink[];
}

/** One part, ready to be scored: its art, its samples and the frozen visible set. */
export interface Target {
  geometry: AttachmentGeometry;
  plate: Plate;
  samples: Samples;
  flags: Uint8Array;
  /** Sampled visible weight — the denominator, and a constant by construction. */
  weight: number;
}

/**
 * The objective for one bone, over every part that hangs off it.
 *
 * ⭐ The degree of freedom belongs to the BONE, not to the part, so a bone
 * carrying four slots — a head with its eye, its mouth and its goggles — is fitted
 * once against all four rather than four times against one each. The parts are
 * pooled by their visible weight, which is the honest weighting: a bone whose head
 * is most of the way visible and whose eye is a sliver is mostly told by the head.
 */
function boneResidual(bp: BonePlace, targets: Target[], level: Level, plate: Plate, smooth: boolean): number {
  let acc = 0;
  let denom = 0;
  const bpCos = Math.cos(bp.rotDeg * DEG);
  const bpSin = Math.sin(bp.rotDeg * DEG);
  for (const target of targets) {
    if (target.weight <= 0) continue;
    const s = target.samples;
    const g = target.geometry;
    const sv = -g.y;
    const cx = bp.x + bp.unit * (bpCos * g.x - bpSin * sv);
    const cy = bp.y + bp.unit * (bpSin * g.x + bpCos * sv);
    const rotDeg = bp.rotDeg - g.rotation;
    const scale = (bp.unit * g.scaleX * g.width) / target.plate.width;
    const cos = Math.cos(rotDeg * DEG) * scale;
    const sin = Math.sin(rotDeg * DEG) * scale;
    for (let i = 0; i < s.count; i++) {
      if (target.flags[i] === 0) continue;
      const fx = cx + s.u[i] * cos - s.v[i] * sin;
      const fy = cy + s.u[i] * sin + s.v[i] * cos;
      acc +=
        s.w[i] *
        (smooth
          ? errBilinear(level, plate, fx, fy, s.r[i], s.g[i], s.b[i])
          : errNearest(level, fx, fy, s.r[i], s.g[i], s.b[i]));
    }
    denom += target.weight;
  }
  return denom > 0 ? acc / denom : 1;
}

/**
 * Pattern search on the residual degrees of freedom: probe, take the best
 * improvement, halve the steps when none of them improves.
 *
 * The sweep has already done the part a local method cannot — with one degree of
 * freedom, "find the right basin" is an exhaustive scan of a line, which is why
 * this file can afford the whole turn as its default window.
 */
function polishHinge(
  start: ScoredLink,
  targets: Target[],
  level: Level,
  plate: Plate,
  parent: BonePlace,
  bone: BoneSetup,
  stretchBounds: { min: number; max: number },
  /**
   * The hinge window the report declares.
   *
   * ⚠️ Clamped here for the same reason `pose`'s polish clamps its scale: a
   * refinement free to walk outside the window would report an answer nobody
   * searched, and the window is a reported field a caller is entitled to read as
   * a promise. A full turn contains every angle, so it is left unclamped and the
   * hinge may wrap.
   */
  hingeBounds: Sweep,
): ScoredLink {
  const at = (hingeDeg: number, stretch: number): number =>
    boneResidual(childPlace(parent, bone, hingeDeg, stretch), targets, level, plate, true);
  const clamp = (v: number): number => Math.min(stretchBounds.max, Math.max(stretchBounds.min, v));
  const hold = (v: number): number =>
    hingeBounds.wraps ? v : Math.min(hingeBounds.max, Math.max(hingeBounds.min, v));
  let cur: ScoredLink = { ...start, residual: at(start.hingeDeg, start.stretch) };
  let dh = hingeBounds.stepCeiling;
  let ds = stretchBounds.max > stretchBounds.min ? 0.04 : 0;
  for (let guard = 0; guard < 200; guard++) {
    if (dh <= 0.02 && ds <= 0.002) break;
    let best = cur;
    const probe = (hingeDeg: number, stretch: number): void => {
      if (hingeDeg === cur.hingeDeg && stretch === cur.stretch) return;
      const residual = at(hingeDeg, stretch);
      if (residual < best.residual) best = { hingeDeg, stretch, residual };
    };
    if (dh > 0.02) {
      probe(hold(cur.hingeDeg + dh), cur.stretch);
      probe(hold(cur.hingeDeg - dh), cur.stretch);
    }
    if (ds > 0.002) {
      probe(cur.hingeDeg, clamp(cur.stretch * (1 + ds)));
      probe(cur.hingeDeg, clamp(cur.stretch * (1 - ds)));
    }
    if (best === cur) {
      dh /= 2;
      ds /= 2;
      continue;
    }
    cur = best;
  }
  return cur;
}

export function searchOver(
  targets: Target[], level: Level, plate: Plate, parent: BonePlace, bone: BoneSetup,
  stretchBounds: StretchBounds, sweep: Sweep,
): ScoredLink[] {
  const seeds = sweep.seeds(stretchBounds, (hingeDeg, stretch) =>
    boneResidual(childPlace(parent, bone, hingeDeg, stretch), targets, level, plate, false),
  );
  return seeds
    .map((seed) => polishHinge(seed, targets, level, plate, parent, bone, stretchBounds, sweep))
    .sort((a, b) => a.residual - b.residual);
}
