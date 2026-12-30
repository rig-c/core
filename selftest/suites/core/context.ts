import { type TallyHarnessSources } from '../../support/harness-sources.ts';
import { type CompiledDocument } from '../../../src/core/index.ts';
import type {
  CoreUnitInput,
  CoreUnitList,
  CoreUnitName,
  CoreUnitResult,
  coreUnitLists,
  coreUnitNames,
} from '../../support/core-unit.ts';

export type CorpusCaseVerdict = 'PASS' | 'FAIL' | 'HOLE';

interface CoreSuiteDependencies {
  LATER_KINDS: readonly string[];
  LATER_WORDS: string;
  corpusCaseVerdict: (probes: readonly string[], floors: ReadonlySet<string>, hole: string | null) => CorpusCaseVerdict;
  corpusHoleLines: (name: string, probes: readonly string[]) => string[];
  CORE_CORPUS_CASES: Array<{ name: string; verdict: CorpusCaseVerdict; absent: boolean }>;
  JOBS: number;
  CORE_UNITS: ReturnType<typeof coreUnitNames>;
  CORE_UNITS_HEAVIEST_FIRST: readonly CoreUnitName[];
  CORE_UNIT_LISTS: ReturnType<typeof coreUnitLists>;
  coreUnitBatch: (inputs: readonly CoreUnitInput[], jobs: number) => CoreUnitResult[];
  runStates: () => Array<{ mark(): unknown; since(mark: unknown): unknown; apply(share: unknown): void }>;
  WALK_MODULES: ReadonlySet<string>;
  BONE_POSER_MODULE: string;
  sameLeaves: (x: unknown, y: unknown, at: string) => string[];
  NOSKIN_SEED_ATLAS: string;
  corpusControlOrder: (sources: TallyHarnessSources) => string[];
  coreSuiteSourcePlant: (body: string) => TallyHarnessSources;
  coreCorpusReading: (cases: ReadonlyArray<{ name: string; verdict: CorpusCaseVerdict }>) => string;
  ROW_FORMING: ReadonlySet<string>;
  TRANSCRIPTION_CLAIMS: ReadonlyArray<RegExp>;
  ADDITIVE_SEED_ATLAS: string;
}

export let dependencies: CoreSuiteDependencies;

/** Bind the runner's references before either the parent or a core unit enters the suite. */
export function initializeCoreSuite(live: CoreSuiteDependencies): void {
  dependencies = live;
}

export type Keyed = Record<string, Record<string, Array<Record<string, unknown>>>>;

export type Obj = Record<string, unknown>;

export interface SliderAnim { bones?: Keyed; slots?: Keyed; slider?: Keyed; physics?: Keyed; ik?: Record<string, Obj[]>; deform?: Record<string, Obj[]> }

export interface StepAnim { bones?: Keyed; physics?: Keyed }

export type PathAttachmentSpec = { closed?: boolean; constantSpeed?: boolean; xy?: number[]; weighted?: Array<Array<{ bone: string; x: number; y: number; w: number }>>; lengths: number[] };

export interface PathSpec {
  bones: Obj[];
  slots: Array<{ name: string; bone: string; attachment?: string }>;
  paths: Record<string, Record<string, PathAttachmentSpec>>;
  constraints: Obj[];
  keys?: Record<string, Record<string, Obj[]>>;
  boneKeys?: Keyed;
  slotKeys?: Record<string, Obj[]>;
  deform?: { slot: string; attachment: string; keys: Obj[] };
  skins?: Array<{ name: string; paths: Record<string, Record<string, PathAttachmentSpec>> }>;
}

export type RBinding = { bone: string; x: number; y: number; w: number };

export type RAtt =
  | { kind: 'region'; path?: string; frames?: number; setup?: number }
  | { kind: 'mesh' | 'clipping' | 'boundingbox'; xy?: number[]; weighted?: RBinding[][]; end?: string }
  | { kind: 'linkedmesh'; source: string; skin?: string; slot?: string; timelines?: boolean }
  | { kind: 'path'; xy: number[]; lengths: number[]; closed?: boolean };

export type RKeyed = { skin?: string; slot: string; attachment: string; keys: Obj[] };
export interface RAnim { bones?: Keyed; slots?: Keyed; deform?: RKeyed[]; sequence?: RKeyed[]; drawOrder?: Array<{ time: number; offsets?: Array<{ slot: string; offset: number }> }>; events?: Obj[] }
export interface RSpec { bones: Obj[]; slots: Array<{ name: string; bone: string; attachment?: string | null }>; skins: Record<string, Record<string, Record<string, RAtt>>>; constraints?: Obj[]; events?: Record<string, Obj>; anims: Record<string, RAnim> }

export interface GalleryContext extends CoreSuiteDependencies {
  parent: boolean;
  work: string;
  root: string;
  names: string[];
  galleryRoot: string;
  buildProblems: string[];
  free: { name: string; out: string; model: CompiledDocument; text: string } | null;
  held: GalleryContext['free'];
  NOTHING_HELD: string;
  say: (name: string, ok: boolean, detail: string, why: string) => void;
}

export interface CoreContext extends GalleryContext {
  rows: CoreUnitInput['rows'];
  built: CoreUnitInput['built'];
  examplesHole: string | null;
  unitLists: Record<CoreUnitList, string[]>;
  unit: (name: CoreUnitName, body: () => void) => void;
}
