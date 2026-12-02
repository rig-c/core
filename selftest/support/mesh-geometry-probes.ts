import { Skeleton, MeshAttachment } from '@esotericsoftware/spine-core';

/**
 * Start index of each vertex's run inside a weighted `vertices` array.
 *
 * ⚠️ The encoding is `boneCount, (boneIndex, bindX, bindY, weight) × n` repeated,
 * with no marker and no fixed stride — so a mutant that wants "the first weight
 * of the second vertex" has to walk the run to find it. Writing the index as a
 * literal is how a suite comes to depend on one fixture's exact geometry.
 */
function weightRuns(vertices: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < vertices.length; ) {
    out.push(i);
    i += 1 + vertices[i] * 4;
  }
  return out;
}

/** The world x, y of one vertex of a slot's mesh, with the deform applied. */
function worldVertex(skeleton: Skeleton, slotName: string, vertex: number): [number, number] {
  const slot = skeleton.slots.find((s) => s.data.name === slotName)!;
  const attachment = slot.appliedPose.attachment;
  if (!(attachment instanceof MeshAttachment)) throw new Error(`slot "${slotName}" shows no mesh`);
  const world = new Array<number>(attachment.worldVerticesLength).fill(0);
  attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, world, 0, 2);
  return [world[vertex * 2], world[vertex * 2 + 1]];
}

const A39 = 'A39_DEFORM_KEEPS_TRIANGLE_WINDING';

/** One emitted mesh, read back off the skeleton JSON rigc wrote. */
interface EmittedMesh {
  slot: string;
  name: string;
  hull: number;
  edges: number[] | undefined;
  triangles: number[];
  vertexCount: number;
  width: number;
  height: number;
}

function emittedMeshes(skeletonText: string): EmittedMesh[] {
  const skeleton = JSON.parse(skeletonText) as {
    skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }>;
  };
  const out: EmittedMesh[] = [];
  for (const skin of skeleton.skins) {
    for (const [slot, placeholders] of Object.entries(skin.attachments)) {
      for (const [name, att] of Object.entries(placeholders)) {
        if (att.type !== 'mesh') continue;
        out.push({
          slot,
          name,
          hull: att.hull as number,
          edges: att.edges as number[] | undefined,
          triangles: att.triangles as number[],
          vertexCount: (att.uvs as number[]).length / 2,
          width: att.width as number,
          height: att.height as number,
        });
      }
    }
  }
  return out;
}

/**
 * An unweighted `cols`x`rows` grid over the probe's 12x8 `block.png`, in the
 * order asked for. `row-major` is how a table of columns and rows is naturally
 * written and is what Spine's hull rule cannot describe once the grid has an
 * interior; `outline-first` walks the top row, the right column, the bottom row
 * and the left column, then lists the interior row-major.
 */
function gridMesh(cols: number, rows: number, order: 'row-major' | 'outline-first', width = 12, height = 8): Record<string, unknown> {
  const id = (c: number, r: number): number => r * cols + c;
  const uvs: number[] = [];
  const vertices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      uvs.push(c / (cols - 1), r / (rows - 1));
      vertices.push(-width / 2 + (c * width) / (cols - 1), height / 2 - (r * height) / (rows - 1));
    }
  }
  const triangles: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      triangles.push(id(c, r), id(c, r + 1), id(c + 1, r + 1), id(c, r), id(c + 1, r + 1), id(c + 1, r));
    }
  }
  if (order === 'row-major') return { type: 'mesh', image: 'block.png', uvs, vertices, triangles };
  const perimeter: number[] = [];
  for (let c = 0; c < cols; c++) perimeter.push(id(c, 0));
  for (let r = 1; r < rows; r++) perimeter.push(id(cols - 1, r));
  for (let c = cols - 2; c >= 0; c--) perimeter.push(id(c, rows - 1));
  for (let r = rows - 2; r >= 1; r--) perimeter.push(id(0, r));
  const seen = new Set(perimeter);
  const sequence = [...perimeter, ...[...Array(cols * rows).keys()].filter((v) => !seen.has(v))];
  const position = new Map(sequence.map((old, i) => [old, i]));
  return {
    type: 'mesh',
    image: 'block.png',
    uvs: sequence.flatMap((old) => [uvs[2 * old], uvs[2 * old + 1]]),
    vertices: sequence.flatMap((old) => [vertices[2 * old], vertices[2 * old + 1]]),
    triangles: triangles.map((v) => position.get(v)!),
  };
}

export { weightRuns, worldVertex, A39, emittedMeshes, gridMesh };
