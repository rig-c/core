import type { BoneTimelineKind, CoreKey, SlotTimelineKind } from '../animation/timelines.ts';
import type { CoreIkKey } from '../constraints/timelines.ts';
import type { PhysicsTimelineKind } from '../constraints_physics/timelines.ts';
import type { CoreDeformKey, CoreSequenceKey } from '../deform/timelines.ts';
import type { CoreDrawOrderKey } from '../draw_order.ts';
import type { CompiledDocument } from '../index.ts';

/** What a kind's application does when it writes (`./probe.ts`'s *The cells, per kind*). */
export type AdditiveMode = 'adds' | 'writes' | 'writes nothing';

/**
 * What each timeline spelling's application does when it writes, keyed by the
 * document's own words (`additiveSpelling`) — measured off the probe's cells
 * over the seeded population (`./probe.ts`). What the runtime calls each
 * spelling — the class it loads as and the properties it registers, which A40's
 * sentence prints — is the validator's to know and stands beside it
 * (`RUNTIME_TIMELINE`, `src/assertions/model/runtime_timelines.ts`, issue
 * #1054): this module speaks the document's words only.
 */
export const ADDITIVE_MODE: Readonly<Record<string, AdditiveMode>> = {
  'bone rotate': 'adds',
  'bone translate': 'adds',
  'bone translatex': 'adds',
  'bone translatey': 'adds',
  'bone scale': 'adds',
  'bone scalex': 'adds',
  'bone scaley': 'adds',
  'bone shear': 'adds',
  'bone shearx': 'adds',
  'bone sheary': 'adds',
  'bone inherit': 'writes',
  'slot attachment': 'writes',
  'slot rgba': 'writes',
  'slot rgb': 'writes',
  'slot alpha': 'writes',
  'slot rgba2': 'writes',
  'slot rgb2': 'writes',
  'attachment deform': 'adds',
  'attachment sequence': 'writes',
  ik: 'writes',
  transform: 'adds',
  'path position': 'adds',
  'path spacing': 'writes',
  'path mix': 'adds',
  'physics inertia': 'writes',
  'physics strength': 'writes',
  'physics damping': 'writes',
  'physics mass': 'writes',
  'physics wind': 'adds',
  'physics gravity': 'adds',
  'physics mix': 'writes',
  'physics reset': 'writes nothing',
  'slider time': 'adds',
  'slider mix': 'adds',
  drawOrder: 'writes',
  events: 'writes nothing',
};

/** One timeline of a document's animation, as the core reads it — enough to pose the probe. */
export type AdditiveTimeline =
  | { group: 'bone'; word: BoneTimelineKind; bone: string; keys: readonly CoreKey[] }
  | { group: 'slot'; word: SlotTimelineKind; slot: string; keys: readonly CoreKey[] }
  | { group: 'ik'; word: 'ik'; constraint: string; keys: readonly CoreIkKey[] }
  | { group: 'transform'; word: 'transform'; constraint: string; keys: readonly CoreKey[] }
  | { group: 'path'; word: 'position' | 'spacing' | 'mix'; constraint: string; keys: readonly CoreKey[] }
  | { group: 'physics'; word: PhysicsTimelineKind; constraint: string; keys: readonly CoreKey[] }
  | { group: 'slider'; word: 'time' | 'mix'; constraint: string; keys: readonly CoreKey[] }
  | { group: 'attachment'; word: 'deform'; skin: string; slot: string; attachment: string; keys: readonly CoreDeformKey[] }
  | { group: 'attachment'; word: 'sequence'; skin: string; slot: string; attachment: string; keys: readonly CoreSequenceKey[] }
  | { group: 'drawOrder'; word: 'drawOrder'; keys: readonly CoreDrawOrderKey[] }
  | { group: 'events'; word: 'events'; times: readonly number[] };

/** The spelling a timeline is a row of. */
export function additiveSpelling(t: AdditiveTimeline): string {
  if (t.group === 'ik' || t.group === 'transform' || t.group === 'drawOrder' || t.group === 'events') return t.group;
  return `${t.group} ${t.word}`;
}

/** One view the probe poses under: the name the runtime's skin carries (`(none)` for no skin set) and the document under it. */
export interface AdditiveView {
  name: string;
  doc: CompiledDocument;
}

/** What the probe moved one field to: before either application, after one, after two — each as the pose prints it. */
export interface AdditiveValue {
  /** `bone:<name>.<field>`, `constraint:<name>.<field>` or `slot:<name>.deform`, the pose field's own name. */
  field: string;
  t: number;
  before: string;
  once: string;
  twice: string;
}

/** One view under one start state: the letter the probe reads (`A` a second application moved it, `W` only the first did, `-` nothing), and the values an adding kind moved. */
export interface AdditiveCell {
  view: string;
  state: 'setup' | 'displaced';
  letter: 'A' | 'W' | '-';
  values: AdditiveValue[];
}

/** The class the probe reads: the strongest any cell reads. */
export type AdditiveBehaviour = 'accumulates' | 'overwrites' | 'inert';

/** The probe's displacement of every number a pose holds — the validator's `PROBE_DISPLACEMENT`, exact in binary. */
export const ADDITIVE_DISPLACEMENT = 0.375;

/** A plant: rows of the table read otherwise (the core suite's `CO27`). */
export interface AdditivePlant {
  modes?: Readonly<Record<string, AdditiveMode>>;
}

/** Every time the probe applies a timeline at: its keys' own times, the midpoints between them, and one past the last. */
export function additiveTimes(times: readonly number[]): number[] {
  const between: number[] = [];
  for (let i = 1; i < times.length; i++) between.push((times[i - 1] + times[i]) / 2);
  return [...times, ...between, (times.length ? times[times.length - 1] : 0) + 1];
}

/** The class the probe reads over its cells: `accumulates` where any cell does, `overwrites` where any cell only wrote, `inert` otherwise. */
export function additiveBehaviour(cells: readonly AdditiveCell[]): AdditiveBehaviour {
  if (cells.some((c) => c.letter === 'A')) return 'accumulates';
  return cells.some((c) => c.letter === 'W') ? 'overwrites' : 'inert';
}
