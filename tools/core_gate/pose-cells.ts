import type { OracleDocument } from '../pose_oracle.ts';

/** The blocks of a pose the runtime poser writes, compared cell by cell (`strictPoseDiff`) as well as by `compare`. */
export const RUNTIME_POSE_BLOCKS = ['bones', 'slots', 'drawOrder', 'attachments', 'clips', 'clipped'] as const;

/** The numbers in a value, counted — what a cell-by-cell comparison of it compared. */
function numbersIn(v: unknown): number {
  if (typeof v === 'number') return 1;
  if (Array.isArray(v)) return v.reduce((n: number, x) => n + numbersIn(x), 0);
  return 0;
}

// Raw dumps fold signed zero and encode non-finite readings as null.
// A leaked NaN, infinity or array hole must never compare equal to that null.
function sameCell(x: unknown, y: unknown): boolean {
  if (Array.isArray(x)) {
    if (!Array.isArray(y) || x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!sameCell(x[i], y[i])) return false;
    return true;
  }
  return x === y && (x === null || typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x)));
}

function describe(value: unknown): string {
  if (value === undefined) return 'undefined';
  return JSON.stringify(value, (_key, cell: unknown) =>
    typeof cell === 'number' && !Number.isFinite(cell) ? String(cell) : cell === undefined ? 'undefined' : cell,
  );
}

/**
 * The first difference between raw poses, or null. Compare shared blocks at
 * setup and at every sample of every animation the second carries. `compare`
 * leaves a bone out where either side's matrix is ill-conditioned; this reads
 * every cell, so the two together are tolerance 0 with no exception.
 */
export function strictPoseDiff(oracle: OracleDocument, runtime: OracleDocument): { first: string | null; poses: number; values: number } {
  let poses = 0;
  let values = 0;
  const pose = <K extends string>(where: string, a: Record<K, unknown>, b: Record<K, unknown>, fields: readonly K[]): string | null => {
    poses++;
    for (const f of fields) {
      const x = a[f];
      const y = b[f];
      const block = `${where === 'setup' ? 'setup' : 'animations'}.${f}`;
      if (f !== 't' && ((x === null && oracle.absent?.some(([key]) => key === block)) ||
          (y === null && runtime.absent?.some(([key]) => key === block)))) continue;
      values += numbersIn(y);
      if (f === 't' ? typeof x === 'number' && Number.isFinite(x) && x === y : Array.isArray(x) && sameCell(x, y)) continue;
      if (Array.isArray(x) && Array.isArray(y)) {
        const at = x.findIndex((row, i) => !sameCell(row, y[i]));
        const k = at < 0 ? Math.min(x.length, y.length) : at;
        return `${where}.${f}[${k}]: the oracle ${describe(x[k]).slice(0, 160)}, the runtime ${describe(y[k]).slice(0, 160)}`;
      }
      return `${where}.${f}: the oracle ${describe(x)}, the runtime ${describe(y)}`;
    }
    return null;
  };
  const setup = pose('setup', oracle.setup, runtime.setup, RUNTIME_POSE_BLOCKS);
  if (setup !== null) return { first: setup, poses, values };
  for (const a of runtime.animations ?? []) {
    const o = oracle.animations?.find((x) => x.name === a.name);
    if (o === undefined) return { first: `animation "${a.name}": the oracle has none`, poses, values };
    if (o.duration === null || !Number.isFinite(o.duration) || o.duration !== a.duration || o.samples.length !== a.samples.length) return { first: `animation "${a.name}": the oracle's duration ${o.duration} over ${o.samples.length} sample(s), the runtime's ${a.duration} over ${a.samples.length}`, poses, values };
    for (let i = 0; i < a.samples.length; i++) {
      const first = pose(`animation "${a.name}" sample ${i}`, o.samples[i], a.samples[i], ['t', 'events', ...RUNTIME_POSE_BLOCKS]);
      if (first !== null) return { first, poses, values };
    }
  }
  return { first: null, poses, values };
}
