/**
 * Shared constants, types, and ordering helpers for `tools/render_hashes.ts`.
 */
import type { FramesSidecar } from '../../src/render.ts';
import type { Recipe } from '../emit_hashes.ts';

export const RENDER_HASHES_SPEC = 'render-hashes/1';

/** The render every row runs after its build, placeholders as the recipes spell them. */
export const RENDER_COMMAND: readonly string[] = ['render', '--candidate', '{{out}}', '--geometry', '--out', '{{work}}/render'];

/** The tracked base's place in the checkout, and the one command that writes it. */
export const RENDER_BASE_FILE = 'tools/render_hashes.base.json';
export const RENDER_BASE_COMMAND = 'bun tools/render_hashes.ts base';

export type Framing = FramesSidecar['viewport'];

export const FRAMING_KEYS = ['x', 'y', 'width', 'height', 'scale', 'pixelWidth', 'pixelHeight'] as const;

/** A PNG's decoded image, hashed. */
export interface PixelHash {
  width: number;
  height: number;
  sha256: string;
}

/**
 * One hashed file. `size`/`sha256` are the bytes and `pixels` the decoded
 * image; a run carries both on a PNG and the bytes alone on anything else, and
 * the tracked base carries `pixels` alone.
 */
export interface RenderFile {
  path: string;
  size?: number;
  sha256?: string;
  pixels?: PixelHash;
}

export interface RenderRow extends Recipe {
  exits: Array<number | null>;
  renderExit: number | null;
  framing: Framing | null;
  files: RenderFile[];
}

export interface RenderHashesDocument {
  spec: string;
  render: string[];
  recipes: RenderRow[];
}

/** UTF-16 code-unit order, never the locale's. */
export function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
