import { findSelfIntersection, signedArea } from '../mesh/polygon.ts';
import { addedEdges, addedEdgesByString, auditedAdded } from './edges.ts';
import type { Chord, ChordsFor, EdgeSetAudit, Removal, Work } from './state.ts';

// Receive the clipper from the entry point to keep this module independent of the mesh barrel.
type Clip = (polygon: Array<[number, number]>) => number[] | string;

/**
 * One removal made on `work`'s triangles: the triangles after it — every triangle not touching `v` as it was, the
 * same tuple, then the hole's new ones, `fresh` — or the structural reason it cannot be made.
 */
function removalStep(clip: Clip, work: Work, v: number, chords: readonly Chord[] = []): { triangles: Array<[number, number, number]>; fresh: Array<[number, number, number]> } | { blocked: string } {
  const star = work.triangles.filter((t) => t.includes(v));
  const next = new Map<number, number>();
  const incoming = new Set<number>();
  for (const t of star) {
    const k = t.indexOf(v);
    const a = t[(k + 1) % 3];
    const b = t[(k + 2) % 3];
    if (next.has(a) || incoming.has(b)) return { blocked: `retriangulation: vertex ${v}'s triangles do not form one fan` };
    next.set(a, b);
    incoming.add(b);
  }
  const heads = [...next.keys()].filter((a) => !incoming.has(a));
  const boundary = heads.length === 1;
  if (heads.length > 1) return { blocked: `retriangulation: vertex ${v}'s triangles do not form one fan` };
  let at = boundary ? heads[0] : Math.min(...next.keys());
  const ring = [at];
  for (;;) {
    const to = next.get(at);
    if (to === undefined || to === ring[0]) break;
    ring.push(to);
    at = to;
    if (ring.length > next.size + 1) return { blocked: `retriangulation: vertex ${v}'s link does not close` };
  }
  if (ring.length !== (boundary ? next.size + 1 : next.size)) return { blocked: `retriangulation: vertex ${v}'s triangles do not form one fan` };
  const rest = work.triangles.filter((t) => !t.includes(v));
  const fresh: Array<[number, number, number]> = [];
  if (ring.length >= 3 && chords.length > 0) {
    const poly = ring.map((id): [number, number] => [work.pos[id][0], work.pos[id][1]]);
    if (findSelfIntersection(poly) !== null) return { blocked: `retriangulation: the hole vertex ${v} leaves is not a strictly simple polygon` };
    const pieces = chordPieces(work, v, ring, poly, chords);
    if ('blocked' in pieces) return pieces;
    for (const piece of pieces.pieces) {
      const pp = piece.map((id): [number, number] => [work.pos[id][0], work.pos[id][1]]);
      const tris = clip(pp);
      if (typeof tris === 'string') return { blocked: `retriangulation: the hole vertex ${v} leaves does not ear-clip on the side of a line's chord (${tris})` };
      for (let i = 0; i < tris.length; i += 3) fresh.push([piece[tris[i]], piece[tris[i + 1]], piece[tris[i + 2]]]);
    }
  } else if (ring.length >= 3) {
    const poly = ring.map((id): [number, number] => [work.pos[id][0], work.pos[id][1]]);
    if (findSelfIntersection(poly) !== null) return { blocked: `retriangulation: the hole vertex ${v} leaves is not a strictly simple polygon` };
    const tris = clip(poly);
    if (typeof tris === 'string') return { blocked: `retriangulation: the hole vertex ${v} leaves does not ear-clip (${tris})` };
    for (let i = 0; i < tris.length; i += 3) fresh.push([ring[tris[i]], ring[tris[i + 1]], ring[tris[i + 2]]]);
  } else if (!boundary) {
    return { blocked: `retriangulation: vertex ${v} has fewer than three neighbours` };
  }
  return { triangles: [...rest, ...fresh], fresh };
}

