import type { ModelSlot } from '../../model.ts';
import { CoreInputError, foldBlend, type CoreBlendMode } from './schema.ts';

/**
 * The oracle's rounding, stated in its header: six decimals, half up
 * (`Math.round(v * 1e6) / 1e6`), `null` for a value that is not finite, and a
 * `-0` written as `0`. `tools/pose_oracle.ts` rounds with this function, so the
 * two dumpers cannot round two ways.
 */
export function gridRound(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  const scaled = v * 1e6;
  // A finite value large enough to overflow scaling is already integral.
  if (!Number.isFinite(scaled)) return v;
  const out = Math.round(scaled) / 1e6;
  return out === 0 ? 0 : out;
}

/**
 * The raw entry's number (issue #966): the double as computed, `null` for a
 * value that is not finite, and a `-0` written as `0` — what `JSON.stringify`
 * writes for it anyway, so an in-process row and its document agree. No grid:
 * `pose_oracle.ts dump --raw` writes both dumpers' numbers through this.
 */
export function rawNumber(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  return v === 0 ? 0 : v;
}

/** One bone of a posed setup: `[name, worldX, worldY, a, b, c, d, active, parent]`, the oracle's row. */
export type CoreBoneRow = [string, number | null, number | null, number | null, number | null, number | null, number | null, 0 | 1, string | null];

/** One slot of a posed setup: `[name, attachment, r, g, b, a, dark, path, blend]`, the oracle's row. */
export type CoreSlotRow = [string, string | null, number | null, number | null, number | null, number | null, [number | null, number | null, number | null] | null, string | null, string | null];

/** What reads a slot's blend mode: `readBlend` unless a caller passes another. */
export type BlendReader = (slot: ModelSlot) => CoreBlendMode;

/** What reads a stated light colour into its four channels: `readColour` unless a caller passes another. */
export type ColourReader = (hex: string) => [number, number, number, number];

/**
 * The five pose stages a step passes through when instrumented (`StageHooks`,
 * issue #1589):
 * - `timeline`: timeline evaluation, animated bone local copy, attachment/deform/sequence timeline states
 * - `world`: bone hierarchy world-transform composition (`worldTransforms`)
 * - `constraints`: constraint record posing, physics step, and constraint solver orchestration (`applyConstraints`)
 * - `geometry`: region corners, mesh/deformed world vertices, and triangle clipping (`drawnGeometry`)
 * - `readout`: slot rows, draw-order resolution/sorting, bone rows, drawn row packaging, and events
 */
export type CoreStage = 'timeline' | 'world' | 'constraints' | 'geometry' | 'readout';

/** Zero-cost-when-absent per-stage instrumentation callbacks on `CorePlant` (issue #1589). */
export interface StageHooks {
  begin(stage: CoreStage): void;
  end(stage: CoreStage): void;
}

/**
 * A stated light colour's four channels: each pair of hex digits over 255,
 * and an alpha of 1 when six digits are stated (the header's measurement).
 * `readModel` has already refused every other spelling.
 */
export function readColour(hex: string): [number, number, number, number] {
  const channel = (i: number): number => Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16) / 255;
  return [channel(0), channel(1), channel(2), hex.length === 8 ? channel(3) : 1];
}

/** A stated colour's channels, read once and shared (`viewColours`): read, or copied before a write — never handed out. */
export type StatedColour = Readonly<[number, number, number, number]>;

/** A slot or record that states no light colour: white, opaque. */
export const WHITE: StatedColour = [1, 1, 1, 1];

/**
 * A slot's blend mode: `Normal` when it states none, else the stated
 * spelling folded (the header's measurement). `readModel` has already refused
 * every spelling that folds to no mode.
 */
export function readBlend(slot: ModelSlot): CoreBlendMode {
  if (slot.blend === undefined) return 'Normal';
  const mode = foldBlend(slot.blend);
  if (mode === null) throw new CoreInputError(`slot "${slot.name}": blend ${JSON.stringify(slot.blend)} is no mode the runtime reads`);
  return mode;
}
