import { mvSource, MV_W, MV_H, MV_BEND } from '../../support/mesh-quality-probes.ts';
import { r6, type SourceMesh } from '../../../src/mesh.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';

/** The plate every compare fixture draws: a strip, opaque everywhere, so every pixel centre is a sample. */
export const MC_W = 64;
export const MC_H = 16;

interface McMeshSpec {
  /** Column positions along the strip, px; the mesh is two rows of vertices (top, bottom) joined by quads. */
  columns: number[];
  /** A vertex moved in setup: its index and its displacement in part px, y down. */
  moved?: { vertex: number; dx: number; dy: number };
  /** Every vertex bound wholly to one bone (stage C2's rigid fixtures); left out, the split described on `mcMesh`. */
  bone?: 'a' | 'b';
}

/**
 * The strip mesh as a rig spec's authored attachment: hull vertices first in
 * walk order (the top row left to right, the bottom row back), every quad two
 * triangles counter-clockwise in Spine world, weights by name — a vertex left
 * of the middle on bone `a`, right of it on `b`, on it half each — each binding
 * in its bone's local frame (the bone at the strip's middle line, `b` 32 px
 * along `a`).
 */
export function mcMesh(spec: McMeshSpec): Record<string, unknown> {
  const cols = spec.columns;
  const n = cols.length;
  const points: Array<[number, number]> = [];
  for (const x of cols) points.push([x, 0]);
  for (const x of [...cols].reverse()) points.push([x, MC_H]);
  const top = (i: number): number => i;
  const bottom = (i: number): number => 2 * n - 1 - i;
  const triangles: number[] = [];
  for (let i = 0; i < n - 1; i++) triangles.push(top(i), bottom(i), top(i + 1), top(i + 1), bottom(i), bottom(i + 1));
  const uvs = points.flatMap(([x, y]) => [x / MC_W, y / MC_H]);
  const at = points.map(([x, y], v): [number, number] => (spec.moved?.vertex === v ? [x + spec.moved.dx, y + spec.moved.dy] : [x, y]));
  const weights = points.map(([x], v) => {
    const [px, py] = at[v];
    const wa = spec.bone === 'a' ? 1 : spec.bone === 'b' ? 0 : x < MC_W / 2 ? 1 : x === MC_W / 2 ? 0.5 : 0;
    const out: Array<{ bone: string; x: number; y: number; weight: number }> = [];
    if (wa > 0) out.push({ bone: 'a', x: px, y: MC_H / 2 - py, weight: wa });
    if (wa < 1) out.push({ bone: 'b', x: px - MC_W / 2, y: MC_H / 2 - py, weight: 1 - wa });
    return out;
  });
  return { type: 'mesh', image: 'strip.png', uvs, triangles, weights };
}

interface McRig {
  mesh: Record<string, unknown>;
  physics?: boolean;
  /** Bone `a`'s declared setup scale and rotation (MQ37). */
  a?: { scaleX?: number; scaleY?: number; rotation?: number };
  /** How far the bend turns `b`, degrees; left out, 60. */
  bend?: number;
  /** The strip slot exempted from A39 (`invariants.deformMayFold`) — MQ63. */
  mayFold?: boolean;
  /** The mesh budget a generated attachment needs (`invariants.meshSlots` / `meshTriangles`) — MQ64's contour. */
  budget?: { meshSlots: number; meshTriangles: number };
  /** More bends beside `bend`, by name: each turns `b` 0 → the bend linearly over the duration given, seconds — MQ178's durations. */
  bends?: Record<string, number>;
  /** The physics constraint's `fps`; left out, the default (60) — MQ178's 30 Hz spring. */
  physicsFps?: number;
}