/**
 * Issue #1326: the hole `v` leaves cut along each chord in turn, so that each chord is a side of a piece and the pieces'
 * ear-clipped triangles hold it as an edge — or the line refusal naming the chord when it is not a diagonal of the
 * hole: its ends are not in one piece, or a piece it makes is not strictly simple or does not turn as the hole turns
 * (the chord leaves the hole, or runs through a vertex of it). A chord that is already a side is left as it is.
 */
function chordPieces(work: Work, v: number, ring: readonly number[], poly: ReadonlyArray<readonly [number, number]>, chords: readonly Chord[]): { pieces: number[][] } | { blocked: string } {
  const turn = Math.sign(signedArea(poly.map((q): [number, number] => [q[0], q[1]])));
  const unjoinable = (ch: Chord): { blocked: string } => ({
    blocked: `line "${ch.line}" (a): the kept line vertices ${ch.a}–${ch.c} on either side of vertex ${v} cannot be joined — the chord is not a diagonal of the hole ${v} leaves`,
  });
  const pieces: number[][] = [[...ring]];
  for (const ch of chords) {
    const k = pieces.findIndex((pc) => pc.includes(ch.a) && pc.includes(ch.c));
    if (k === -1) return unjoinable(ch);
    const pc = pieces[k];
    const ia = pc.indexOf(ch.a);
    const ic = pc.indexOf(ch.c);
    const lo = Math.min(ia, ic);
    const hi = Math.max(ia, ic);
    if (hi - lo === 1 || (lo === 0 && hi === pc.length - 1)) continue;
    const one = pc.slice(lo, hi + 1);
    const two = [...pc.slice(hi), ...pc.slice(0, lo + 1)];
    for (const piece of [one, two]) {
      const pp = piece.map((id): [number, number] => [work.pos[id][0], work.pos[id][1]]);
      if (Math.sign(signedArea(pp)) !== turn || findSelfIntersection(pp) !== null) return unjoinable(ch);
    }
    pieces.splice(k, 1, one, two);
  }
  return { pieces };
}

/** `removalStep` with the edges it adds: those of the hole's new triangles no triangle before it holds, in their order. */
export function removalOf(clip: Clip, work: Work, v: number, audit: EdgeSetAudit | null = null, chordsFor: ChordsFor = null): Removal {
  const step = removalStep(clip, work, v, chordsFor === null ? [] : chordsFor(v, new Set()));
  if ('blocked' in step) return step;
  const old = work.triangles;
  const n = work.alive.length;
  return { triangles: step.triangles, added: () => auditedAdded(audit, `removing ${v}`, addedEdges(old, step.fresh, n), () => addedEdgesByString(old, step.fresh)) };
}

/**
 * Several boundary vertices removed one after another as one operation (issue #1279): the working triangles after
 * the last and the edges they hold that the triangles before the first did not, in the order they appear — or the
 * structural reason one of the removals cannot be made. The outline loses the run and gains the chord from the
 * vertex before it to the vertex after it; nothing is measured in between.
 */
export function runRemovalOf(clip: Clip, work: Work, vertices: readonly number[], audit: EdgeSetAudit | null = null, chordsFor: ChordsFor = null): Removal {
  const was = work.triangles;
  // Issue #1307: each removal's own added edges are never read here, so none is built; what the run adds is read off
  // the triangles its removals made. A triangle of `after` that no removal made is the same tuple as one of `was`
  // (`removalStep` keeps every untouched triangle as it was), so every edge it holds is old and it adds nothing.
  const made = new Set<readonly number[]>();
  let after: Array<[number, number, number]>;
  const gone = new Set<number>();
  try {
    for (const v of vertices) {
      const step = removalStep(clip, work, v, chordsFor === null ? [] : chordsFor(v, gone));
      gone.add(v);
      if ('blocked' in step) return step;
      for (const t of step.fresh) made.add(t);
      work.triangles = step.triangles;
    }
    after = work.triangles;
  } finally {
    work.triangles = was;
  }
  const n = work.alive.length;
  const label = `removing ${vertices.join(', ')} as one boundary run`;
  return { triangles: after, added: () => auditedAdded(audit, label, addedEdges(was, after.filter((t) => made.has(t)), n), () => addedEdgesByString(was, after)) };
}
