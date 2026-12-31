import type { RigSpec } from '../rig.ts';
import type { MotionSpec } from '../types.ts';

/** A split refused: `status` 2 when the invocation names something the specs do not have, 1 when the specs hold something the split cannot carry. */
export class SplitError extends Error {
  constructor(
    message: string,
    readonly status: 1 | 2,
  ) {
    super(message);
  }
}

/** The record `rigc split` writes beside the two proposed specs. */
export const SPLIT_SPEC = 'rigc-split/1';

/** The slot piece `k` (1-based) of a split of `slot` is filed under. Piece 1 keeps the slot itself. */
export function pieceSlotName(slot: string, k: number): string {
  return k === 1 ? slot : `${slot}_${k}`;
}

/**
 * A name as one POSIX shell word (issue #1442): unchanged when every character
 * is one no shell treats specially, otherwise single-quoted with each `'`
 * written `'\''`. A command line a refusal prints is copied into a shell, and
 * a slot named `left legs` printed bare is two arguments there — the second
 * refusal would then be about a slot nobody named.
 */
export function shellWord(name: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`;
}

/** What the caller asks to split. */
export interface SplitRequest {
  rig: RigSpec;
  motion: MotionSpec;
  slot: string;
  /** The placeholder; absent, the slot's one authored mesh in the skin. */
  attachment?: string;
  /** The skin the attachment is filed under. Absent: `default`. */
  skin?: string;
  /** The rig spec's `images` as the proposal must state it (it is written somewhere else); absent, the field is left as it is. */
  images?: string;
}

/**
 * Two plausible wrong renumberings, planted by the selftest's controls and by
 * nothing else: the vertex data placed one position along from where the record
 * says it is, and every deform key copied to every piece as it stood — its start
 * and its numbers unmoved, cut where the piece's shorter array ends, which is
 * what a hand split that copied the keys and trimmed them until the build
 * passed would hold (untrimmed, the compiler refuses the overrun first, and the
 * pose reading this plant exists to test never runs).
 */
export interface SplitPlant {
  offByOne?: boolean;
  deformUnrenumbered?: boolean;
}

/** One proposed piece, as the record states it. */
export interface SplitPieceRecord {
  slot: string;
  attachment: string;
  /** The original vertex index of each of this piece's vertices, in the piece's order: piece vertex `j` is original vertex `vertices[j]`. */
  vertices: number[];
  /** The original triangle index of each of this piece's triangles, in the piece's order. */
  triangles: number[];
  /** The piece's outline vertex count — the `hull` its build derives. */
  hull: number;
  /** Whether the piece's vertices had to be renumbered outline first, rather than kept in original order. */
  renumbered: boolean;
}

/** `split.json`: what was split and where each original vertex and triangle went. */
export interface SplitRecord {
  spec: typeof SPLIT_SPEC;
  skin: string;
  slot: string;
  attachment: string;
  vertices: number;
  triangles: number;
  pieces: SplitPieceRecord[];
  /** Original vertices no triangle names: in no piece, and drawn by neither rig. */
  dropped: number[];
}

/** The answer: a proposal, or the statement that the mesh is one piece. */
export type SplitResult =
  | { kind: 'split'; rig: RigSpec; motion: MotionSpec; record: SplitRecord; lines: string[] }
  | { kind: 'whole'; line: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function quoteList(names: readonly string[]): string {
  return names.length === 0 ? 'none' : names.map((n) => `"${n}"`).join(', ');
}

/** `[0, 1, 2, …, 9]` with the tail elided past `max` entries — a vertex list as a line prints it. */
export function shortList(values: readonly number[], max = 12): string {
  return values.length <= max ? `[${values.join(', ')}]` : `[${values.slice(0, max).join(', ')}, … ${values.length - max} more]`;
}

/** Slot, skin and placeholder names are data, including names on Object.prototype. */
export function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
