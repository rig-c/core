import { RUNTIME_PI } from '../../core/world.ts';
import {
  PATH_ROTATE_CHAIN, PATH_ROTATE_CHAIN_SCALE, PATH_ROTATE_TANGENT,
  PATH_SPACING_LENGTH, PATH_SPACING_PERCENT, PATH_SPACING_PROPORTIONAL,
  RAD, W_A, W_B, W_C, W_D, W_X, W_Y, WORLDS, type RuntimeModel, type RuntimePath,
} from '../model.ts';
import { positionsOfPath } from './path.ts';

const TWO_PI = 2 * RUNTIME_PI;
const PATH_EPSILON = 0.00001;

/** Per-pose buffers shared by spacing, path sampling and bone placement. */
export interface PathScratch {
  readonly spaces: Float64Array;
  readonly lengths: Float64Array;
  readonly positions: Float64Array;
  readonly worldPoints: Float64Array;
  readonly chain: Float64Array;
  readonly curveEnds: Float64Array;
  readonly segmentEnds: Float64Array;
}

/** A path constraint (`solvePath` in `src/core/constraints_path.ts`), every buffer overwritten in place. */
export function solvePath(
  model: RuntimeModel, c: RuntimePath, k: number, W: Float64Array, pathValues: Float64Array, pathSlotSign: Int8Array,
  scratch: PathScratch, deform: Float64Array, deformed: Uint8Array, changed: Int32Array, inWorld: Int32Array,
): number {
  if (c.attachment < 0 || model.omitPath) return 0;
  const o5 = k * 5;
  const position = pathValues[o5];
  const spacing = pathValues[o5 + 1];
  const mixRotate = pathValues[o5 + 2];
  const mixX = pathValues[o5 + 3];
  const mixY = pathValues[o5 + 4];
  if (mixRotate === 0 && mixX === 0 && mixY === 0) return 0;
  const wantsTangent = c.rotateMode === PATH_ROTATE_TANGENT;
  const scale = c.rotateMode === PATH_ROTATE_CHAIN_SCALE;
  const bones = c.bones;
  const boneCount = bones.length;
  const spaceCount = wantsTangent ? boneCount : boneCount + 1;
  const spaces = scratch.spaces;
  const lengths = scratch.lengths;
  const modelLengths = model.lengths;
  spaces[0] = 0;
  if (c.spacingMode === PATH_SPACING_PERCENT) {
    if (scale) {
      for (let i = 0; i < spaceCount - 1; i++) {
        const bi = bones[i];
        const boneLength = modelLengths[bi];
        const w = bi * WORLDS;
        const x = boneLength * W[w + W_A];
        const y = boneLength * W[w + W_C];
        lengths[i] = Math.sqrt(x * x + y * y);
      }
    }
    for (let i = 1; i < spaceCount; i++) spaces[i] = spacing;
  } else if (c.spacingMode === PATH_SPACING_PROPORTIONAL) {
    let sum = 0;
    for (let i = 0, n = spaceCount - 1; i < n; ) {
      const bi = bones[i];
      const boneLength = modelLengths[bi];
      if (boneLength < PATH_EPSILON) {
        if (scale) lengths[i] = 0;
        spaces[++i] = spacing;
      } else {
        const w = bi * WORLDS;
        const x = boneLength * W[w + W_A];
        const y = boneLength * W[w + W_C];
        const length = Math.sqrt(x * x + y * y);
        if (scale) lengths[i] = length;
        spaces[++i] = length;
        sum += length;
      }
    }
    if (sum > 0) {
      sum = (spaceCount / sum) * spacing;
      for (let i = 1; i < spaceCount; i++) spaces[i] *= sum;
    }
  } else {
    const addsLength = c.spacingMode === PATH_SPACING_LENGTH;
    for (let i = 0, n = spaceCount - 1; i < n; ) {
      const bi = bones[i];
      const boneLength = modelLengths[bi];
      if (boneLength < PATH_EPSILON) {
        if (scale) lengths[i] = 0;
        spaces[++i] = spacing;
      } else {
        const w = bi * WORLDS;
        const x = boneLength * W[w + W_A];
        const y = boneLength * W[w + W_C];
        const length = Math.sqrt(x * x + y * y);
        if (scale) lengths[i] = length;
        spaces[++i] = ((addsLength ? Math.max(0, boneLength + spacing) : spacing) * length) / boneLength;
      }
    }
  }
  computePathWorld(model, c, W, scratch.worldPoints, deform, deformed[c.attachment] !== 0);
  positionsOfPath(
    c, position, spaceCount, wantsTangent, scratch.worldPoints, spaces,
    scratch.positions, scratch.chain, scratch.curveEnds, scratch.segmentEnds,
  );
  const positions = scratch.positions;
  let atX = positions[0];
  let atY = positions[1];
  let offsetRotation = c.offsetRotation;
  let fromTip: boolean;
  if (offsetRotation === 0) fromTip = c.rotateMode === PATH_ROTATE_CHAIN;
  else {
    fromTip = false;
    let positive: boolean;
    if (c.slotEventAt === k && !c.slotEventAfter) {
      const sb = c.slotBone * WORLDS;
      positive = W[sb + W_A] * W[sb + W_D] - W[sb + W_B] * W[sb + W_C] > 0;
    } else {
      positive = c.slotEventAt >= 0 && pathSlotSign[k] > 0;
    }
    offsetRotation *= positive ? RAD : -RAD;
  }
  for (let i = 0, p = 3; i < boneCount; i++, p += 3) {
    const bi = bones[i];
    const o = bi * WORLDS;
    let wa = W[o + W_A];
    let wb = W[o + W_B];
    let wc = W[o + W_C];
    let wd = W[o + W_D];
    const wx = W[o + W_X] + (atX - W[o + W_X]) * mixX;
    const wy = W[o + W_Y] + (atY - W[o + W_Y]) * mixY;
    const x = positions[p];
    const y = positions[p + 1];
    const dx = x - atX;
    const dy = y - atY;
    if (scale) {
      const length = lengths[i];
      if (length >= PATH_EPSILON) {
        const s = (Math.sqrt(dx * dx + dy * dy) / length - 1) * mixRotate + 1;
        wa *= s;
        wc *= s;
      }
    }
    atX = x;
    atY = y;
    if (mixRotate > 0) {
      const a = wa;
      const bb = wb;
      const cc = wc;
      const d = wd;
      let r: number;
      if (wantsTangent) r = positions[p - 1];
      else if (spaces[i + 1] === 0) r = positions[p + 2];
      else r = Math.atan2(dy, dx);
      r -= Math.atan2(cc, a);
      if (fromTip) {
        const cos = Math.cos(r);
        const sin = Math.sin(r);
        const length = modelLengths[bi];
        atX += (length * (cos * a - sin * cc) - dx) * mixRotate;
        atY += (length * (sin * a + cos * cc) - dy) * mixRotate;
      } else r += offsetRotation;
      if (r > RUNTIME_PI) r -= TWO_PI;
      else if (r < -RUNTIME_PI) r += TWO_PI;
      r *= mixRotate;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      wa = cos * a - sin * cc;
      wb = cos * bb - sin * d;
      wc = sin * a + cos * cc;
      wd = sin * bb + cos * d;
    }
    W[o + W_A] = wa;
    W[o + W_B] = wb;
    W[o + W_C] = wc;
    W[o + W_D] = wd;
    W[o + W_X] = wx;
    W[o + W_Y] = wy;
    changed[i] = bi;
    inWorld[i] = bi;
  }
  return boneCount;
}

