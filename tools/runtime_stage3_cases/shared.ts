import { resolve } from 'node:path';

export type Say = (name: string, problems: string[], detail: string) => void;
export const steps = Array.from({ length: 240 }, (_, f) => 0.004 + ((f * 7919) % 97) / 2000);
export const key = (a: number, b: number) => [{ time: 0, value: a }, { time: 1, value: b }];

// The allocation subprocess and gallery recipes resolve from the repository root.
export const runtimeCasesRoot = resolve(import.meta.dir, '../..');
