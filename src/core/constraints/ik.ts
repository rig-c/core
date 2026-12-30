import { DEG, type SolverState, bone, modeOf, parentWorld, volumeScaleY, wrap180 } from './frames.ts';
import type { CoreIkRecord } from './records.ts';
import { type CoreWorld, RUNTIME_PI } from '../world.ts';

/** A one-bone ik (the header's *ik — one bone*): returns the bone changed, or none. */
export function solveOne(state: SolverState, c: CoreIkRecord, frame: CoreWorld | null = null): string[] {
  const b = bone(state, c.bones[0]);
  const p = frame ?? parentWorld(state, b);
  const bw = state.world.get(b.name) as CoreWorld;
  const t = state.world.get(c.target) as CoreWorld;
  const mode = modeOf(b);
  let [pa, pb, pc, pd] = [p.a, p.b, p.c, p.d];
  let turn = 0;
  let lx: number;
  let ly: number;
  if (mode === 'noRotationOrReflection') {
    // The x axis's squared length is floored here (issue #979, `ikXAxisFloor`) — not in `../world.ts`'s frame for the same mode.
    const k = Math.abs(pa * pd - pb * pc) / Math.max(state.rules.ikXAxisFloor, pa * pa + pc * pc);
    pb = -pc * k;
    pd = pa * k;
    turn = Math.atan2(pc, pa) * DEG;
    const det = pa * pd - pb * pc;
    const x = t.worldX - p.worldX;
    const y = t.worldY - p.worldY;
    [lx, ly] = Math.abs(det) <= state.rules.ikCollapsedDet ? [0, 0] : [(x * pd - y * pb) / det - (b.x ?? 0), (y * pa - x * pc) / det - (b.y ?? 0)];
  } else {
    if (mode === 'onlyTranslation') {
      lx = t.worldX - bw.worldX;
      ly = t.worldY - bw.worldY;
    } else {
      const det = pa * pd - pb * pc;
      const x = t.worldX - p.worldX;
      const y = t.worldY - p.worldY;
      [lx, ly] = Math.abs(det) <= state.rules.ikCollapsedDet ? [0, 0] : [(x * pd - y * pb) / det - (b.x ?? 0), (y * pa - x * pc) / det - (b.y ?? 0)];
    }
  }
  const rotation = b.rotation ?? 0;
  const scaleX = b.scaleX ?? 1;
  // Accumulated from the bone's own angles first and the target's direction last (issue #966): `atan2·DEG − shearX − rotation + turn` agrees on the grid and reads last-bit off on 53 of 600 random one-bone iks, this order on none.
  let r = -(b.shearX ?? 0) - rotation + turn + Math.atan2(ly, lx) * DEG;
  if (scaleX < 0) r += 180;
  b.rotation = rotation + wrap180(r) * c.mix;
  const len = (b.length ?? 0) * scaleX;
  if ((c.compress || c.stretch) && len > state.rules.ikStretchMinLength) {
    const wx = t.worldX - bw.worldX;
    const wy = t.worldY - bw.worldY;
    const d = mode === 'noScale' || mode === 'noScaleOrReflection' ? Math.sqrt(wx * wx + wy * wy) : Math.sqrt(lx * lx + ly * ly);
    if ((c.compress && d < len) || (c.stretch && d > len)) {
      const s = (d / len - 1) * c.mix + 1;
      b.scaleX = scaleX * s;
      if (c.scaleY === 'uniform') b.scaleY = (b.scaleY ?? 1) * s;
      else if (c.scaleY === 'volume') b.scaleY = volumeScaleY(b.scaleY ?? 1, s);
    }
  }
  return [b.name];
}

