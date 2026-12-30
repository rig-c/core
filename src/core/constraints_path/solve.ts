import type { ModelBone } from '../../model.ts';
import { RUNTIME_PI, type CoreWorld } from '../world.ts';
import type { CorePathGeometry, CorePathRecord } from './read.ts';
import { positionsOf } from './walk.ts';

// ---------------------------------------------------------------------------
// solving
// ---------------------------------------------------------------------------

const RAD = RUNTIME_PI / 180;
const EPSILON = 0.00001;

/** What the path solver reads and writes: the bones' local values, their world transforms, which are active. */
export interface PathSolverState {
  bones: ModelBone[];
  index: Map<string, number>;
  world: Map<string, CoreWorld>;
  active: ReadonlySet<string>;
}

/** The facade supplies the world-vertex reader, called after the early exits and spacing calculation. */
export function solvePathWithVertices(
  state: PathSolverState,
  c: CorePathRecord,
  slotWorld: CoreWorld,
  pathWorld: (state: PathSolverState, c: CorePathRecord, g: CorePathGeometry) => number[],
): { changed: string[]; inWorld: string[] } {
  const g = c.path;
  const none = { changed: [], inWorld: [] };
  if (g === null) return none;
  const { mixRotate, mixX, mixY } = c;
  if (mixRotate === 0 && mixX === 0 && mixY === 0) return none;
  const wantsTangent = c.rotateMode === 'tangent';
  const scale = c.rotateMode === 'chainScale';
  const bones = c.bones.map((n) => state.bones[state.index.get(n) as number]);
  const boneCount = bones.length;
  const spaceCount = wantsTangent ? boneCount : boneCount + 1;
  const spaces: number[] = new Array(spaceCount).fill(0);
  const lengths: number[] = scale ? new Array(boneCount).fill(0) : [];
  const spacing = c.spacing;
  const worldOf = (b: ModelBone): CoreWorld => state.world.get(b.name) as CoreWorld;
  if (c.spacingMode === 'percent') {
    if (scale) {
      for (let i = 0; i < spaceCount - 1; i++) {
        const b = bones[i];
        const boneLength = b.length ?? 0;
        const w = worldOf(b);
        const x = boneLength * w.a;
        const y = boneLength * w.c;
        lengths[i] = Math.sqrt(x * x + y * y);
      }
    }
    for (let i = 1; i < spaceCount; i++) spaces[i] = spacing;
  } else if (c.spacingMode === 'proportional') {
    let sum = 0;
    for (let i = 0, n = spaceCount - 1; i < n; ) {
      const b = bones[i];
      const boneLength = b.length ?? 0;
      if (boneLength < EPSILON) {
        if (scale) lengths[i] = 0;
        spaces[++i] = spacing;
      } else {
        const w = worldOf(b);
        const x = boneLength * w.a;
        const y = boneLength * w.c;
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
    const addsLength = c.spacingMode === 'length';
    for (let i = 0, n = spaceCount - 1; i < n; ) {
      const b = bones[i];
      const boneLength = b.length ?? 0;
      if (boneLength < EPSILON) {
        if (scale) lengths[i] = 0;
        spaces[++i] = spacing;
      } else {
        const w = worldOf(b);
        const x = boneLength * w.a;
        const y = boneLength * w.c;
        const length = Math.sqrt(x * x + y * y);
        if (scale) lengths[i] = length;
        spaces[++i] = ((addsLength ? Math.max(0, boneLength + spacing) : spacing) * length) / boneLength;
      }
    }
  }
  const positions = positionsOf(c, g, pathWorld(state, c, g), spaces, wantsTangent);
  let atX = positions[0];
  let atY = positions[1];
  let offsetRotation = c.offsetRotation;
  let fromTip: boolean;
  if (offsetRotation === 0) fromTip = c.rotateMode === 'chain';
  else {
    fromTip = false;
    const p = slotWorld;
    offsetRotation *= p.a * p.d - p.b * p.c > 0 ? RAD : -RAD;
  }
  const changed: string[] = [];
  for (let i = 0, p = 3; i < boneCount; i++, p += 3) {
    const b = bones[i];
    const w = { ...worldOf(b) };
    w.worldX += (atX - w.worldX) * mixX;
    w.worldY += (atY - w.worldY) * mixY;
    const x = positions[p];
    const y = positions[p + 1];
    const dx = x - atX;
    const dy = y - atY;
    if (scale) {
      const length = lengths[i];
      if (length >= EPSILON) {
        const s = (Math.sqrt(dx * dx + dy * dy) / length - 1) * mixRotate + 1;
        w.a *= s;
        w.c *= s;
      }
    }
    atX = x;
    atY = y;
    if (mixRotate > 0) {
      const { a, b: bb, c: cc, d } = w;
      let r: number;
      if (wantsTangent) r = positions[p - 1];
      else if (spaces[i + 1] === 0) r = positions[p + 2];
      else r = Math.atan2(dy, dx);
      r -= Math.atan2(cc, a);
      if (fromTip) {
        const cos = Math.cos(r);
        const sin = Math.sin(r);
        const length = b.length ?? 0;
        atX += (length * (cos * a - sin * cc) - dx) * mixRotate;
        atY += (length * (sin * a + cos * cc) - dy) * mixRotate;
      } else r += offsetRotation;
      if (r > RUNTIME_PI) r -= RUNTIME_PI * 2;
      else if (r < -RUNTIME_PI) r += RUNTIME_PI * 2;
      r *= mixRotate;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      w.a = cos * a - sin * cc;
      w.b = cos * bb - sin * d;
      w.c = sin * a + cos * cc;
      w.d = sin * bb + cos * d;
    }
    state.world.set(b.name, w);
    changed.push(b.name);
  }
  return { changed, inWorld: [...changed] };
}
