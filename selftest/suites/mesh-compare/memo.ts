import { reduceMesh, writeMeshQualityReport } from '../../../src/mesh.ts';
import { createHash } from 'node:crypto';

/** A value computed on first read and kept: the suite's shared setup, made only in the process whose units read it. */
export function lazily<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

/**
 * The key a memo entry is stored under (issue #1300): the entry point's name
 * and a digest of its whole input, every leaf spelled so that values JSON
 * would merge stay apart (`-0`, `NaN`, `±Infinity`, `undefined`), a typed
 * array by a digest of its bytes, and keys in the input's own order — an input
 * built in another key order is another key, a miss rather than a guess.
 * Refuses anything it cannot spell exactly: a function, a Map, a Set or any
 * other class instance, whose JSON is `{}` whatever it holds.
 */
export function meshCompareMemoKey(entry: string, input: unknown): string {
  const hash = createHash('sha256');
  const walk = (v: unknown, at: string): void => {
    if (v === undefined) return void hash.update('u;');
    if (v === null) return void hash.update('z;');
    if (typeof v === 'number') return void hash.update(`n${Object.is(v, -0) ? '-0' : String(v)};`);
    if (typeof v === 'string') return void hash.update(`s${v.length}:${v};`);
    if (typeof v === 'boolean') return void hash.update(v ? 't;' : 'f;');
    if (ArrayBuffer.isView(v)) {
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      return void hash.update(`b${v.constructor.name}${bytes.length}:`).update(bytes).update(';');
    }
    if (Array.isArray(v)) {
      hash.update(`a${v.length}[`);
      v.forEach((x, i) => walk(x, `${at}[${i}]`));
      return void hash.update(']');
    }
    if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
      const keys = Object.keys(v);
      hash.update(`o${keys.length}{`);
      for (const k of keys) {
        hash.update(`k${k.length}:${k}=`);
        walk((v as Record<string, unknown>)[k], `${at}.${k}`);
      }
      return void hash.update('}');
    }
    throw new Error(`meshCompareMemoKey: ${entry} input${at} is a ${typeof v === 'object' ? (v as object).constructor?.name ?? 'object' : typeof v}, which no key can spell exactly`);
  };
  walk(input, '');
  return `${entry}:${hash.digest('hex')}`;
}

/**
 * A run memo for one process of the mesh-compare suite (issue #1300): an
 * unplanted, unobserved run is computed once per key and every later read of
 * the key gets the same value. Determinism is the contract (A18), so a hit is
 * the value a fresh computation of the same input would give — `MQ142` holds
 * that against a fresh run, and a planted entry against it.
 *
 * 🔒 Two things it never does. A planted or observed run is not stored: the
 * callers reach the memo only with no plant and no observer, so a plant's
 * result cannot be read back under the unplanted key. And a stored value is not
 * handed out changed: its bytes are taken when it is stored and read again on
 * every hit, and a hit whose value no longer reads as it was stored throws,
 * naming the key — a control that edited a shared run in place would
 * otherwise hand its edit to every control after it.
 *
 * ⚠️ A control whose claim is that two calls write one text (MQ106's second
 * call with the amplitude, MQ140's second call without the field) calls the
 * module directly for its second run: through the memo that comparison would
 * read one object twice and could not fail.
 *
 * 📏 What it holds is reductions only, because that is all the suite repeats.
 * Measured on main at 43545f9 over every reduction and comparison the suite
 * made (411 calls): the unplanted, unobserved reductions that repeated an
 * earlier input — the ramp's strict run read by nine controls, the traced
 * boundary's runs, a budget cut read twice — came to about 6.5 s of the
 * suite's 120 s, and the one posed comparison that repeated an input is
 * MQ115's, whose claim is that it does. The bisections, the opt-in variants,
 * the plants and the observed runs, which are the rest of the cost, are each
 * made once.
 */
export class MeshCompareMemo {
  private readonly entries = new Map<string, { value: unknown; bytes: string }>();
  hits = 0;
  misses = 0;
  run<T>(key: string, bytesOf: (value: T) => string, compute: () => T): T {
    const at = this.entries.get(key);
    if (at !== undefined) {
      if (bytesOf(at.value as T) !== at.bytes) throw new Error(`mesh-compare memo: the entry ${key} no longer reads as it was stored — a reader changed a shared run in place`);
      this.hits++;
      return at.value as T;
    }
    const value = compute();
    this.entries.set(key, { value, bytes: bytesOf(value) });
    this.misses++;
    return value;
  }
  /** Whether `key` holds an entry, read without counting a hit. */
  has(key: string): boolean {
    return this.entries.has(key);
  }
  /** `MQ142`'s plant only: `value` stored under `key` in place of a computation. */
  plantEntry<T>(key: string, value: T, bytesOf: (value: T) => string): void {
    this.entries.set(key, { value, bytes: bytesOf(value) });
  }
}

/** A reduction's bytes, the report as written and the mesh: what a memo entry is fingerprinted by and `MQ142` compares. */
export function reductionBytes(r: ReturnType<typeof reduceMesh>): string {
  return writeMeshQualityReport(r.report) + JSON.stringify(r.mesh);
}
