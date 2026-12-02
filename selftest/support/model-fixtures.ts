import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from './harness-temp.ts';
import type { ProbeDirs } from './probe-refusal.ts';
import { writeOverlayProbePng } from './probe-rig.ts';

/**
 * The model-records probe (issue #919): one rig carrying every key a slot, a
 * region, a linked mesh, each constraint kind and an event can carry, three
 * named skins with member lists beside the default, and a motion spec whose
 * physics table states components at 0 and parameters at their defaults.
 * `anim` replaces the one animation's extra timelines.
 */
function writeModelRecordsProbe(anim: Record<string, unknown> = {}): { dirs: ProbeDirs; motionPath: string } {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-model-records-'));
  writeOverlayProbePng(join(dir, 'block.png'), 12, 8, [40, 60, 90, 255]);
  writeOverlayProbePng(join(dir, 'marker.png'), 6, 6, [180, 70, 50, 255]);
  writeOverlayProbePng(join(dir, 'marker2.png'), 6, 6, [80, 170, 50, 255]);
  for (let i = 1; i <= 3; i++) writeOverlayProbePng(join(dir, `glint_${String(i).padStart(4, '0')}.png`), 8, 8, [40 * i, 60, 90, 255]);
  const rigPath = join(dir, 'probe.rig.json');
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'records',
        skeleton: { width: 64, height: 64 },
        bones: [
          { name: 'root' },
          { name: 'a', parent: 'root', x: 5, length: 10 },
          { name: 'b', parent: 'root', x: -5, length: 10 },
          { name: 'c', parent: 'root', y: 8, length: 6, skin: true },
          { name: 'd', parent: 'root', y: -8, length: 6 },
        ],
        slots: [
          { name: 'plain', bone: 'root', attachment: 'plain' },
          { name: 'named', bone: 'a', attachment: 'r' },
          { name: 'same', bone: 'a', attachment: 'marker' },
          { name: 'dark', bone: 'b', attachment: 'marker', color: 'ff8800ff', dark: '102030', blend: 'additive' },
          { name: 'tint', bone: 'b' },
          { name: 'empty', bone: 'root' },
          { name: 'meshslot', bone: 'root', attachment: 'm' },
          { name: 'otherslot', bone: 'root' },
          { name: 'seq', bone: 'root', attachment: 'glint_' },
          { name: 'trackslot', bone: 'root', attachment: 'track' },
        ],
        skins: {
          default: {
            plain: { plain: { image: 'block.png' } },
            named: {
              r: { name: 'nm', image: 'marker.png', path: 'marker', x: 0, y: 2, rotation: 0, scaleX: 1.5, scaleY: 1, color: 'ff00ffff' },
              r2: { image: 'marker2.png', path: 'marker2', x: 3, rotation: 15 },
            },
            same: { marker: { image: 'marker.png' }, m2: { name: 'marker2', image: 'marker2.png' }, marker2: { image: 'marker2.png', path: 'marker2' } },
            dark: { marker: { image: 'marker.png' } },
            tint: { t: { image: 'marker.png' } },
            meshslot: {
              m: { type: 'mesh', image: 'block.png', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices: [-6, -4, 6, -4, 6, 4, -6, 4] },
            },
            seq: { glint_: { sequence: { count: 3, start: 1, digits: 4, setup: 0 }, x: 1, color: '80ff80ff' } },
            trackslot: { track: { type: 'path', vertexCount: 6, vertices: [0, 0, 10, 10, 20, 10, 30, 0, 40, -10, 50, -10] } },
          },
          zeta: {
            bones: ['c'],
            attachments: { meshslot: { lz: { type: 'linkedmesh', source: 'm', skin: 'default', slot: 'meshslot', timelines: true, image: 'marker.png' } } },
          },
          alpha: {
            ik: ['ikc'],
            attachments: {
              otherslot: {
                l2: { type: 'linkedmesh', name: 'ln', source: 'm', skin: 'default', slot: 'meshslot', timelines: false, image: 'marker.png', path: 'marker2', color: '112233ff' },
                l3: { type: 'mesh', source: 'm', skin: 'default', slot: 'meshslot', path: 'glint_', sequence: { count: 3, digits: 4 }, width: 8, height: 8 },
              },
            },
          },
          mid: { bones: ['c'], ik: ['ikc'], transform: ['tc'], path: ['pc'], physics: ['ph'], slider: ['sl'], attachments: {} },
        },
        constraints: [
          { type: 'ik', name: 'ikc', bones: ['a'], target: 'c', scaleY: 'uniform', mix: 0.5, softness: 2, bendPositive: false, compress: true, stretch: true, skin: true },
          {
            type: 'transform', name: 'tc', bones: ['b'], source: 'd', properties: { rotate: { to: { rotate: { max: 10, scale: 1, offset: 0 } } } },
            localSource: true, localTarget: true, additive: true, clamp: true, rotation: 10, x: 1, y: 2, scaleX: 0.1, scaleY: 0.2, shearY: 3,
            mixRotate: 0.5, mixX: 0.5, mixY: 0.4, mixScaleX: 0.3, mixScaleY: 0.2, mixShearY: 0.1, skin: true,
          },
          {
            type: 'path', name: 'pc', bones: ['b'], slot: 'trackslot', positionMode: 'fixed', spacingMode: 'fixed', rotateMode: 'chain',
            rotation: 5, position: 3, spacing: 2, mixRotate: 0.5, mixX: 0.5, mixY: 0.5, skin: true,
          },
          { type: 'slider', name: 'sl', animation: 'idle', additive: true, loop: true, mix: 0.5, bone: 'd', property: 'x', from: 0, to: 0, scale: 2, max: 10, local: true, skin: true },
          { type: 'slider', name: 'sl2', animation: 'idle', mix: 0.25, time: 0.25 },
          {
            type: 'physics', name: 'ph', bone: 'c', scaleY: 'volume', x: 0.5, y: 0, rotate: 0.3, scaleX: 0, shearX: 0.1, limit: 1000, fps: 30,
            inertia: 0.4, strength: 90, damping: 0.8, mass: 2, wind: 1, gravity: 2, mix: 0.7, inertiaGlobal: true, strengthGlobal: true,
            dampingGlobal: true, massGlobal: true, windGlobal: true, gravityGlobal: true, mixGlobal: true, skin: true,
          },
        ],
        events: { hit: { int: 3, float: 1.5, string: 's', audio: 'a.ogg', volume: 0.5, balance: -0.5 }, bare: {}, zed: { float: 0.1 } },
      },
      null,
      2,
    )}\n`,
  );
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify(
      {
        spec: 'rigc-motion/1',
        archetype: 'records',
        cut: 'records',
        easings: {},
        setup: { tint: { attachment: 't', color: [0.5, 0.25, 1, 0.8] }, otherslot: { attachment: null } },
        physics: {
          tp: { bone: 'a', x: 0.5, y: 0, rotate: 1, scaleX: 0, inertia: 0.5, limit: 4000, fps: 60, strength: 80, damping: 0.85, mass: 1, wind: 0, gravity: 1, mix: 1 },
          tq: { bone: 'b', rotate: 2, inertia: 0.3, limit: 900, fps: 30 },
        },
        animations: { idle: { duration: 1, tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }], ...anim } },
      },
      null,
      2,
    )}\n`,
  );
  return { dirs: { dir, rigPath, outDir: join(dir, 'spine') }, motionPath };
}

