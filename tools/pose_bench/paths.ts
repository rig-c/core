import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BENCH_ENTRY = fileURLToPath(new URL('../pose_bench.ts', import.meta.url));
const HERE = dirname(BENCH_ENTRY);
export const REPO_ROOT = resolve(HERE, '..');
