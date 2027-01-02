import type { ValidateProfile } from '../../src/validate.ts';
import { RIG_FACT_FAMILIES, type DerivationTally, type RigFactFamily } from '../rig_facts.ts';

/** The profiles a row is gated under: `spine` runs the validity rules, `rig-play` every rule. */
export const VERDICT_PROFILES: readonly ValidateProfile[] = ['spine', 'rig-play'];

/** A refusal about an input — the command exits 2 on it. */
export class VerdictInputError extends Error {}

/** One moved assertion under one profile: both sides' lines, and whether they are the same. */
export interface VerdictCell {
  code: string;
  profile: ValidateProfile;
  spine: string[];
  model: string[];
  identical: boolean;
  /** Where the lines differ because the core refused the build by name in a documented class (`coreRefusalOf`): the class and the sentence. */
  refused?: { why: string; route: string };
}

/** Cut 4c-3's four families (issue #1025): the facts a posed assertion reads, each named for the body that reads it. */
export const POSED_FACT_FAMILIES = ['deform survey', 'animation durations', 'two-colour tint', 'sequences'] as const;
export type PosedFactFamily = (typeof POSED_FACT_FAMILIES)[number];

/** Cut 4c-5's two families (issue #1025): A40's sliders, whose additive behaviour is posed, and A34's constraint groups, whose unnamed physics reach is. */
export const CUT_4C5_FAMILIES = ['slider composition', 'constraint targets'] as const;
export type Cut4c5Family = (typeof CUT_4C5_FAMILIES)[number];

/** Cut 4c-5a's family (issue #1025): the stepped poses A10 reads. */
export const STEPPED_FACT_FAMILIES = ['stepped poses'] as const;
export type SteppedFactFamily = (typeof STEPPED_FACT_FAMILIES)[number];

/** A family whose facts are compared question by question. */
export type QuestionFamily = PosedFactFamily | Cut4c5Family | SteppedFactFamily;

/** Cut 4c-1's families, as `factSpellings` names them — each read whole, one question per build. */
export const CUT_4C1_FAMILIES = [
  'region paths', 'animated bones', 'skin members', 'region joins', 'atlas', 'stage',
  'slot timelines', 'roster', 'bone timelines', 'event keys',
] as const;
export type Cut4c1Family = (typeof CUT_4C1_FAMILIES)[number];

/** Every family the one walk asks (issue #1054), and the cut that added it. */
export type FactFamily = Cut4c1Family | RigFactFamily | QuestionFamily;
export const FACT_CUTS = ['4c-1', '4c-2', '4c-3', '4c-5', '4c-5a'] as const;
export type FactCut = (typeof FACT_CUTS)[number];
export const FAMILIES_BY_CUT: Readonly<Record<FactCut, readonly FactFamily[]>> = {
  '4c-1': CUT_4C1_FAMILIES,
  '4c-2': RIG_FACT_FAMILIES,
  '4c-3': POSED_FACT_FAMILIES,
  '4c-5': CUT_4C5_FAMILIES,
  '4c-5a': STEPPED_FACT_FAMILIES,
};

/** One family's comparison over one build. */
export interface PosedFactTally {
  family: FactFamily;
  questions: number;
  calls?: number;
  methods?: number;
  leaves?: number;
  values: number;
  equal: number;
  refused: Array<{ question: string; why: string }>;
  differing: Array<{ question: string; spine: string; model: string }>;
}

/** One family's tally on the one walk, with the cut that added it. */
export interface FamilyTally extends PosedFactTally {
  cut: FactCut;
}

/** One recipe: refused with the reason, or every cell and the walk comparison. */
export interface VerdictRow {
  name: string;
  refused: string | null;
  cells: VerdictCell[];
  walk: { spine: string; model: string; identical: boolean } | null;
  facts?: Array<{ family: string; spine: string; model: string; identical: boolean }>;
  rigFacts?: { differing: Array<{ family: string; spine: string; model: string }>; derivations: DerivationTally[] } | null;
  posedFacts?: PosedFactTally[] | null;
  cut4c5Facts?: PosedFactTally[] | null;
  steppedFacts?: PosedFactTally[] | null;
}
