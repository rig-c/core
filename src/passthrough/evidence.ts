import type { Plate } from '../../tools/plate.ts';
import type { Piece } from '../render_shared/pose.ts';
import type { AttachmentRest } from '../render_shared/poser.ts';
import { sameVertices, texelSize, trianglesOf } from './geometry.ts';
import { type PassFrame, PassThroughError } from './types.ts';

// Slot and attachment names can each contain separators, including NUL.
const restKey = (slot: string, attachment: string): string => JSON.stringify([slot, attachment]);

export function restTable(rest: readonly AttachmentRest[]): Map<string, AttachmentRest> {
  const table = new Map<string, AttachmentRest>();
  for (const [i, entry] of rest.entries()) {
    if (entry == null) throw new PassThroughError(`rest[${i}] is missing: expected a setup attachment`);
    const key = restKey(entry.slot, entry.attachment);
    if (table.has(key)) throw new PassThroughError(`rest[${i}] repeats ${key}: expected one setup attachment per slot and name`);
    table.set(key, entry);
  }
  return table;
}

function checkCoordinates(label: string, xy: ArrayLike<number>, expected?: number): void {
  if (!Number.isSafeInteger(xy?.length) || xy.length < 6 || xy.length % 2 !== 0 || (expected !== undefined && xy.length !== expected)) {
    throw new PassThroughError(`${label} length ${xy?.length}: expected ${expected === undefined ? 'at least three coordinate pairs' : `${expected} coordinates`}`);
  }
  for (let i = 0; i < xy.length; i++) {
    if (!Number.isFinite(xy[i])) throw new PassThroughError(`${label}[${i}] is ${xy[i]}: expected a finite coordinate`);
  }
}

function checkTriangles(label: string, triangles: ArrayLike<number>, count: number): void {
  if (!Number.isSafeInteger(triangles?.length) || triangles.length < 3 || triangles.length % 3 !== 0) {
    throw new PassThroughError(`${label} length ${triangles?.length}: expected one or more index triplets`);
  }
  for (let i = 0; i < triangles.length; i++) {
    const index = triangles[i];
    if (!Number.isInteger(index) || index < 0 || index >= count) {
      throw new PassThroughError(`${label}[${i}] is ${index}: expected a vertex index in [0, ${count})`);
    }
  }
}

export interface PassDrawing {
  piece: Piece;
  attachment: string;
  rest: readonly number[];
  page: Plate;
  cell: number;
}

/** Match a drawn piece to the same whole attachment in the frame and at setup. */
export function drawingOf(
  frame: PassFrame,
  piece: Piece,
  role: 'cloth' | 'leg',
  restOf: ReadonlyMap<string, AttachmentRest>,
  pages: ReadonlyMap<string, Plate>,
  rowsInWorld = false,
): PassDrawing {
  const { slot } = piece;
  const pose = frame.attachments.find((a) => a.slot === slot);
  if (pose === undefined) throw new PassThroughError(`frame ${frame.index}: slot "${slot}" draws, and the frame records no attachment for it`);
  const where = `frame ${frame.index}: ${role} slot "${slot}" (attachment "${pose.attachment}")`;
  const clipped = (): PassThroughError => new PassThroughError(
    `frame ${frame.index}: a clip cuts ${role} slot "${slot}" (attachment "${pose.attachment}"), so its ` +
      (role === 'cloth' ? "drawn outline is no longer its attachment's and its rows cannot be read in its setup pose" : "drawing's texel cannot be read off its setup pose"),
  );
  if (piece.kind === 'mesh' && piece.source !== undefined) throw clipped();
  checkCoordinates(`${where} world`, piece.world, piece.kind === 'region' ? 8 : undefined);
  checkCoordinates(`${where} posed vertices`, pose.vertices);
  if (!sameVertices(piece.world, pose.vertices)) throw clipped();

  const entry = restOf.get(restKey(slot, pose.attachment));
  if (entry === undefined) throw new PassThroughError(`frame ${frame.index}: the rest table has no entry for slot "${slot}" attachment "${pose.attachment}"`);
  const rest = rowsInWorld ? piece.world : entry.vertices;
  checkCoordinates(`${where} setup vertices`, rest, piece.world.length);
  checkCoordinates(`${where} uvs`, piece.uvs, piece.world.length);
  if (!Number.isFinite(piece.tint?.[3]) || piece.tint[3] < 0 || piece.tint[3] > 1) {
    throw new PassThroughError(`${where} tint alpha is ${piece.tint?.[3]}: expected a finite value in [0, 1]`);
  }
  const triangles = trianglesOf(piece);
  checkTriangles(`${where} triangles`, triangles, piece.world.length / 2);
  if (entry.kind !== piece.kind || entry.triangles == null || !sameVertices(entry.triangles, triangles)) {
    throw new PassThroughError(`${where}: setup ${entry.kind} triangles [${entry.triangles}] must match the drawn ${piece.kind} triangles [${Array.from(triangles)}]`);
  }

  const page = pages.get(piece.page);
  if (page === undefined) throw new PassThroughError(`slot "${slot}" samples atlas page "${piece.page}", which is not among [${[...pages.keys()].join(', ')}]`);
  const cell = texelSize(piece, rest, page);
  if (cell === null) {
    const purpose = role === 'cloth' ? 'grid its rows by' : 'step by';
    throw new PassThroughError(`${where} draws no area at its setup pose, so it has no texel to ${purpose}`);
  }
  if (!Number.isFinite(cell) || cell <= 0) throw new PassThroughError(`${where} has texel size ${cell}: expected a finite positive size`);
  return { piece, attachment: pose.attachment, rest, page, cell };
}
