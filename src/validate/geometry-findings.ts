import type { RawLinkedMesh } from './attachments.ts';

/** A33's kept clauses over one polygon's vertex run, in the order it printed them (`spinePolygonFacts`). */
export function polygonRunFindings(what: string, att: { worldVerticesLength: number; bones: ArrayLike<number> | null; vertices: ArrayLike<number> }, bones: number): string[] {
  const out: string[] = [];
  const length = att.worldVerticesLength;
  const vertexCount = length / 2;
  if (!att.bones) {
    if (att.vertices.length !== length) {
      out.push(
        `${what} declares ${vertexCount} vertices but holds ${att.vertices.length} unweighted numbers ` +
          `(expected ${length}); the parser reads that mismatch as a weighted run`,
      );
    }
    return out.length > 0 ? out : nonFiniteVertex(what, att.vertices);
  }
  // Weighted: `bones` is boneCount, (index × boneCount), repeated, and
  // `vertices` holds x, y, weight per binding.
  let decoded = 0;
  let bindings = 0;
  let ok = true;
  let nonIntegerIndex: string | undefined;
  for (let i = 0; i < att.bones.length; decoded++) {
    const count = att.bones[i++];
    if (!Number.isInteger(count) || count < 1 || i + count > att.bones.length) {
      out.push(`${what} vertex ${decoded} claims ${count} bone(s); the run is malformed`);
      ok = false;
      break;
    }
    for (let k = 0; k < count; k++, i++) {
      const index = att.bones[i];
      if (index < 0 || index >= bones) {
        out.push(`${what} vertex ${decoded} references bone index ${index}`);
        ok = false;
      } else if (!Number.isInteger(index)) {
        nonIntegerIndex ??= `${what} vertex ${decoded} references bone index ${index}; expected an integer in 0..${bones - 1}`;
      }
    }
    bindings += count;
  }
  if (!ok) return out;
  if (decoded !== vertexCount) out.push(`${what} declares ${vertexCount} vertices and its weighted run decodes to ${decoded}`);
  if (att.vertices.length !== bindings * 3) out.push(`${what} has ${bindings} binding(s) and ${att.vertices.length} weight numbers (expected ${bindings * 3})`);
  if (out.length > 0) return out;
  return nonIntegerIndex === undefined ? nonFiniteVertex(what, att.vertices) : [nonIntegerIndex];
}

function nonFiniteVertex(what: string, values: ArrayLike<number>): string[] {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      return [`${what} loaded vertices[${i}] as ${values[i]}; expected a finite stored coordinate or weight`];
    }
  }
  return [];
}

/**
 * A44's kept clause: a link that states geometry of its own. 🚨 The one shape
 * the parser reads in SILENCE. `readAttachment` returns from the `source`
 * branch at `SkeletonJson.js:586`, before `map.uvs` is touched at all, so
 * `uvs`, `triangles`, `vertices`, `hull` and `edges` written on a link are read
 * by nothing — and `setSourceMesh` then fills the attachment with the SOURCE's
 * arrays. The file says one mesh and every runtime draws another.
 */
export function linkGeometryFinding(join: string, link: RawLinkedMesh, drawn: { worldVerticesLength: number; triangles: ArrayLike<number> } | undefined): string {
  const [skinName, slotName, placeholder] = join.split('\u0000');
  const at = `skin ${JSON.stringify(skinName)} slot ${JSON.stringify(slotName)} placeholder ${JSON.stringify(placeholder)}`;
  const keys = link.geometry.map((key) => JSON.stringify(key)).join(', ');
  // Where the parser looks for `source`, with the two defaults spelled out:
  // an omitted `skin` is the DEFAULT skin rather than this attachment's own
  // (`:429`), and an omitted `slot` IS this attachment's own (`:573-579`).
  const where =
    `skin ${JSON.stringify(link.skin ?? 'default')}${link.skin === undefined ? ' (the default skin, because no "skin" was stated — never the skin this attachment is written in)' : ''} ` +
    `slot ${JSON.stringify(link.slot ?? slotName)}${link.slot === undefined ? ' (this attachment\'s own, because no "slot" was stated)' : ''}`;
  // What the author's own keys describe, printed only when both are
  // readable — the shape the file states, beside the shape it draws.
  const states =
    link.statedVertices === undefined || link.statedTriangles === undefined
      ? ''
      : ` (${link.statedVertices} vertices and ${link.statedTriangles} triangles)`;
  const loaded =
    drawn === undefined
      ? 'what it loaded is not shown here because the round trip produced no attachment for it (A00 owns that)'
      : `it loaded ${drawn.worldVerticesLength / 2} vertices and ${drawn.triangles.length / 3} triangles`;
  return (
    `${at} links to ${JSON.stringify(link.source)} and states ${keys}${states}, and a linked mesh has no geometry of ` +
    'its own. The parser returns from the `source` branch before `readVertices` ' +
    `(\`SkeletonJson.ts:582-586\`), so ${link.geometry.length === 1 ? 'that key is' : 'those keys are'} read by ` +
    `nothing at all: what this attachment draws is the geometry of ${JSON.stringify(link.source)} in ${where}, and ` +
    `${loaded}. Remove ${link.geometry.length === 1 ? 'it' : 'them'}, or remove "source" and author this as a ` +
    'mesh of its own.'
  );
}