/** A two-bone ik (the header's *ik — two bones*): returns the parent changed (the child is below it), or none. */
export function solveTwo(state: SolverState, c: CoreIkRecord, frame: CoreWorld | null = null): string[] {
  const parent = bone(state, c.bones[0]);
  const child = bone(state, c.bones[1]);
  if (modeOf(parent) !== 'normal' || modeOf(child) !== 'normal') return [];
  const g = frame ?? parentWorld(state, parent);
  const pw = state.world.get(parent.name) as CoreWorld;
  const t = state.world.get(c.target) as CoreWorld;
  const gdet = g.a * g.d - g.b * g.c;
  // A collapsed grandparent frame (issue #979): its inverse reads as zero, so every point in it is its origin.
  const gid = Math.abs(gdet) <= state.rules.ikCollapsedDet ? 0 : 1 / gdet;
  const inGrand = (wx: number, wy: number): [number, number] => {
    const x = wx - g.worldX;
    const y = wy - g.worldY;
    return [(x * g.d - y * g.b) * gid, (y * g.a - x * g.c) * gid];
  };
  const px = parent.x ?? 0;
  const py = parent.y ?? 0;
  const psx = parent.scaleX ?? 1;
  const psy = parent.scaleY ?? 1;
  const csx = child.scaleX ?? 1;
  let sx = psx;
  let sy = psy;
  const cx = child.x ?? 0;
  let cy = child.y ?? 0;
  const uniform = Math.abs(Math.abs(psx) - Math.abs(psy)) <= 0.00001;
  if (!uniform || c.stretch) cy = 0;
  const [ox, oy] = inGrand(pw.a * cx + pw.b * cy + pw.worldX, pw.c * cx + pw.d * cy + pw.worldY);
  const dx = ox - px;
  const dy = oy - py;
  const l1 = Math.sqrt(dx * dx + dy * dy);
  let l2 = (child.length ?? 0) * Math.abs(csx);
  // The child's origin nearer the parent's than 0.00001 in the grandparent frame (issue #966): the constraint turns the parent as a one-bone ik would,
  // stretching it but neither compressing it nor scaling its y (its `scaleY` mode read as none), and poses the child at rotation 0 with the local y the solver set. Measured on parents whose x scale is 0 (CW06), and by bisection
  // on the x scale at three child offsets and three rotations: an l1 of exactly 0.00001 solves, the double below folds.
  if (l1 < state.rules.ikTwoBoneNearChild) {
    solveOne(state, { ...c, bones: [parent.name], compress: false, scaleY: 'none' }, frame);
    child.rotation = 0;
    child.y = cy;
    return [parent.name];
  }
  let [tx, ty] = inGrand(t.worldX, t.worldY);
  tx -= px;
  ty -= py;
  let d2 = tx * tx + ty * ty;
  const bend = c.bendPositive ? 1 : -1;
  if (c.softness !== 0) {
    const soft = c.softness * (Math.abs(psx) * (Math.abs(csx) + 1) * 0.5);
    const d = Math.sqrt(d2);
    const sd = d - l1 - l2 * Math.abs(psx) + soft;
    if (sd > 0) {
      const q = Math.min(1, sd / (soft * 2)) - 1;
      const pull = (sd - soft * (1 - q * q)) / d;
      tx -= pull * tx;
      ty -= pull * ty;
      d2 = tx * tx + ty * ty;
    }
  }
  let a1: number;
  let a2: number;
  if (uniform) {
    l2 *= Math.abs(psx);
    let cos = (d2 - l1 * l1 - l2 * l2) / (2 * l1 * l2);
    if (cos < -1) {
      cos = -1;
      a2 = Math.PI * bend;
    } else if (cos > 1) {
      cos = 1;
      a2 = 0;
      if (c.stretch) {
        const f = (Math.sqrt(d2) / (l1 + l2) - 1) * c.mix + 1;
        sx *= f;
        if (c.scaleY === 'uniform') sy *= f;
        else if (c.scaleY === 'volume') sy = volumeScaleY(sy, f);
      }
    } else a2 = Math.acos(cos) * bend;
    const along = l1 + l2 * cos;
    const across = l2 * Math.sin(a2);
    a1 = Math.atan2(ty * along - tx * across, tx * along + ty * across);
  } else {
    const ea = Math.abs(psx) * l2;
    const eb = Math.abs(psy) * l2;
    const aa = ea * ea;
    const bb = eb * eb;
    const qa = bb - aa;
    const qb = -2 * bb * l1;
    const qc = bb * l1 * l1 + aa * d2 - aa * bb;
    const disc = qb * qb - 4 * qa * qc;
    let solved = false;
    a1 = 0;
    a2 = 0;
    if (disc >= 0) {
      let q = Math.sqrt(disc);
      if (qb < 0) q = -q;
      q = -(qb + q) * 0.5;
      const r0 = q / qa;
      const r1 = qc / q;
      const X = Math.abs(r0) < Math.abs(r1) ? r0 : r1;
      const y2 = d2 - X * X;
      if (y2 >= 0) {
        const Y = Math.sqrt(y2) * bend;
        a1 = Math.atan2(ty, tx) - Math.atan2(Y, X);
        a2 = Math.atan2(Y / Math.abs(psy), (X - l1) / Math.abs(psx));
        solved = true;
      }
    }
    if (!solved) {
      let near = { angle: RUNTIME_PI, x: l1 - ea, y: 0, dist: (l1 - ea) * (l1 - ea) };
      let far = { angle: 0, x: l1 + ea, y: 0, dist: (l1 + ea) * (l1 + ea) };
      const vertex = (-ea * l1) / (aa - bb);
      if (vertex >= -1 && vertex <= 1) {
        const angle = Math.acos(vertex);
        const x = ea * Math.cos(angle) + l1;
        const y = eb * Math.sin(angle);
        const dist = x * x + y * y;
        if (dist < near.dist) near = { angle, x, y, dist };
        if (dist > far.dist) far = { angle, x, y, dist };
      }
      const pick = d2 <= (near.dist + far.dist) * 0.5 ? near : far;
      a1 = Math.atan2(ty, tx) - Math.atan2(pick.y * bend, pick.x);
      a2 = pick.angle * bend;
    }
  }
  // A scale of 0 counts as positive (issue #966): `Math.sign` read 0 for it and zeroed both offsets and the child's angle — 59 of 300 two-bone iks over a parent of scaleY 0 exact, against 300 (CW06).
  const signs = state.rules.ikZeroScaleSignPositive ? (psx < 0 ? -1 : 1) * (psy < 0 ? -1 : 1) : Math.sign(psx) * Math.sign(psy);
  const offset = Math.atan2(cy, cx);
  // The child's offset angle is taken off in radians before the change is turned into degrees (issue #966): `a1·DEG − offset·DEG` agrees on the grid and reads 1–4 ulp off on `spineboy-pro`'s two-bone iks (44 bone findings of a raw compare against 4, the four the ik mix's setup blend below).
  const parentRotation = parent.rotation ?? 0;
  const parentChange = (a1 - signs * offset) * DEG + (psx < 0 ? 180 : 0) - parentRotation;
  parent.rotation = parentRotation + wrap180(parentChange) * c.mix;
  parent.scaleX = sx;
  parent.scaleY = sy;
  const childTarget = ((a2 + signs * offset) * DEG - (child.shearX ?? 0)) * signs + (csx < 0 ? 180 : 0);
  const childRotation = child.rotation ?? 0;
  child.y = cy;
  child.rotation = childRotation + wrap180(childTarget - childRotation) * c.mix;
  return [parent.name];
}
