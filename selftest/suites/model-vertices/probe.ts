import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { type ModelBinding } from '../../../src/model.ts';

/** A one-rig probe with a weighted mesh, bounding box, clipping polygon and path, for `MV06`–`MV08`. */
export function writeModelVerticesProbe(boneOrder: 'ab' | 'ba' = 'ab'): ProbeDirs {
  const a = { name: 'a', parent: 'root', x: 10, y: 5, rotation: 30, scaleX: 1.5 };
  const b = { name: 'b', parent: 'root', x: -8, y: 3, rotation: -20, scaleY: 0.8, shearX: 5 };
  const pair = (x: number, y: number, w: number): ModelBinding[] => [
    { bone: 'a', x, y, weight: w },
    { bone: 'b', x: -y, y: x, weight: 1 - w },
  ];
  return writeProbeRig({
    bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, ...(boneOrder === 'ab' ? [a, b] : [b, a])],
    skins: {
      default: {
        block: {
          block: {
            type: 'mesh',
            image: 'block.png',
            uvs: [0, 0, 1, 0, 1, 1, 0, 1],
            triangles: [0, 1, 2, 0, 2, 3],
            weights: [pair(-6, -4, 0.25), pair(6, -4, 0.5), pair(6, 4, 0.75), pair(-6, 4, 0.125)],
          },
        },
        marker: {
          marker: { image: 'marker.png' },
          box: { type: 'boundingbox', vertexCount: 3, weights: [[{ bone: 'a', x: 0, y: 0, weight: 1 }], [{ bone: 'a', x: 5, y: 0, weight: 1 }], [{ bone: 'a', x: 0, y: 5, weight: 1 }]] },
          clip: { type: 'clipping', vertexCount: 3, vertices: [0, 0, 7, 0, 0, 7], end: 'marker', convex: true, inverse: true },
          track: {
            type: 'path',
            vertexCount: 6,
            weights: [pair(0, 0, 0.5), pair(4, 2, 0.5), pair(8, 2, 0.5), pair(12, 0, 0.5), pair(16, -2, 0.5), pair(20, -2, 0.5)],
          },
        },
      },
    },
  });
}

export type VertexReporter = (name: string, ok: boolean, detail: string, why: string) => void;
