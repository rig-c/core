import type { BuiltRow, gateBuilt } from '../../tools/core_gate.ts';

/** The runner calls these factories at the original roster and replay-list initializers. */
export function coreUnitNames() {
  return [
    'CO08', 'CO14', 'CO18', 'CL04', 'CA06', 'CA08', 'CO19', 'CC09', 'CC10', 'CQ10', 'CK07', 'CK09', 'CP10',
    'CK15', 'CD06', 'CD11', 'CU04', 'CC13', 'CR06', 'CR12', 'CY01', 'CO27', 'CO25+CO26', 'CO53+CO54+CO55', 'CO56+CO57', 'CO29+CO30', 'CO31+CO32', 'CO64',
  ] as const;
}

export type CoreUnitName = (ReturnType<typeof coreUnitNames>)[number];

export function coreUnitLists() {
  return ['probeModels', 'cqModels', 'ckModels', 'pathProbeModels', 'cdModels'] as const;
}

export type CoreUnitList = (ReturnType<typeof coreUnitLists>)[number];

/**
 * What a core unit is handed (issue #1133), all values: which unit, and the
 * suite's objects above the batch — the gallery builds (their model texts,
 * which the unit reads again), the build's problems and the corpus notes, and
 * the corpus build's rows and their unplanted gate verdicts. A plant never
 * crosses: the unit's process runs the same suite code, which builds its own.
 */
export interface CoreUnitInput {
  unit: CoreUnitName;
  builds: Array<{ name: string; out: string; text: string }>;
  buildProblems: string[];
  notes: string[];
  built: BuiltRow[];
  rows: ReturnType<typeof gateBuilt>;
}

/**
 * What a core unit hands back (issue #1133): the lines its controls printed,
 * exactly as they would have printed them, its FAIL count, and its shares —
 * of the run state (`runStates()`, in that order), of `CORE_UNIT_LISTS` (in
 * that order) and the corpus floors it wrote.
 */
export interface CoreUnitResult {
  unit: CoreUnitName;
  lines: string[];
  bad: number;
  states: unknown[];
  lists: string[][];
  floors: string[];
}

/** The suite run inside a unit's process: the input it was handed, and where it leaves its result. */
export interface CoreUnitChild {
  input: CoreUnitInput;
  result: CoreUnitResult | null;
}
