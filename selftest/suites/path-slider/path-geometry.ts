import { writeProbeRig } from '../../support/probe-rig.ts';
import { PATH_LENGTH_OPEN_VERTICES } from '../../support/rig-fixture-variants.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { posableFromText } from '../../../src/render.ts';
import { PathAttachment, Skeleton, Physics, PathConstraint } from '@esotericsoftware/spine-core';

/** A closed path of four curves, in the 3K point encoding, deliberately asymmetric. */
export const PATH_LENGTH_CLOSED_VERTICES = [
  -200, -40, -200, 40, -200, 120,
  -40, 240, 40, 240, 120, 240,
  280, 80, 280, 0, 280, -80,
  80, -200, 0, -200, -120, -200,
];

/** The probe rig one of those two paths makes, with a path constraint that poses it. */
function pathLengthRig(closed: boolean): Record<string, unknown> {
  return {
    bones: [
      { name: 'root' },
      { name: 'rider', parent: 'root', x: 0, y: 0, length: 20 },
    ],
    slots: [
      { name: 'track', bone: 'root', attachment: 'track' },
      { name: 'block', bone: 'rider', attachment: 'block' },
    ],
    skins: {
      default: {
        track: {
          track: {
            type: 'path',
            ...(closed ? { closed: true } : {}),
            vertexCount: 12,
            vertices: closed ? PATH_LENGTH_CLOSED_VERTICES : PATH_LENGTH_OPEN_VERTICES,
          },
        },
        block: { block: { image: 'block.png' } },
      },
    },
    constraints: [
      {
        name: 'ride',
        type: 'path',
        bones: ['rider'],
        slot: 'track',
        positionMode: 'percent',
        spacingMode: 'percent',
        rotateMode: 'tangent',
        position: 0.25,
      },
    ],
  };
}

/** A motion spec whose only track drives that constraint's position. */
const PATH_LENGTH_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'static_probe',
  cut: 'static_probe',
  easings: {},
  animations: {
    move: {
      duration: 1,
      loop: false,
      tracks: [{ path: 'ride', property: 'position', keys: [{ t: 0, v: [0] }, { t: 1, v: [0.5] }] }],
    },
  },
};

/**
 * The float the file carries for `n`: since issue #716 every emitted number is
 * the shortest name of its float32, so an emitted length and a measured one
 * agree exactly when they land on the same float. Compared as floats rather
 * than as text so the compiler's formatter is not what judges its own output.
 */
export function pathFloat(n: number): number {
  return Math.fround(n);
}

/** The sampler rigc ran until #560, kept as the thing the controls must NOT read back. */
export function chordCurveLengths(chain: number[], samples: number): number[] {
  const out: number[] = [];
  let total = 0;
  for (let c = 0; c + 6 < chain.length - 1; c += 6) {
    const x1 = chain[c];
    const y1 = chain[c + 1];
    const cx1 = chain[c + 2];
    const cy1 = chain[c + 3];
    const cx2 = chain[c + 4];
    const cy2 = chain[c + 5];
    const x2 = chain[c + 6];
    const y2 = chain[c + 7];
    let px = x1;
    let py = y1;
    for (let s = 1; s <= samples; s++) {
      const t = s / samples;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const d = 3 * u * t * t;
      const e = t * t * t;
      const x = a * x1 + b * cx1 + d * cx2 + e * x2;
      const y = a * y1 + b * cy1 + d * cy2 + e * y2;
      total += Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    out.push(total);
  }
  return out;
}

/** What one path fixture gives a control: what rigc wrote, and what the runtime says. */
interface PathLengthReading {
  /** The `lengths` array rigc emitted. */
  emitted: number[];
  /** The path attachment's own `vertexCount`, as the emitted file states it. */
  vertexCount: number;
  /**
   * The emitted vertices. The fixture's path slot hangs off `root` at the origin
   * with no rotation, so these ARE the world points the compiler measured — which
   * is what lets a control recompute the emitted figure exactly rather than to a
   * tolerance the runtime's own posed shear would set.
   */
  vertices: number[];
  /** `PathConstraint.curves` off a posed skeleton with `constantSpeed` forced on. */
  curves: number[];
  /** The world chain the runtime measured those `curves` from. */
  world: number[];
  /** `PathAttachment.worldVerticesLength`, read off the loaded attachment. */
  worldVerticesLength: number;
}

/**
 * Compile one path fixture and read both sides of the comparison off it.
 *
 * `constantSpeed` is forced ON after the parse, because the two branches of
 * `computeWorldPositions` are exactly "read the stored `lengths`" and "measure
 * them", and only the second one leaves the runtime's own arithmetic somewhere a
 * control can see it.
 */
export function readPathLengths(closed: boolean): PathLengthReading {
  const dirs = writeProbeRig(pathLengthRig(closed));
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(PATH_LENGTH_MOTION, null, 2)}\n`);
  const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  const skeleton = JSON.parse(built.skeletonText) as {
    skins: Array<{
      name: string;
      attachments: Record<string, Record<string, { lengths?: number[]; vertexCount?: number; vertices?: number[] }>>;
    }>;
  };
  const attachment = skeleton.skins.find((skin) => skin.name === 'default')!.attachments.track.track;
  const data = posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data;
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      if (entry.attachment instanceof PathAttachment) entry.attachment.constantSpeed = true;
    }
  }
  const posed = new Skeleton(data);
  posed.setupPose();
  posed.update(0);
  posed.updateWorldTransform(Physics.reset);
  const constraint = posed.findConstraint('ride', PathConstraint)!;
  const loaded = constraint.slot.appliedPose.attachment as PathAttachment;
  return {
    emitted: attachment.lengths ?? [],
    vertexCount: attachment.vertexCount ?? 0,
    vertices: attachment.vertices ?? [],
    curves: constraint.curves.slice(),
    world: constraint.world.slice(),
    worldVerticesLength: loaded.worldVerticesLength,
  };
}