/** Compile a strip rig with the tree's own compiler and return its model document — the text `build` writes beside the pair. */
export function mcBuild(dir: string, name: string, rig: McRig): string {
  const at = join(dir, name);
  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, 'rig.json'),
    JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'strip',
      images: '../plates',
      skeleton: { x: 0, y: 0, width: 200, height: 100 },
      bones: [{ name: 'root' }, { name: 'a', parent: 'root', x: 50, y: 50, ...(rig.a ?? {}) }, { name: 'b', parent: 'a', x: MC_W / 2, y: 0 }],
      slots: [{ name: 'strip', bone: 'a', attachment: 'strip' }],
      skins: { default: { strip: { strip: rig.mesh } } },
      ...(rig.mayFold === true || rig.budget !== undefined
        ? {
            invariants: {
              ...(rig.mayFold === true ? { deformMayFold: [{ slot: 'strip', why: 'the probe for a permitted fold, which the comparison lists rather than zeroes' }] } : {}),
              ...(rig.budget ?? {}),
            },
          }
        : {}),
    }),
  );
  writeFileSync(
    join(at, 'motion.json'),
    JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'strip',
      cut: 'strip',
      easings: {},
      ...(rig.physics === true ? { physics: { b_follow: { bone: 'b', rotate: 0.5, inertia: 0.5, strength: 100, damping: 0.8, mass: 1, mix: 1, ...(rig.physicsFps === undefined ? {} : { fps: rig.physicsFps }) } } } : {}),
      // One bend: `b` turns 0 → 60° linearly over a second, so the bend — and with it a coarse mesh's error — grows with time.
      animations: {
        bend: { duration: 1, tracks: [{ bone: 'b', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [rig.bend ?? 60] }] }] },
        ...Object.fromEntries(Object.entries(rig.bends ?? {}).map(([name, d]) => [name, { duration: d, tracks: [{ bone: 'b', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: d, v: [rig.bend ?? 60] }] }] }])),
      },
    }),
  );
  const built = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'out') });
  return modelDocument(built.model, built.skeletonText, built.atlasText);
}

/** A model document with one leaf changed — the planted input for a refusal that names it. */
export function mcEdit(model: string, edit: (doc: Record<string, unknown>) => void): string {
  const doc = JSON.parse(model) as Record<string, unknown>;
  edit(doc);
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** Compile the ramp rig around one mesh — the source or a reduction of it — with the tree's own compiler. */
export function mvBuild(dir: string, name: string, mesh: SourceMesh): string {
  const at = join(dir, name);
  mkdirSync(at, { recursive: true });
  // Bind coordinates in each bone's local setup frame: `a` at the left end of the strip's middle line, `b` MV_W / 2 along it.
  const weights = mesh.points.map(([x, y], v) =>
    (mesh.weights ?? [])[v].map((bnd) => (bnd.bone === 'a' ? { bone: 'a', x, y: MV_H / 2 - y, weight: bnd.weight } : { bone: 'b', x: x - MV_W / 2, y: MV_H / 2 - y, weight: bnd.weight })),
  );
  writeFileSync(
    join(at, 'rig.json'),
    JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'ramp',
      images: '../plates',
      skeleton: { x: 0, y: 0, width: 400, height: 200 },
      bones: [{ name: 'root' }, { name: 'a', parent: 'root', x: 50, y: 50 }, { name: 'b', parent: 'a', x: MV_W / 2, y: 0 }],
      slots: [{ name: 'ramp', bone: 'a', attachment: 'ramp' }],
      skins: { default: { ramp: { ramp: { type: 'mesh', image: 'ramp.png', uvs: mesh.uvs, triangles: mesh.triangles, weights } } } },
    }),
  );
  writeFileSync(
    join(at, 'motion.json'),
    JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'ramp',
      cut: 'ramp',
      easings: {},
      animations: {
        idle: { duration: 2, tracks: [{ bone: 'b', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [MV_BEND] }, { t: 1.5, v: [-MV_BEND] }, { t: 2, v: [0] }] }] },
      },
    }),
  );
  const built = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'out') });
  return modelDocument(built.model, built.skeletonText, built.atlasText);
}

/*
 * The #1294 fixtures: MQ79's lens strip — `mvSource`'s points, UVs and
 * triangles, so the art and `mvMask` are the same — under another weight field
 * and another skeleton: two or three bones, a pivot near or far, rotate and
 * scale keys at the two times MQ79's `idle` keys (0.5 s and 1.5 s). Every bone
 * is unrotated and unscaled at setup and stands at a joint given in drawing px,
 * so a vertex's bind coordinates under a bone are its offset from that joint
 * with y flipped — `mvBuild`'s placement, `a` at (0, MV_H / 2) and at world
 * (50, 50). docs/MESH_REDUCTION.md §7 *Mechanism 1 — implemented* carries what
 * was measured on them.
 */
