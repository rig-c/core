import { numbers, type JsonObject } from './json.ts';

/**
 * Spine's flat weight run back into one `{bone, x, y, weight}` list per vertex.
 *
 * 🔒 Inverts `encodeNamedWeights`, and the inversion is **by name** for exactly
 * the reason that function encodes by name: the run holds positions in the
 * EMITTED bone array, a list no spec writes, so a decompiled `vertices` run
 * would rebind every vertex the moment a bone moved in the array (issue #45).
 * The names are the join key on both sides.
 */
function decodeWeights(vertices: readonly number[], boneNames: readonly string[]): Array<Array<Record<string, unknown>>> {
  const out: Array<Array<Record<string, unknown>>> = [];
  let i = 0;
  while (i < vertices.length) {
    const count = vertices[i++];
    const vertex: Array<Record<string, unknown>> = [];
    for (let k = 0; k < count; k++) {
      vertex.push({ bone: boneNames[vertices[i]], x: vertices[i + 1], y: vertices[i + 2], weight: vertices[i + 3] });
      i += 4;
    }
    out.push(vertex);
  }
  return out;
}

/**
 * The vertex array, as one of the two encodings `readVertices` decides between.
 *
 * Inverts `buildVertexGeometry` / `encodeNamedWeights`: the run is unweighted
 * when it is exactly as long as the coordinate count the attachment declares,
 * and a weight run otherwise. That length comparison is the parser's own.
 */
export function attachmentGeometry(
  rawVertices: unknown,
  declaredPairs: number | undefined,
  boneNames: readonly string[],
): JsonObject {
  const vertices = numbers(rawVertices);
  if (vertices === undefined) return {};
  if (declaredPairs !== undefined && vertices.length === declaredPairs * 2) return { vertices };
  return { weights: decodeWeights(vertices, boneNames) };
}

/**
 * Why a `sequence` block cannot be carried as written, or `null` when it can —
 * the rig spec's own refusals (`checkRigSequence`), stated about a file.
 *
 * Every one of them is a series the parser loads into something other than
 * what the file says (issue #729): no `count` is 0 regions, a `setup` past the
 * end is clamped, a fraction names a region like `stem1.5`.
 */
export function sequenceBlockRefusal(seq: unknown): string | null {
  if (typeof seq !== 'object' || seq === null || Array.isArray(seq)) {
    return 'a sequence is an object of `count`, `start`, `digits` and `setup`';
  }
  const block = seq as JsonObject;
  if (block.count === undefined) {
    return 'it states no `count`, and `readSequence` reads 0 — the attachment loads holding no region and draws nothing';
  }
  for (const [field, min] of [['count', 1], ['start', 0], ['digits', 0], ['setup', 0]] as const) {
    const value = block[field];
    if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value) || value < min)) {
      return `\`${field}\` is ${JSON.stringify(value)}, and the rig spec takes a whole number of at least ${min} there`;
    }
  }
  if (typeof block.setup === 'number' && block.setup >= (block.count as number)) {
    return `\`setup\` ${block.setup} is past the end of a ${String(block.count)}-frame series, and \`Sequence.resolveIndex\` clamps it to the last frame`;
  }
  return null;
}
