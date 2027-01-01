import {
  PATH_POSITION_PERCENT,
  PATH_SPACING_PERCENT,
  PATH_SPACING_PROPORTIONAL,
  type RuntimePath,
} from '../model.ts';

/** Sample world points into out using the pose's preallocated scratch buffers. */
export function positionsOfPath(
  c: RuntimePath, position: number, spaceCount: number, wantsTangent: boolean,
  pts: Float64Array, spaces: Float64Array, out: Float64Array,
  chain: Float64Array, curveEnds: Float64Array, segmentEnds: Float64Array,
): void {
  const vc = c.pathVertices;
  const n = vc / 2;
  const outLen = spaceCount * 3 + 2;
  for (let i = 0; i < outLen; i++) out[i] = 0;
  const closed = c.closed;
  if (!c.constantSpeed) {
    const lengths = c.lengths;
    const curveCount = n / 3 - (closed ? 1 : 2);
    const total = lengths[curveCount];
    if (c.positionMode === PATH_POSITION_PERCENT) position *= total;
    const spaceScale = c.spacingMode === PATH_SPACING_PERCENT ? total : c.spacingMode === PATH_SPACING_PROPORTIONAL ? total / spaceCount : 1;
    let curve = 0;
    let previousWrappedPosition = 0;
    for (let i = 0, o = 0; i < spaceCount; i++, o += 3) {
      const space = spaces[i] * spaceScale;
      position += space;
      let p = position;
      if (closed) {
        p %= total;
        if (p < 0) p += total;
        // Every earlier curve end was below the previous wrapped position.
        if (!(p >= previousWrappedPosition)) curve = 0;
        previousWrappedPosition = p;
      } else if (p < 0) {
        onLineBefore(p, pts[2], pts[3], pts[4], pts[5], out, o);
        continue;
      } else if (p > total) {
        const m0 = 2 * (n - 3);
        const m1 = 2 * (n - 2);
        onLinePast(p - total, pts[m0], pts[m0 + 1], pts[m1], pts[m1 + 1], out, o);
        continue;
      }
      for (;; curve++) {
        const length = lengths[curve];
        if (p > length) continue;
        if (curve === 0) p /= length;
        else {
          const prev = lengths[curve - 1];
          p = (p - prev) / (length - prev);
        }
        break;
      }
      const kk = 3 * curve + 1;
      const i0 = (kk % n) * 2;
      const i1 = ((kk + 1) % n) * 2;
      const i2 = ((kk + 2) % n) * 2;
      const i3 = ((kk + 3) % n) * 2;
      onCurve(p, pts[i0], pts[i0 + 1], pts[i1], pts[i1 + 1], pts[i2], pts[i2 + 1], pts[i3], pts[i3 + 1], out, o, wantsTangent || (i > 0 && space === 0));
    }
    return;
  }
  let chainLen = 0;
  if (closed) {
    for (let q = 2; q < vc; q++) chain[chainLen++] = pts[q];
    chain[chainLen++] = pts[0];
    chain[chainLen++] = pts[1];
    chain[chainLen++] = pts[2];
    chain[chainLen++] = pts[3];
  } else {
    for (let q = 2; q < vc - 2; q++) chain[chainLen++] = pts[q];
  }
  const curveCount = closed ? n / 3 : n / 3 - 1;
  let total = 0;
  let cx0 = chain[0];
  let cy0 = chain[1];
  for (let i = 0, w = 2; i < curveCount; i++, w += 6) {
    const cx1 = chain[w];
    const cy1 = chain[w + 1];
    const cx2 = chain[w + 2];
    const cy2 = chain[w + 3];
    const x2 = chain[w + 4];
    const y2 = chain[w + 5];
    const h2x = (cx0 - cx1 * 2 + cx2) * 0.1875;
    const h2y = (cy0 - cy1 * 2 + cy2) * 0.1875;
    const d3x = ((cx1 - cx2) * 3 - cx0 + x2) * 0.09375;
    const d3y = ((cy1 - cy2) * 3 - cy0 + y2) * 0.09375;
    let d2x = h2x * 2 + d3x;
    let d2y = h2y * 2 + d3y;
    let d1x = (cx1 - cx0) * 0.75 + h2x + d3x * 0.16666667;
    let d1y = (cy1 - cy0) * 0.75 + h2y + d3y * 0.16666667;
    total += Math.sqrt(d1x * d1x + d1y * d1y);
    d1x += d2x;
    d1y += d2y;
    d2x += d3x;
    d2y += d3y;
    total += Math.sqrt(d1x * d1x + d1y * d1y);
    d1x += d2x;
    d1y += d2y;
    total += Math.sqrt(d1x * d1x + d1y * d1y);
    d1x += d2x + d3x;
    d1y += d2y + d3y;
    total += Math.sqrt(d1x * d1x + d1y * d1y);
    curveEnds[i] = total;
    cx0 = x2;
    cy0 = y2;
  }
  const pathTotal = curveCount > 0 ? curveEnds[curveCount - 1] : 0;
  if (c.positionMode === PATH_POSITION_PERCENT) position *= pathTotal;
  const spaceScale = c.spacingMode === PATH_SPACING_PERCENT ? pathTotal : c.spacingMode === PATH_SPACING_PROPORTIONAL ? pathTotal / spaceCount : 1;
  for (let s = 0; s < 10; s++) segmentEnds[s] = 0;
  let curveTotal = 0;
  let lastCurve = -1;
  let previousWrappedPosition = 0;
  let x1 = 0, y1 = 0, cx1 = 0, cy1 = 0, cx2 = 0, cy2 = 0, x2 = 0, y2 = 0;
  for (let i = 0, o = 0, curve = 0, segment = 0; i < spaceCount; i++, o += 3) {
    const space = spaces[i] * spaceScale;
    position += space;
    let p = position;
    if (closed) {
      p %= pathTotal;
      if (p < 0) p += pathTotal;
      // Every earlier curve end was below the previous wrapped position.
      if (!(p >= previousWrappedPosition)) curve = 0;
      previousWrappedPosition = p;
      segment = 0;
    } else if (p < 0) {
      onLineBefore(p, chain[0], chain[1], chain[2], chain[3], out, o);
      continue;
    } else if (p > pathTotal) {
      onLinePast(p - pathTotal, chain[chainLen - 4], chain[chainLen - 3], chain[chainLen - 2], chain[chainLen - 1], out, o);
      continue;
    }
    for (;; curve++) {
      const length = curveEnds[curve];
      if (p > length) continue;
      if (curve === 0) p /= length;
      else {
        const prev = curveEnds[curve - 1];
        p = (p - prev) / (length - prev);
      }
      break;
    }
    if (curve !== lastCurve) {
      lastCurve = curve;
      const ii = curve * 6;
      x1 = chain[ii];
      y1 = chain[ii + 1];
      cx1 = chain[ii + 2];
      cy1 = chain[ii + 3];
      cx2 = chain[ii + 4];
      cy2 = chain[ii + 5];
      x2 = chain[ii + 6];
      y2 = chain[ii + 7];
      const h2x = (x1 - cx1 * 2 + cx2) * 0.03;
      const h2y = (y1 - cy1 * 2 + cy2) * 0.03;
      const d3x = ((cx1 - cx2) * 3 - x1 + x2) * 0.006;
      const d3y = ((cy1 - cy2) * 3 - y1 + y2) * 0.006;
      let d2x = h2x * 2 + d3x;
      let d2y = h2y * 2 + d3y;
      let d1x = (cx1 - x1) * 0.3 + h2x + d3x * 0.16666667;
      let d1y = (cy1 - y1) * 0.3 + h2y + d3y * 0.16666667;
      curveTotal = Math.sqrt(d1x * d1x + d1y * d1y);
      segmentEnds[0] = curveTotal;
      for (let s = 1; s < 8; s++) {
        d1x += d2x;
        d1y += d2y;
        d2x += d3x;
        d2y += d3y;
        curveTotal += Math.sqrt(d1x * d1x + d1y * d1y);
        segmentEnds[s] = curveTotal;
      }
      d1x += d2x;
      d1y += d2y;
      curveTotal += Math.sqrt(d1x * d1x + d1y * d1y);
      segmentEnds[8] = curveTotal;
      d1x += d2x + d3x;
      d1y += d2y + d3y;
      curveTotal += Math.sqrt(d1x * d1x + d1y * d1y);
      segmentEnds[9] = curveTotal;
      segment = 0;
    }
    p *= curveTotal;
    for (;; segment++) {
      const length = segmentEnds[segment];
      if (p > length) continue;
      if (segment === 0) p /= length;
      else {
        const prev = segmentEnds[segment - 1];
        p = segment + (p - prev) / (length - prev);
      }
      break;
    }
    onCurve(p * 0.1, x1, y1, cx1, cy1, cx2, cy2, x2, y2, out, o, wantsTangent || (i > 0 && space === 0));
  }
}

