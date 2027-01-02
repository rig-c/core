/**
 * Shared constants, error class, types, and ordering helpers for `tools/emit_hashes.ts`.
 */
import { resolve } from 'node:path';

export const HASHES_SPEC = 'emit-hashes/1';
export const RECIPES_SPEC = 'emit-hashes-recipes/1';

/** The checkout this file belongs to: the default `--root`, and where `cli.ts` is. */
export const TREE_ROOT = resolve(import.meta.dir, '..', '..');

/** The tracked base's place in the checkout, and the one command that writes it (issue #930). */
export const BASE_FILE = 'tools/emit_hashes.base.json';
export const BASE_COMMAND = 'bun tools/emit_hashes.ts base';

/** A refusal about an input — the command exits 2 on it. */
export class HashesInputError extends Error {}

export interface StageEntry {
  from: string;
  to: string;
}

export interface Recipe {
  name: string;
  stage: StageEntry[];
  commands: string[][];
}

export interface HashedFile {
  path: string;
  size: number;
  sha256: string;
}

export interface HashedRecipe extends Recipe {
  exits: Array<number | null>;
  files: HashedFile[];
}

export interface HashesDocument {
  spec: string;
  recipes: HashedRecipe[];
}

export interface RecipesDocument {
  spec: string;
  recipes: Recipe[];
}

/** UTF-16 code-unit order, never the locale's. */
export function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
