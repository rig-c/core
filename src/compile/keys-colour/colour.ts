import { f32 } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import type { SlotColorChannel } from '../../timelines.ts';
import type { SlotColourShape } from './timeline-shapes.ts';

function numberChannel(shape: SlotColourShape, v: number[], i: number): number {
  const value: unknown = Object.hasOwn(v, i) ? v[i] : undefined;
  const alpha = shape === 'alpha';
  if (typeof value !== 'number' || !Number.isFinite(value) || (alpha && (value < 0 || value > 1))) {
    const found = typeof value === 'string' ? JSON.stringify(value) : typeof value === 'object' && value !== null ? 'an object' : String(value);
    const required = alpha ? 'a finite number from 0 to 1' : 'a finite number';
    throw new CompileError(`${shape} value channel [${i}] is ${found}. Expected ${required}`, 'CE_COMPILE_COLOUR_CHANNEL_VALUE_INVALID');
  }
  return value;
}

function hexChannels(shape: SlotColourShape, v: number[], start: number, end: number): string {
  let hex = '';
  for (let i = start; i < end; i++) {
    const clamped = Math.max(0, Math.min(1, numberChannel(shape, v, i)));
    hex += Math.round(clamped * 255).toString(16).padStart(2, '0');
  }
  return hex;
}

export function rgbaHex(v: number[]): string {
  if (v.length !== 4) throw new CompileError(`rgba value needs 4 channels, got ${v.length}`, 'CE_COMPILE_RGBA_CHANNEL_COUNT');
  return hexChannels('rgba', v, 0, 4);
}

/**
 * A two-colour key's seven channels, as the pair of hex strings the format
 * carries: `light` is `rrggbbaa`, `dark` is `rrggbb`.
 *
 * ⚠️ **Seven and not eight**, and the asymmetry is the format's rather than a
 * simplification here. `RGBA2Timeline.setFrame(frame, time, r, g, b, a, r2, g2,
 * b2)` stores three dark channels and no fourth, and `SkeletonJson`'s `rgba2`
 * branch reads `Color.fromString(keyMap.dark)` into a colour whose alpha it then
 * never passes on. `Color.setFromString` does fill one — `a = hex.length !== 8 ?
 * 1 : …` — so a `dark` written with eight digits loads without complaint and the
 * eighth pair is dropped one line later. Emitting six is emitting what is read.
 *
 * The channel ORDER is the format's too, and it is what a curve array indexes
 * by: `readCurve(…, 0..3, light r/g/b/a)` then `readCurve(…, 4..6, dark r/g/b)`.
 */
function rgba2Hex(v: number[]): { light: string; dark: string } {
  if (v.length !== 7) throw new CompileError(`rgba2 value needs 7 channels, got ${v.length}`, 'CE_COMPILE_RGBA2_CHANNEL_COUNT');
  return { light: hexChannels('rgba2', v, 0, 4), dark: hexChannels('rgba2', v, 4, 7) };
}

/**
 * How one colour key is written, per timeline: how many channels its `v`
 * carries, how the refusal spells that `v`, and the JSON fields the emitted key
 * states them as.
 *
 * ⭐ **Every row is the parser's own reading, and the `v` is always the
 * channels in the order `readCurve` indexes a curve array by** — which is what
 * keeps a key and its raw curve parallel on every shape:
 *
 * - `rgba` → `color: "rrggbbaa"`, four channels (`RGBATimeline`, `frames << 2`).
 * - `rgb` → `color: "rrggbb"`, three. `SkeletonJson`'s `rgb` branch reads the
 *   same `Color.fromString(keyMap.color)` and hands `setFrame` r, g and b alone,
 *   so an alpha pair written there would be read into a colour and dropped one
 *   line later — six digits is emitting what is read.
 * - `alpha` → `value: a`, one channel, read by `readTimeline1` with a per-key
 *   default of **0**. It is a number rather than hex because the format stores
 *   it as one, so it is not quantised onto a byte the way the four hex shapes
 *   are.
 * - `rgba2` → `light: "rrggbbaa"`, `dark: "rrggbb"`, seven (see `rgba2Hex`).
 * - `rgb2` → `light: "rrggbb"`, `dark: "rrggbb"`, six: `RGB2Timeline.setFrame`
 *   takes r g b and r2 g2 b2, and neither colour's alpha.
 *
 * The count is checked before anything is written, with one sentence for all
 * five (`rgba value needs 4 channels, got 3`), because `rgbaHex` and `rgba2Hex`
 * already said exactly that for their two and a family whose members refuse in
 * different words is a family an author has to learn twice.
 */
export const COLOUR_KEYS: Record<SlotColourShape, { channels: number; spelling: string; write: (v: number[]) => Record<string, string | number> }> = {
  rgba: { channels: 4, spelling: '[r,g,b,a]', write: (v) => ({ color: rgbaHex(v) }) },
  rgb: { channels: 3, spelling: '[r,g,b]', write: (v) => ({ color: hexChannels('rgb', v, 0, 3) }) },
  alpha: { channels: 1, spelling: '[a]', write: (v) => ({ value: f32(numberChannel('alpha', v, 0)) }) },
  rgba2: { channels: 7, spelling: '[lr,lg,lb,la,dr,dg,db]', write: (v) => rgba2Hex(v) },
  rgb2: {
    channels: 6,
    spelling: '[lr,lg,lb,dr,dg,db]',
    write: (v) => ({ light: hexChannels('rgb2', v, 0, 3), dark: hexChannels('rgb2', v, 3, 6) }),
  },
};

/** The colour of one key, as its timeline writes it — after the channel count the whole family refuses in one sentence. */
export function colourKey(shape: SlotColourShape, v: number[]): Record<string, string | number> {
  const { channels, write } = COLOUR_KEYS[shape];
  if (v.length !== channels) {
    throw new CompileError(`${shape} value needs ${channels} channel${channels === 1 ? '' : 's'}, got ${v.length}`, 'CE_COMPILE_COLOUR_CHANNEL_COUNT');
  }
  return write(v);
}

/** A slot colour channel as a sentence names it. */
export const CHANNEL_WORDS: Record<SlotColorChannel, string> = { rgb: 'light rgb', alpha: 'alpha', dark: 'dark colour' };