function onLineBefore(p: number, x1: number, y1: number, x2: number, y2: number, out: Float64Array, o: number): void {
  const r = Math.atan2(y2 - y1, x2 - x1);
  out[o] = x1 + p * Math.cos(r);
  out[o + 1] = y1 + p * Math.sin(r);
  out[o + 2] = r;
}

function onLinePast(p: number, x0: number, y0: number, x1: number, y1: number, out: Float64Array, o: number): void {
  const r = Math.atan2(y1 - y0, x1 - x0);
  out[o] = x1 + p * Math.cos(r);
  out[o + 1] = y1 + p * Math.sin(r);
  out[o + 2] = r;
}

function onCurve(p: number, x1: number, y1: number, cx1: number, cy1: number, cx2: number, cy2: number, x2: number, y2: number, out: Float64Array, o: number, wantsTangent: boolean): void {
  if (Number.isNaN(p)) {
    out[o] = x1;
    out[o + 1] = y1;
    out[o + 2] = Math.atan2(cy1 - y1, cx1 - x1);
    return;
  }
  const t2 = p * p;
  const t3 = t2 * p;
  const u = 1 - p;
  const u2 = u * u;
  const u3 = u2 * u;
  const ut = u * p;
  const ut3x = ut * 3;
  const w1 = u * ut3x;
  const w2 = ut3x * p;
  const x = x1 * u3 + cx1 * w1 + cx2 * w2 + x2 * t3;
  const y = y1 * u3 + cy1 * w1 + cy2 * w2 + y2 * t3;
  out[o] = x;
  out[o + 1] = y;
  if (wantsTangent) {
    if (p < 0.001) out[o + 2] = Math.atan2(cy1 - y1, cx1 - x1);
    else out[o + 2] = Math.atan2(y - (y1 * u2 + cy1 * ut * 2 + cy2 * t2), x - (x1 * u2 + cx1 * ut * 2 + cx2 * t2));
  }
}
