/**
 * Shared types and constants for `tools/survey_hashes.ts`.
 */
import type { DeformSurveySource } from '../../src/deformmeasure.ts';
import type { Recipe } from '../emit_hashes.ts';

export const SURVEY_HASHES_SPEC = 'survey-hashes/1';

/** The source a run asks for: `auto` — the model document when the build wrote one, spine-core otherwise. */
export type SurveySourceFlag = 'auto' | DeformSurveySource;
export const SOURCES: readonly SurveySourceFlag[] = ['auto', 'spine-core', 'model'];

export interface HashedText {
  sha256: string;
  lines: number;
}

export interface SurveyHash {
  sha256: string;
  keys: number;
  spans: number;
  timelines: number;
}

export interface SurveyRow extends Recipe {
  exits: Array<number | null>;
  used: DeformSurveySource | null;
  why: string | null;
  survey: SurveyHash | null;
  explainExit: number | null;
  explain: HashedText | null;
  a39: HashedText | null;
}

export interface SurveyHashesDocument {
  spec: string;
  source: SurveySourceFlag;
  recipes: SurveyRow[];
}

export interface SurveyComparison {
  identical: boolean;
  recipes: number;
  onlyA: string[];
  onlyB: string[];
  differ: Array<{ name: string; findings: string[] }>;
  /** Rows whose two sides used different posers and agree — the switch this instrument gates. */
  sources: Array<{ name: string; a: string; b: string }>;
}

/** One hook or structure read's count: calls answered alike, calls, and the first that was not. */
export interface HookTally {
  exact: number;
  calls: number;
  first: string | null;
}
