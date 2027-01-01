import type { BenchCard, InterleaveMode, SkeletonName } from './stages.ts';

interface CliOptions {
  skeletons: SkeletonName[];
  instances: number[];
  frames: number;
  warmup: number;
  interleave: InterleaveMode;
  card: BenchCard;
  verifyControls: boolean;
  repeat: number;
  benchDir?: string;
  jsonOut?: string;
}

function decimalInteger(value: string | undefined): number {
  if (value === undefined || !/^[+-]?\d+$/.test(value.trim())) return NaN;
  return Number.parseInt(value, 10);
}

function readCount(flag: string, value: string | undefined, minimum: 0 | 1): number {
  const count = decimalInteger(value);
  if (!Number.isSafeInteger(count) || count < minimum) {
    const range = minimum === 0 ? 'non-negative' : 'positive';
    throw new Error(`${flag}: expected a ${range} safe integer, got ${JSON.stringify(value)}`);
  }
  return count;
}

function readPath(flag: string, value: string | undefined): string {
  if (value === undefined || value === '' || value.startsWith('--') || value.includes('\0')) {
    throw new Error(`${flag}: expected a path, got ${JSON.stringify(value)}`);
  }
  return value;
}

export function parseCli(argv: readonly string[]): CliOptions {
  let skeletons: SkeletonName[] = ['spineboy', 'raptor'];
  let instances: number[] = [1, 100];
  let frames = 240;
  let warmup = 60;
  let interleave: InterleaveMode = 'frame';
  let card: BenchCard = 'vs-spine';
  let verifyControls = false;
  let repeat = 1;
  let benchDir: string | undefined;
  let jsonOut: string | undefined;
  const seen = new Set<string>();

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (seen.has(arg)) throw new Error(`${arg}: duplicate flag`);
    seen.add(arg);
    if (arg === '--skeleton') {
      const v = argv[++i];
      if (v === 'spineboy' || v === 'raptor') skeletons = [v];
      else if (v === 'both') skeletons = ['spineboy', 'raptor'];
      else throw new Error(`--skeleton: expected spineboy|raptor|both, got ${JSON.stringify(v)}`);
    } else if (arg === '--instances') {
      const v = argv[++i];
      const counts = v?.split(',').map(decimalInteger);
      if (counts === undefined || counts.some((n) => !Number.isSafeInteger(n) || n < 1)) {
        throw new Error(`--instances: invalid ${JSON.stringify(v)}`);
      }
      instances = counts;
    } else if (arg === '--frames') {
      frames = readCount(arg, argv[++i], 1);
    } else if (arg === '--warmup') {
      warmup = readCount(arg, argv[++i], 0);
    } else if (arg === '--interleave') {
      const v = argv[++i];
      if (v !== 'frame' && v !== 'batch') throw new Error(`--interleave: expected frame|batch, got ${JSON.stringify(v)}`);
      interleave = v;
    } else if (arg === '--card') {
      const v = argv[++i];
      if (v !== 'vs-spine' && v !== 'core#1580' && v !== 'play#199' && v !== 'self') {
        throw new Error(`--card: expected vs-spine|core#1580|play#199|self, got ${JSON.stringify(v)}`);
      }
      card = v;
    } else if (arg === '--verify-controls') {
      verifyControls = true;
    } else if (arg === '--repeat') {
      repeat = readCount(arg, argv[++i], 1);
    } else if (arg === '--bench-dir') {
      benchDir = readPath(arg, argv[++i]);
    } else if (arg === '--json-out') {
      jsonOut = readPath(arg, argv[++i]);
    } else {
      throw new Error(`unknown argument: ${JSON.stringify(arg)}`);
    }
  }
  return { skeletons, instances, frames, warmup, interleave, card, verifyControls, repeat, benchDir, jsonOut };
}
