import type { Verdicts } from '../../src/assertions/harness.ts';
import { CoreInputError } from '../../src/core/index.ts';
import type { FactFamily, PosedFactTally } from './types.ts';

/** A number as JSON cannot lose it: NaN, the infinities and −0 spelled out. */
const exactNumber = (_key: string, value: unknown): unknown => {
  if (value instanceof Set) return [...value].map(String).sort();
  if (typeof value !== 'number') return value;
  if (Number.isNaN(value)) return 'NaN';
  if (Object.is(value, -0)) return '-0';
  return Number.isFinite(value) ? value : String(value);
};
const spellExact = (value: unknown): string => JSON.stringify(value, exactNumber) ?? 'undefined';

function leavesIn(value: unknown): number {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return 1;
  if (value === null || typeof value !== 'object') return 0;
  let n = 0;
  for (const v of Object.values(value)) n += leavesIn(v);
  return n;
}

function methodsOf(facts: object): number {
  const own = Object.keys(facts).filter((k) => typeof Reflect.get(facts, k) === 'function');
  const proto = Object.getPrototypeOf(facts) as object | null;
  const inherited =
    proto === null || proto === Object.prototype
      ? []
      : Object.getOwnPropertyNames(proto).filter((k) => k !== 'constructor' && typeof Reflect.get(proto, k) === 'function');
  return new Set([...own, ...inherited]).size;
}

function numbersIn(value: unknown): number {
  if (typeof value === 'number') return 1;
  if (value === null || typeof value !== 'object') return 0;
  let n = 0;
  for (const v of Object.values(value)) n += numbersIn(v);
  return n;
}

const ANSWER_SPELLING: Readonly<Record<string, (value: unknown) => unknown>> = {
  survey: (v) => (typeof v === 'object' && v !== null ? { ...(v as Record<string, unknown>), source: '(the poser that drew it)' } : v),
  posedTint: (v) => {
    if (typeof v !== 'object' || v === null) return v;
    const t = v as { light: { r: number; g: number; b: number; a: number }; dark: { r: number; g: number; b: number } | null };
    return { light: [t.light.r, t.light.g, t.light.b, t.light.a], dark: t.dark === null ? null : [t.dark.r, t.dark.g, t.dark.b] };
  },
  loadedDark: (v) => (typeof v === 'object' && v !== null ? [(v as { r: number }).r, (v as { g: number }).g, (v as { b: number }).b] : v),
  animations: (v) =>
    Array.isArray(v)
      ? (v as Array<{ name: string; duration: number; timelineDurations: readonly number[] }>).map((a) => [
          a.name,
          a.duration,
          [...a.timelineDurations].sort((x, y) => x - y),
        ])
      : v,
};

const answerOf = (name: string, value: unknown): unknown =>
  Object.hasOwn(ANSWER_SPELLING, name) ? ANSWER_SPELLING[name](value) : value;

export const silentVerdicts = (): Verdicts => ({ fail: () => {}, skip: () => {}, stats: {} });

export interface AskedFamily {
  family: FactFamily;
  spine: object;
  model: () => object;
  whole: string[];
  ask: (facts: object) => void;
  spelling?: Readonly<Record<string, (value: unknown) => unknown>>;
}

export function askFamilies(families: readonly AskedFamily[]): PosedFactTally[] {
  const out: PosedFactTally[] = [];
  for (const { family, spine, model: modelFacts, whole, ask, spelling } of families) {
    const spellAnswer = (name: string, value: unknown): unknown =>
      spelling !== undefined && Object.hasOwn(spelling, name) ? spelling[name](value) : answerOf(name, value);
    const tally: PosedFactTally = {
      family, questions: 0, methods: methodsOf(spine), leaves: 0, values: 0, equal: 0, refused: [], differing: [],
    };
    out.push(tally);
    const asked: Array<{ name: string; args: unknown[]; answer: unknown }> = [];
    const recording = new Proxy(spine, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]): unknown => {
          const answer: unknown = Reflect.apply(value, target, args);
          asked.push({ name: String(prop), args, answer });
          return answer;
        };
      },
    });
    ask(recording);
    let facts: object;
    try {
      facts = modelFacts();
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      tally.questions++;
      tally.refused.push({ question: '(the supplier)', why: err.message });
      continue;
    }
    const compare = (question: string, name: string, spineAnswer: unknown, answer: () => unknown): void => {
      tally.questions++;
      const a = spellAnswer(name, spineAnswer);
      tally.values += numbersIn(a);
      tally.leaves = (tally.leaves ?? 0) + leavesIn(a);
      let b: unknown;
      try {
        b = spellAnswer(name, answer());
      } catch (err) {
        if (!(err instanceof CoreInputError)) throw err;
        tally.refused.push({ question, why: err.message });
        return;
      }
      const sa = spellExact(a);
      const sb = spellExact(b);
      if (sa === sb) tally.equal++;
      else tally.differing.push({ question, spine: sa, model: sb });
    };
    for (const name of whole) compare(name, name, Reflect.get(spine, name), () => Reflect.get(facts, name));
    tally.calls = asked.length;
    for (const { name, args, answer } of asked) {
      compare(`${name}(${spellExact(args).slice(1, -1)})`, name, answer, () => {
        const method: unknown = Reflect.get(facts, name);
        if (typeof method !== 'function') throw new Error(`internal: the model side's ${family} facts have no ${name}`);
        return Reflect.apply(method, facts, args);
      });
    }
  }
  return out;
}

/** Tallies of one family, summed across builds. */
export function sumPosedTallies<T extends PosedFactTally>(into: Map<string, T>, more: readonly T[]): void {
  for (const t of more) {
    const held: T = into.get(t.family) ?? {
      ...t, questions: 0, calls: 0, leaves: 0, values: 0, equal: 0, refused: [], differing: [],
    };
    held.questions += t.questions;
    held.calls = (held.calls ?? 0) + (t.calls ?? 0);
    held.methods = Math.max(held.methods ?? 0, t.methods ?? 0);
    held.leaves = (held.leaves ?? 0) + (t.leaves ?? 0);
    held.values += t.values;
    held.equal += t.equal;
    held.refused.push(...t.refused);
    held.differing.push(...t.differing);
    into.set(t.family, held);
  }
}
