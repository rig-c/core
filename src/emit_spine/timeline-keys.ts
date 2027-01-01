import { CompileError } from '../errors.ts';
import { PARSER_DEFAULTS } from '../keyorder.ts';
import type { ModelKey } from '../model.ts';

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
const IK_KEY_FLAGS: ReadonlyArray<readonly [string, unknown]> = (['bendPositive', 'compress', 'stretch'] as const).map(
  (flag) => [flag, PARSER_DEFAULTS['ik key'][flag]] as const,
);

/**
 * An ik key. The model holds the flags IN EFFECT on every key (`ModelKey`); the
 * file carries a flag only where it is not the parser's per-key default, which
 * is where the restatement of issue #273 used to stop — the constraint's flag
 * was carried onto a key only where it differed from that default. A key that
 * STATED a flag at its default was written and then left out by the
 * parser-default pass (its `ik key` row holds the same three values), so
 * leaving it out here moves no byte. Every other field is copied in the key's
 * own order.
 */
export function emitIkKey(key: ModelKey): Record<string, unknown> {
  return Object.fromEntries(Object.entries(key).filter(
    ([field, value]) => !IK_KEY_FLAGS.some(([flag, dflt]) => flag === field && value === dflt),
  ));
}

/** One draw-order move as the model holds it. */
interface DrawOrderMove {
  slot: string;
  offset: number;
}

function isDrawOrderMoves(value: unknown): value is DrawOrderMove[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) return false;
    const move: unknown = value[i];
    if (typeof move !== 'object' || move === null || Array.isArray(move)) return false;
    const fields = move as Record<string, unknown>;
    if (!Object.hasOwn(fields, 'slot') || typeof fields.slot !== 'string' ||
        !Object.hasOwn(fields, 'offset') || !Number.isInteger(fields.offset)) return false;
  }
  return true;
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
export function emitDrawOrderKey(key: ModelKey, slotIndex: ReadonlyMap<string, number>): Record<string, unknown> {
  const out = emitKey(key);
  if (key.offsets === undefined) return out;
  if (!isDrawOrderMoves(key.offsets)) {
    throw new CompileError(`internal: a draw-order key at t=${key.time} carries offsets that are not slot/offset moves`, 'CE_EMIT_INTERNAL_DRAW_ORDER_SHAPE');
  }
  const indexOf = (slot: string): number => {
    const at = slotIndex.get(slot);
    if (at === undefined) throw new CompileError(`internal: a draw-order key at t=${key.time} moves slot "${slot}", which is not in the model's slot list`, 'CE_EMIT_INTERNAL_DRAW_ORDER_SLOT_UNKNOWN');
    return at;
  };
  out.offsets = key.offsets
    .map((move) => ({ at: indexOf(move.slot), move: { slot: move.slot, offset: move.offset } }))
    .sort((a, b) => a.at - b.at)
    .map(({ move }) => move);
  return out;
}
