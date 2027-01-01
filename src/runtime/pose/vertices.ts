import {
  DRAW_MESH,
  DRAW_NONE,
  DRAW_REGION,
  W_A,
  W_B,
  W_C,
  W_D,
  W_X,
  W_Y,
  WORLDS,
  type RuntimeModel,
} from '../model.ts';

export function computeVertices(
  m: RuntimeModel,
  W: Float64Array,
  out: Float64Array,
  shown: Int32Array,
  deform: Float64Array,
  deformed: Uint8Array,
): void {
  const deformAfterWeights = m.deformAfterWeights;
  const attachments = m.attachments;
  for (let s = 0; s < shown.length; s++) {
    const index = shown[s];
    if (index < 0) continue;
    const at = attachments[index];
    if (at.draw === DRAW_NONE) continue;
    const hasDeform = deformed[index] !== 0;
    let o = at.offset;
    if (at.draw === DRAW_REGION || at.draw === DRAW_MESH) {
      const b = at.bone * WORLDS;
      const a = W[b + W_A];
      const bb = W[b + W_B];
      const c = W[b + W_C];
      const d = W[b + W_D];
      const wx = W[b + W_X];
      const wy = W[b + W_Y];
      const meshDeformed = hasDeform && at.draw === DRAW_MESH;
      const local = meshDeformed ? deform : at.local;
      const lo = meshDeformed ? at.deformOffset : 0;
      if (at.draw === DRAW_REGION) {
        for (let q = 0; q < 8; q += 2) {
          const lx = local[q];
          const ly = local[q + 1];
          out[o++] = a * lx + bb * ly + wx;
          out[o++] = c * lx + d * ly + wy;
        }
      } else {
        for (let q = 0; q < at.count; q += 2) {
          const x = local[lo + q];
          const y = local[lo + q + 1];
          out[o++] = x * a + y * bb + wx;
          out[o++] = x * c + y * d + wy;
        }
      }
      continue;
    }
    // Weighted: per vertex, the sum over its bindings in order.
    const counts = at.bindingCounts;
    const bones = at.bindingBones;
    const xs = at.bindingX;
    const ys = at.bindingY;
    const weights = at.bindingWeights;
    if (!hasDeform) {
      let n = 0;
      for (let v = 0; v < counts.length; v++) {
        let wx = 0;
        let wy = 0;
        const end = n + counts[v];
        for (; n < end; n++) {
          const b = bones[n] * WORLDS;
          const weight = weights[n];
          const x = xs[n];
          const y = ys[n];
          wx += (x * W[b + W_A] + y * W[b + W_B] + W[b + W_X]) * weight;
          wy += (x * W[b + W_C] + y * W[b + W_D] + W[b + W_Y]) * weight;
        }
        out[o++] = wx;
        out[o++] = wy;
      }
      continue;
    }
    const deformOffset = at.deformOffset;
    let n = 0;
    for (let v = 0; v < counts.length; v++) {
      let wx = 0;
      let wy = 0;
      const end = n + counts[v];
      for (; n < end; n++) {
        const b = bones[n] * WORLDS;
        const weight = weights[n];
        // Each deform pair belongs to an influence. Normally it offsets the local coordinates.
        const dx = deform[deformOffset + n * 2];
        const dy = deform[deformOffset + n * 2 + 1];
        if (deformAfterWeights) {
          wx += (xs[n] * W[b + W_A] + ys[n] * W[b + W_B] + W[b + W_X]) * weight + dx;
          wy += (xs[n] * W[b + W_C] + ys[n] * W[b + W_D] + W[b + W_Y]) * weight + dy;
          continue;
        }
        const x = xs[n] + dx;
        const y = ys[n] + dy;
        wx += (x * W[b + W_A] + y * W[b + W_B] + W[b + W_X]) * weight;
        wy += (x * W[b + W_C] + y * W[b + W_D] + W[b + W_Y]) * weight;
      }
      out[o++] = wx;
      out[o++] = wy;
    }
  }
}
