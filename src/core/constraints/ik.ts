/**
 * ## ik — one bone
 *
 * The bone turns so its x axis points at the target. With `v` the target in
 * the bone's parent frame:
 *
 * - `normal`, `noScale`, `noScaleOrReflection`: the parent's world matrix,
 *   inverted by dividing by its determinant, applied to the target's offset
 *   from the PARENT's world origin, less the bone's local `x`, `y`.
 *   `onlyTranslation`: the target's offset from the bone's own world origin,
 *   as it is. `noRotationOrReflection`: as `normal`, with the parent's
 *   conformal matrix (x axis kept, y axis at 90° with length |det| / |x|) for
 *   its matrix, and the parent's x-axis angle added to the angle. Each other
 *   reading of that mode missed 14 to 200 of 300 probes; the offset from the
 *   bone's own origin, for `normal`, is the same number up to rounding and
 *   was exact on every random probe — ⚠️ but a target AT the bone's origin
 *   has only rounding noise for a direction, and the runtime turned such a
 *   bone to 56.56° where that reading read 30° (0.3345 off in `b`); the
 *   parent-origin reading reproduces the noise exactly (`CC04`).
 * - The rotation it needs is `atan2(v)` less `shearX` less the current
 *   rotation, plus 180 when `scaleX` is negative, brought once into
 *   (−180, 180], times `mix`, added to the rotation.
 * - `compress` / `stretch`: with `len` the bone's `length` times `scaleX` and
 *   `d` the length of `v` — of the world offset for the two `noScale` modes —
 *   when `len` is above 0.00001 (issue #966, by bisection: 0.00001 exactly is
 *   left alone and the double above is scaled; 0.0001, the reading before,
 *   left every bone between the two unscaled) and the target is nearer (`compress`) or
 *   farther (`stretch`), `scaleX` is multiplied by `(d / len − 1) · mix + 1`.
 *   With `scaleY` `uniform` `scaleY` is multiplied by the same `s`; with
 *   `volume` it is divided by `s`, except below 0.7 where it is divided by
 *   `0.25 + s · 0.642857`. That constant is measured: a bone of `scaleY`
 *   100000 compressed to seven lengths read `(1/scaleY − 0.25) / s` =
 *   0.642857000 to nine places on every one, and the break is between 0.6999
 *   and 0.7001.
 * - `mix` 0 leaves the bone alone.
 *
 * Measured: 1,000 random probes each over rotated, scaled, reflecting and
 * sheared parents and bones, all five inherit modes, `compress`, `stretch`,
 * the three `scaleY` modes and random `mix`, all exact (`CC02`).
 *
 * ## ik — two bones
 *
 * The public documentation: the second bone must be a child of the first;
 * the child's tip reaches the target; `bendPositive` picks the side;
 * `softness` slows the chain as it straightens; `stretch` scales it to reach.
 * Measured, in the parent's parent frame (the "grandparent", its world
 * matrix inverted by multiplying by 1 over its determinant):
 *
 * - **Either bone not `normal`: the constraint does nothing** (all four
 *   other modes on each bone, 200 probes each).
 * - The parent keeps its shear. ⚠️ The public page says the parent's local
 *   shear is set to 0; spine-core 4.3.13 keeps it (100 sheared probes: 100
 *   off with the shear zeroed, 0 kept).
 * - **Uniform** when the parent's |scaleX| and |scaleY| differ by at most
 *   0.00001 — measured between 9.9e-6 (uniform) and 1.01e-5 (not), at scales
 *   0.5, 1 and 2. The public page's "nonuniform" was read as 0.0001 at first,
 *   and a world-edited parent at 1.00005 went 2,261,052 units off at the
 *   amplifier.
 * - The child's local `y` is set to 0 when the scale is not uniform or
 *   `stretch` is on; otherwise it is kept, and it offsets the angles by
 *   `atan2(y, x)` of the child's local position — unscaled.
 * - `l1` is the distance, in the grandparent frame, from the parent's local
 *   origin to the child's world origin (that is, the parent's world matrix
 *   applied to the child's local `x`, `y`); `l2` is the child's `length`
 *   times |its scaleX|; the target is read in the same frame.
 * - **softness**: `s` = `softness` · |parent scaleX| · (|child scaleX| + 1) ·
 *   0.5; with `d` the target's distance and `sd = d − l1 − l2·|scaleX| + s`,
 *   when `sd > 0` the target is drawn in toward the parent by
 *   `(sd − s·(1 − q²)) / d` of itself, `q = min(1, sd / 2s) − 1`: the chain
 *   reaches `d − sd²/4s` until `sd` is `2s`, and full length after. Measured
 *   on a straight chain at eleven distances and two softnesses, then at the
 *   amplifier: the fully softened chain is ill-conditioned (its bend is the
 *   arc-cosine of 1 − a few ulp), and only this arithmetic, with the
 *   subtraction in this order and the square root (not `hypot`) for `l1`,
 *   read it exactly — 132, 102, 59 and 10 of 1,000 missed on the way.
 * - **Uniform**: the law of cosines, `cos = (d² − l1² − l2²) / (2·l1·l2)`
 *   with `l2` scaled by |scaleX|; below −1 the bend is π·bend, above 1 it is
 *   0 and `stretch` multiplies the parent's `scaleX` (and `scaleY` for
 *   `uniform`, divides it for `volume`) by `(d/(l1+l2) − 1)·mix + 1`. The
 *   parent's angle is one `atan2` of the target turned back by the bend's
 *   offset — the difference of two `atan2`s is off by 2π about 1 time in 30,
 *   and 2π in the runtime's degrees is not 2π.
 * - **Not uniform**: the child's tip at `(X, Y)` in the parent's scaled frame
 *   solves `(b² − a²)X² − 2b²·l1·X + b²·l1² + a²·d² − a²b² = 0`
 *   (`a`, `b` = `l2` times |scaleX|, |scaleY|), solved the numerically stable
 *   way and taking the root of smaller magnitude; when it has none, the
 *   nearest reachable pose of the three candidates — folded, straight and the
 *   ellipse's vertex — on the side of the midpoint of their squared reaches
 *   the target is. The folded bend is π in the runtime's own π (3.1415927);
 *   the parent's angle is here the DIFFERENCE of two `atan2`s.
 * - The parent's rotation is the angle less the offset, plus 180 when its
 *   `scaleX` is negative, and the child's is `(bend + offset)·deg − shearX`,
 *   times the product of the parent's scale signs, plus 180 when the child's
 *   `scaleX` is negative. Each change is brought once into (−180, 180] —
 *   **−180 goes to 180**: a folded chain under a reflecting parent read the
 *   same child angle for both bends, measured at `mix` 0.5 — and multiplied
 *   by `mix`.
 *
 * Measured: 2,000 random probes per combination — grandparents rotated,
 * scaled, reflecting and sheared; parents uniform, reflecting and not
 * uniform; children offset in `y`, scaled, reflecting and sheared; `stretch`,
 * `softness`, the `scaleY` modes, both bends, random `mix` — exact at the
 * amplifier (`CC03`). Degenerate cases (`CC04`): the child at the parent's
 * origin, the target at the parent's origin, the chain exactly straight,
 * exactly folded, the softness onset and its end, a child of length 0 — all
 * exact. The runtime throws on an ik whose (first) bone is the root, so the
 * reader refuses it. A collapsed grandparent (determinant 0) is left to the
 * oracle's ill-conditioned rule, which excludes the bone and everything below
 * it — the one case where the core's value is not the runtime's.
 *
 * **A parent whose scale is 0** (issue #966, reducing #959's third class, "a
 * transform collapsing a bone's scale, with an ik below it", to a two-bone ik
 * with no transform at all; `CW06`–`CW08`, compared by `Object.is` on every
 * bone, the ones compare's ill-conditioned rule leaves out included):
 *
 * - a scale of 0 counts as POSITIVE in the product of the parent's scale
 *   signs that turns the child's offset and angle — `Math.sign` read it as 0
 *   and read 59 of 300 iks over a parent of `scaleY` 0 exact;
 * - **a child whose origin is nearer the parent's than 0.00001** in the
 *   grandparent frame (`l1`) makes the constraint a one-bone ik on the parent
 *   — stretched as the constraint says, never compressed, its `scaleY` mode
 *   read as none — with the child posed at rotation 0 and the local `y` the
 *   solver set. A parent `scaleX` of 0 puts every child there (2 of 300
 *   exact before). By bisection on the parent's x scale at three child
 *   offsets and three rotations the edge is the distance, not the scale:
 *   0.00001 exactly solves and the double below folds (`CW07`). The child at
 *   the parent's origin (`CC04`) is the same fold.
 */
import { DEG, type SolverState, bone, modeOf, parentWorld, volumeScaleY, wrap180 } from './frames.ts';
import type { CoreIkRecord } from './records.ts';
import { type CoreWorld, RUNTIME_PI } from '../world.ts';

/** A one-bone ik (*ik — one bone* above): returns the bone changed, or none. */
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

/** A two-bone ik (*ik — two bones* above): returns the parent changed (the child is below it), or none. */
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
  // The child's offset angle is taken off in radians before the change is turned into degrees (issue #966): `a1·DEG − offset·DEG` agrees on the grid and reads 1–4 ulp off on `spineboy-pro`'s two-bone iks (44 bone findings of a raw compare against 4, the four the ik mix's setup blend in `./timelines.ts`).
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
