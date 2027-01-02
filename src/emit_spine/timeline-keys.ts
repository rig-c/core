import { CompileError } from '../errors.ts';
import { PARSER_DEFAULTS } from '../keyorder.ts';
import type { ModelAttachmentTimelines, ModelKey, ModelTimelines } from '../model.ts';
import { defineOwnKey } from './records.ts';

/**
 * One key as the file carries it: a fresh object with the model key's fields,
 * in the model key's order — the order its compiler inserted them, which is a
 * byte wherever the key-order table has no row (the `scalex`, `inherit`, `rgb`,
 * `sequence`, path, slider and several physics keys) or lists only some of the
 * fields. Arrays inside (`curve`, `vertices`) are shared: neither pass reaches
 * into an array of numbers.
 */
function emitKey(key: ModelKey): Record<string, unknown> {
  return { ...key };
}

export function emitKeys(keys: readonly ModelKey[]): Record<string, unknown>[] {
  return keys.map(emitKey);
}

/**
 * The three ik-key flags, and the value `SkeletonJson` reads for each on a key
 * that omits it (`PARSER_DEFAULTS['ik key']`, which the selftest holds to the
 * parser row by row).
 */
const IK_KEY_FLAG_DEFAULTS: ReadonlyMap<string, unknown> = new Map(
  (['bendPositive', 'compress', 'stretch'] as const).map((flag) => [flag, PARSER_DEFAULTS['ik key'][flag]] as const),
);

/**
 * An ik key. The model holds the flags IN EFFECT on every key (`ModelKey`); the
 * file carries a flag only where it is not the parser's per-key default.
 */
export function emitIkKey(key: ModelKey): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of Object.keys(key)) {
    const value = key[field];
    if (IK_KEY_FLAG_DEFAULTS.has(field) && value === IK_KEY_FLAG_DEFAULTS.get(field)) continue;
    defineOwnKey(out, field, value);
  }
  return out;
}

/** One draw-order move as the model holds it. */
interface DrawOrderMove {
  slot: string;
  offset: number;
}

/**
 * A draw-order key. Its `offsets` are written in SETUP order — each move's
 * slot's index in the model's slot array, which is the emitted draw order:
 * `readDrawOrder` walks the offsets with a forward-only cursor over the setup
 * order, so an entry whose slot sits before the previous entry's never lets the
 * cursor meet it and the loader runs away (`compileDrawOrder`'s first refusal
 * note). The model holds the moves as stated; the sort is the format's
 * requirement and so the emitter's. Each move is a fresh `slot, offset` object.
 * A slot the model does not have is refused by name — the compiler resolved
 * every move against the same slots, so this is the emitter declining to guess
 * a position, not a check an author can reach.
 */
function identity(target: string): string {
  return target;
}

/** One target's timelines, in the model's order. */
export function emitTimelines(timelines: ModelTimelines): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const [name, keys] of timelines) defineOwnKey(out, name, emitKeys(keys));
  return out;
}

/** target -> timelines, in the model's order; `rename` spells a target the format names otherwise. */
export function emitTargets(
  targets: ReadonlyMap<string, ModelTimelines>,
  rename: (target: string) => string = identity,
  collisionContext?: string,
): Record<string, Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, Record<string, unknown>[]>> = {};
  for (const [target, timelines] of targets) {
    const emittedName = rename(target);
    if (Object.hasOwn(out, emittedName)) {
      throw new CompileError(
        `internal: ${collisionContext ?? 'timeline'} targets collide under emitted key ${JSON.stringify(emittedName)} (from ${JSON.stringify(target)})`,
        'CE_EMIT_INTERNAL_TARGET_COLLISION',
      );
    }
    defineOwnKey(out, emittedName, emitTimelines(timelines));
  }
  return out;
}

/** An attachment's timelines: `deform` then `sequence`, each only when the model holds it. */
export function emitAttachmentTimelines(timelines: ModelAttachmentTimelines): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {};
  if (timelines.deform !== undefined) out.deform = emitKeys(timelines.deform);
  if (timelines.sequence !== undefined) out.sequence = emitKeys(timelines.sequence);
  return out;
}

function drawOrderFault(value: unknown): string | null {
  if (!Array.isArray(value)) return `offsets is ${value === null ? 'null' : typeof value}, expected an array`;
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) return `offsets[${i}] is a sparse hole`;
    const move: unknown = value[i];
    if (typeof move !== 'object' || move === null || Array.isArray(move)) {
      return `offsets[${i}] is ${move === null ? 'null' : Array.isArray(move) ? 'array' : typeof move}`;
    }
    const fields = move as Record<string, unknown>;
    if (!Object.hasOwn(fields, 'slot') || typeof fields.slot !== 'string') {
      return `offsets[${i}].slot is missing or not a string`;
    }
    if (!Object.hasOwn(fields, 'offset') || !Number.isInteger(fields.offset)) {
      return `offsets[${i}].offset is ${String(fields.offset)}, expected an integer`;
    }
  }
  return null;
}

export function emitDrawOrderKey(key: ModelKey, slotIndex: ReadonlyMap<string, number>): Record<string, unknown> {
  const out = emitKey(key);
  if (key.offsets === undefined) return out;
  const fault = drawOrderFault(key.offsets);
  if (fault !== null) {
    throw new CompileError(
      `internal: a draw-order key at t=${key.time} carries offsets that are not slot/offset moves (${fault})`,
      'CE_EMIT_INTERNAL_DRAW_ORDER_SHAPE',
    );
  }
  const moves = key.offsets as DrawOrderMove[];
  const outMoves: DrawOrderMove[] = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    if (!slotIndex.has(move.slot)) {
      throw new CompileError(
        `internal: a draw-order key at t=${key.time} moves slot "${move.slot}", which is not in the model's slot list`,
        'CE_EMIT_INTERNAL_DRAW_ORDER_SLOT_UNKNOWN',
      );
    }
    outMoves[i] = { slot: move.slot, offset: move.offset };
  }
  outMoves.sort((a, b) => slotIndex.get(a.slot)! - slotIndex.get(b.slot)!);
  out.offsets = outMoves;
  return out;
}
