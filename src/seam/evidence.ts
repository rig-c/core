import { resolveFlagPairs } from '../pair_entry.ts';
import type { Piece } from '../render_shared.ts';
import { SeamError, type SeamFrame, type SeamPair } from './types.ts';

/**
 * `--seam`'s value — `<slot>:<slot>[,<slot>:<slot>…]` — read against the
 * skeleton's slots, or refused naming the entry: an empty entry, one with no
 * `:` or no `:` split into two known slots, an ambiguous `:` split (naming each
 * reading), an empty name, a slot the skeleton does not have (with the slots it
 * does), a slot paired with itself (a seam is between two drawings), and a pair
 * named twice in either order (the reading is symmetric, so `b:a` is the pair
 * `a:b` again).
 */
export function readSeamPairs(raw: string, slots: readonly string[]): SeamPair[] {
  const resolved = resolveFlagPairs(
    raw,
    slots,
    {
      flag: '--seam',
      form: '<slot>:<slot>[,<slot>:<slot>…]',
      noun: 'slots',
      emptyRoles: ['first slot', 'second slot'],
      unknownRoles: ['slot', 'slot'],
    },
    (message) => new SeamError(message),
  );
  const pairs = resolved.map(([a, b]) => ({ a, b }));
  checkPairs(pairs);
  return pairs;
}

export function checkPairs(pairs: readonly SeamPair[]): void {
  for (const [i, pair] of pairs.entries()) {
    if (pair == null) throw new SeamError(`--seam: entry ${i} is missing — expected two slots`);
    const { a, b } = pair;
    if (typeof a !== 'string' || !a.trim()) throw new SeamError(`--seam: entry ${i} needs a non-empty first slot, got ${JSON.stringify(a)}`);
    if (typeof b !== 'string' || !b.trim()) throw new SeamError(`--seam: entry ${i} needs a non-empty second slot, got ${JSON.stringify(b)}`);
    if (a === b) throw new SeamError(`--seam: entry ${i} pairs slot "${a}" with itself — a seam is between two slots' drawings`);
    const again = pairs.findIndex((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
    if (again < i) throw new SeamError(`--seam: entry ${i} names "${a}:${b}" again — entry ${again} already reads "${pairs[again].a}:${pairs[again].b}", and the reading is the same both ways`);
  }
}

/** Indexed reads also visit holes. Both ordinary arrays and typed arrays occur in posed meshes. */
export function checkCoordinates(label: string, xy: ArrayLike<number>, expected?: number): void {
  if (!Number.isSafeInteger(xy?.length) || xy.length < 6 || xy.length % 2 || (expected !== undefined && xy.length !== expected)) {
    throw new SeamError(`${label} length ${xy?.length}: expected ${expected === undefined ? 'at least three coordinate pairs' : expected + ' coordinates'}`);
  }
  for (let i = 0; i < xy.length; i++) {
    if (!Number.isFinite(xy[i])) throw new SeamError(`${label}[${i}] is ${xy[i]}: expected a finite coordinate`);
  }
}

export function checkTriangles(label: string, triangles: ArrayLike<number>, count: number): void {
  if (!Number.isSafeInteger(triangles?.length) || triangles.length < 3 || triangles.length % 3) {
    throw new SeamError(`${label} length ${triangles?.length}: expected one or more index triplets`);
  }
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i];
    if (!Number.isInteger(v) || v < 0 || v >= count) throw new SeamError(`${label}[${i}] is ${v}: expected a vertex index in [0, ${count})`);
  }
}

/** Every fragment can change visibility or attribution, including a third slot. */
export function checkPieces(label: string, pieces: readonly Piece[]): void {
  for (const [i, piece] of pieces.entries()) {
    if (piece == null) throw new SeamError(`${label} pieces[${i}] is missing: expected a drawing`);
    const name = `${label} slot "${piece.slot}"`;
    // A clip can remove every triangle of an unrelated slot. Its empty
    // source and draw buffers are complete evidence of zero coverage.
    if (piece.kind === 'mesh' && piece.source && piece.triangles.length === 0 && piece.world.length === 0 &&
        piece.uvs.length === 0 && piece.source.world.length === 0 && piece.source.uvs.length === 0) continue;
    checkCoordinates(`${name} world`, piece.world, piece.kind === 'region' ? 8 : undefined);
    checkCoordinates(`${name} uvs`, piece.uvs, piece.world.length);
    if (!Number.isFinite(piece.tint[3])) throw new SeamError(`${name} tint alpha is ${piece.tint[3]}: expected finite alpha`);
    if (piece.kind === 'mesh') {
      checkTriangles(`${name} triangles`, piece.triangles, piece.world.length / 2);
      if (piece.source) {
        checkCoordinates(`${name} source world`, piece.source.world, piece.triangles.length * 2);
        checkCoordinates(`${name} source uvs`, piece.source.uvs, piece.triangles.length * 2);
      }
    }
  }
}

export function checkFrame(frame: SeamFrame): void {
  if (!Number.isSafeInteger(frame.index) || frame.index < 0) throw new SeamError(`frame index ${frame.index}: expected a nonnegative integer`);
  if (!Number.isFinite(frame.time)) throw new SeamError(`frame ${frame.index} time ${frame.time}: expected finite seconds`);
  checkPieces(`frame ${frame.index}`, frame.pieces);
  for (const [i, pose] of frame.attachments.entries()) {
    if (pose == null) throw new SeamError(`frame ${frame.index} attachments[${i}] is missing: expected a whole attachment`);
  }
}