export interface SkBone {
  name: string;
  parent: string;
  /** The setup joint, drawing px, y down. */
  joint: [number, number];
  /** The local rotation at the 0.5 s and 1.5 s keys, degrees (0 at 0 s and 2 s); null keys none. */
  rotate: [number, number] | null;
  /** The local scale at the same two keys (1, 1 at 0 s and 2 s); null keys none. */
  scale: [[number, number], [number, number]] | null;
}

export const SK_A_JOINT: [number, number] = [0, MV_H / 2];
/** Bone `a`'s setup world position, `mvBuild`'s — the drawing frame maps to world by (x, y) → (SK_A_WORLD + x, SK_A_WORLD + MV_H / 2 − y). */
export const SK_A_WORLD = 50;

/** Shares on the 6-decimal weight grid, zeros dropped, the last closed at 1 − others — the rule §6 writes bindings by. */
export function skClosed(shares: Record<string, number>): Array<{ bone: string; weight: number }> {
  const entries = Object.entries(shares)
    .map(([bone, w]) => ({ bone, weight: r6(w) }))
    .filter((e) => e.weight > 0);
  if (entries.length === 0) return entries;
  const others = entries.slice(0, -1).reduce((s, e) => s + e.weight, 0);
  entries[entries.length - 1].weight = r6(1 - others);
  return entries;
}

/** MQ79's strip with each vertex's shares read off `field` at its setup position. */
export function skSource(field: (x: number, y: number) => Record<string, number>): SourceMesh {
  const base = mvSource(false);
  return { ...base, weights: base.points.map(([x, y]) => skClosed(field(x, y))) };
}

/** Compile the strip rig around one mesh, with `a` as `mvBuild` places it and `bones` below it, through the tree's own compiler. */
export function skBuild(dir: string, name: string, mesh: SourceMesh, bones: readonly SkBone[]): string {
  const at = join(dir, name);
  mkdirSync(at, { recursive: true });
  const joint = new Map<string, [number, number]>([['a', SK_A_JOINT]]);
  for (const b of bones) joint.set(b.name, b.joint);
  const weights = mesh.points.map(([x, y], v) =>
    (mesh.weights ?? [])[v].map((bnd) => {
      const j = joint.get(bnd.bone)!;
      return { bone: bnd.bone, x: x - j[0], y: j[1] - y, weight: bnd.weight };
    }),
  );
  const rigBones: Array<Record<string, unknown>> = [{ name: 'root' }, { name: 'a', parent: 'root', x: SK_A_WORLD, y: SK_A_WORLD }];
  for (const b of bones) {
    const p = joint.get(b.parent)!;
    rigBones.push({ name: b.name, parent: b.parent, x: b.joint[0] - p[0], y: p[1] - b.joint[1] });
  }
  writeFileSync(
    join(at, 'rig.json'),
    JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'ramp',
      images: '../plates',
      skeleton: { x: 0, y: 0, width: 400, height: 200 },
      bones: rigBones,
      slots: [{ name: 'ramp', bone: 'a', attachment: 'ramp' }],
      skins: { default: { ramp: { ramp: { type: 'mesh', image: 'ramp.png', uvs: mesh.uvs, triangles: mesh.triangles, weights } } } },
    }),
  );
  const tracks: Array<Record<string, unknown>> = [];
  for (const b of bones) {
    if (b.rotate !== null) tracks.push({ bone: b.name, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [b.rotate[0]] }, { t: 1.5, v: [b.rotate[1]] }, { t: 2, v: [0] }] });
    if (b.scale !== null) tracks.push({ bone: b.name, property: 'scale', keys: [{ t: 0, v: [1, 1] }, { t: 0.5, v: b.scale[0] }, { t: 1.5, v: b.scale[1] }, { t: 2, v: [1, 1] }] });
  }
  writeFileSync(join(at, 'motion.json'), JSON.stringify({ spec: 'rigc-motion/1', archetype: 'ramp', cut: 'ramp', easings: {}, animations: { idle: { duration: 2, tracks } } }));
  const built = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'out') });
  return modelDocument(built.model, built.skeletonText, built.atlasText);
}
