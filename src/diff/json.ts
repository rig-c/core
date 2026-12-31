import { UsageError } from '../cli/args.ts';

export type Json = Record<string, unknown>;

export function isObj(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function objs(v: unknown): Json[] {
  return arr(v).filter(isObj);
}

export function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

export function num(v: unknown, at: string): number | null {
  if (typeof v !== 'number') return null;
  if (!Number.isFinite(v)) throw new UsageError(`DIFF_NUMBER: ${at} is ${v}, expected a finite number`);
  return v;
}
