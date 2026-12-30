import { curveLengthTable } from './curve-lengths.ts';
import type { CorePathGeometry, CorePathRecord } from './read.ts';

function onLineBefore(p: number, x1: number, y1: number, x2: number, y2: number, out: number[], o: number): void {
  const r = Math.atan2(y2 - y1, x2 - x1);
  out[o] = x1 + p * Math.cos(r);
  out[o + 1] = y1 + p * Math.sin(r);
  out[o + 2] = r;
}

function onLinePast(p: number, x0: number, y0: number, x1: number, y1: number, out: number[], o: number): void {
  const r = Math.atan2(y1 - y0, x1 - x0);
  out[o] = x1 + p * Math.cos(r);
  out[o + 1] = y1 + p * Math.sin(r);
  out[o + 2] = r;
}

function onCurve(p: number, x1: number, y1: number, cx1: number, cy1: number, cx2: number, cy2: number, x2: number, y2: number, out: number[], o: number, wantsTangent: boolean): void {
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

/** The world position and angle of each space along the path. */
export function positionsOf(c: CorePathRecord, g: CorePathGeometry, pts: number[], spaces: number[], wantsTangent: boolean): number[] {
  const spaceCount = spaces.length;
  const n = pts.length / 2;
  const P = (k: number): [number, number] => [pts[2 * k], pts[2 * k + 1]];
  const out: number[] = new Array(spaceCount * 3 + 2).fill(0);
  const closed = g.closed;
  let position = c.position;
  if (!g.constantSpeed) {
    const lengths = g.lengths;
    const curveCount = n / 3 - (closed ? 1 : 2);
    const total = lengths[curveCount];
    if (c.positionMode === 'percent') position *= total;
    const spaceScale = c.spacingMode === 'percent' ? total : c.spacingMode === 'proportional' ? total / spaceCount : 1;
    let curve = 0;
    for (let i = 0, o = 0; i < spaceCount; i++, o += 3) {
      const space = spaces[i] * spaceScale;
      position += space;
      let p = position;
      if (closed) {
        p %= total;
        if (p < 0) p += total;
        curve = 0;
      } else if (p < 0) {
        const [x1, y1] = P(1);
        const [x2, y2] = P(2);
        onLineBefore(p, x1, y1, x2, y2, out, o);
        continue;
      } else if (p > total) {
        const [x0, y0] = P(n - 3);
        const [x1, y1] = P(n - 2);
        onLinePast(p - total, x0, y0, x1, y1, out, o);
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
      const k = 3 * curve + 1;
      const q = (m: number): [number, number] => P((k + m) % n);
      const [x1, y1] = q(0);
      const [cx1, cy1] = q(1);
      const [cx2, cy2] = q(2);
      const [x2, y2] = q(3);
      onCurve(p, x1, y1, cx1, cy1, cx2, cy2, x2, y2, out, o, wantsTangent || (i > 0 && space === 0));
    }
    return out;
  }
  // constant speed: the chain, knot handle handle knot …
  const chain: number[] = [];
  if (closed) {
    for (let k = 1; k < n; k++) chain.push(...P(k));
    chain.push(...P(0), ...P(1));
  } else for (let k = 1; k < n - 1; k++) chain.push(...P(k));
  const curveCount = closed ? n / 3 : n / 3 - 1;
  const curveEnds = curveLengthTable(chain, curveCount);
  const total = curveEnds.length > 0 ? curveEnds[curveEnds.length - 1] : 0;
  if (c.positionMode === 'percent') position *= total;
  const spaceScale = c.spacingMode === 'percent' ? total : c.spacingMode === 'proportional' ? total / spaceCount : 1;
  const segmentEnds: number[] = new Array(10).fill(0);
  let curveTotal = 0;
  let lastCurve = -1;
  let x1 = 0, y1 = 0, cx1 = 0, cy1 = 0, cx2 = 0, cy2 = 0, x2 = 0, y2 = 0;
  for (let i = 0, o = 0, curve = 0, segment = 0; i < spaceCount; i++, o += 3) {
    const space = spaces[i] * spaceScale;
    position += space;
    let p = position;
    if (closed) {
      p %= total;
      if (p < 0) p += total;
      curve = 0;
      segment = 0;
    } else if (p < 0) {
      onLineBefore(p, chain[0], chain[1], chain[2], chain[3], out, o);
      continue;
    } else if (p > total) {
      const e = chain.length;
      onLinePast(p - total, chain[e - 4], chain[e - 3], chain[e - 2], chain[e - 1], out, o);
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
  return out;
}