function computePathWorld(
  model: RuntimeModel, c: RuntimePath, W: Float64Array, pts: Float64Array, deform: Float64Array, deformed: boolean,
): void {
  const at = model.attachments[c.attachment];
  if (at.bindingCounts.length === 0) {
    const b = c.slotBone * WORLDS;
    const a = W[b + W_A];
    const bb = W[b + W_B];
    const cc = W[b + W_C];
    const d = W[b + W_D];
    const wx = W[b + W_X];
    const wy = W[b + W_Y];
    const local = deformed ? deform : at.local;
    const lo = deformed ? at.deformOffset : 0;
    for (let q = 0; q < c.pathVertices; q += 2) {
      const x = local[lo + q];
      const y = local[lo + q + 1];
      pts[q] = x * a + y * bb + wx;
      pts[q + 1] = x * cc + y * d + wy;
    }
    return;
  }
  const counts = at.bindingCounts;
  const bones = at.bindingBones;
  const xs = at.bindingX;
  const ys = at.bindingY;
  const weights = at.bindingWeights;
  let n = 0;
  let o = 0;
  for (let v = 0; v < counts.length; v++) {
    let wx = 0;
    let wy = 0;
    const end = n + counts[v];
    for (; n < end; n++) {
      const b = bones[n] * WORLDS;
      const weight = weights[n];
      const x = deformed ? xs[n] + deform[at.deformOffset + n * 2] : xs[n];
      const y = deformed ? ys[n] + deform[at.deformOffset + n * 2 + 1] : ys[n];
      wx += (x * W[b + W_A] + y * W[b + W_B] + W[b + W_X]) * weight;
      wy += (x * W[b + W_C] + y * W[b + W_D] + W[b + W_Y]) * weight;
    }
    pts[o++] = wx;
    pts[o++] = wy;
  }
}