/** The records probe's own `idle`, which its sliders apply. */
const ANIMATIONS_PROBE_IDLE = { duration: 1, tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };

/**
 * One animation of the records probe keying every group `readAnimation` reads,
 * the tracks in an order that is not the file's: a slot, a motion-table
 * physics constraint, a bone held under a named easing, the physics timeline
 * that names no constraint, a bone moving under the same easing, a rig physics
 * constraint, a path and a slider; an ik timeline that states no flag; a
 * transform, a deform, a sequence, a draw-order key whose moves are stated in
 * the reverse of setup order, and two events.
 */
const EVERY_GROUP_ANIMATION = {
  duration: 1,
  tracks: [
    { slot: 'tint', property: 'alpha', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.5] }] },
    { physics: 'tq', property: 'strength', keys: [{ t: 0, v: [100] }, { t: 1, v: [50] }] },
    { bone: 'a', property: 'rotate', keys: [{ t: 0, v: [5], ease: 'glide' }, { t: 1, v: [5] }] },
    { physics: '*', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.5] }] },
    { bone: 'b', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'glide' }, { t: 1, v: [10] }] },
    { physics: 'ph', property: 'wind', keys: [{ t: 0, v: [1] }, { t: 1, v: [3] }] },
    { path: 'pc', property: 'position', keys: [{ t: 0, v: [0] }, { t: 1, v: [4] }] },
    { slider: 'sl2', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.5] }] },
  ],
  ik: [{ constraint: 'ikc', keys: [{ t: 0, mix: 1 }, { t: 1, mix: 0.5 }] }],
  transform: [{ constraint: 'tc', keys: [{ t: 0, mixRotate: 1 }, { t: 1, mixRotate: 0.5 }] }],
  deform: [{ slot: 'meshslot', attachment: 'm', keys: [{ t: 0, vertices: [1, 1] }, { t: 1, vertices: [2, 2] }] }],
  sequence: [{ slot: 'seq', attachment: 'glint_', keys: [{ t: 0, mode: 'loop', delay: 0.1 }] }],
  drawOrder: [{ t: 0, offsets: [{ slot: 'trackslot', offset: -1 }, { slot: 'plain', offset: 1 }] }, { t: 1 }],
  events: [{ t: 0, name: 'hit' }, { t: 1, name: 'bare' }],
};

export { ANIMATIONS_PROBE_IDLE, EVERY_GROUP_ANIMATION, writeModelRecordsProbe };
