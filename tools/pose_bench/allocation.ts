import * as jsc from 'bun:jsc';
import { spawnSync } from 'node:child_process';
import { openTrack, readModel, underSkin, type LiveTrack, type RawPose } from '../../src/core/entry.ts';
import type { StageHooks } from '../../src/core/index.ts';
import { buildFrameSource, frameOfPost199, frameOfPre199 } from './frames.ts';
import { deformedWorldVerticesPre1580, worldVerticesPre1580 } from './legacy-vertices.ts';
import { BENCH_ENTRY, REPO_ROOT } from './paths.ts';
import type { RigArmConfig } from './rig-arm.ts';
import { DT, RIG_STAGES, type RigStage } from './stages.ts';

// ---------------------------------------------------------------------------
// Dedicated per-stage allocated-bytes pass (`BUN_JSC_useGC=0` child process)
// ---------------------------------------------------------------------------

export interface StageAllocationReport {
  perStageBytes: Record<RigStage, number>;
  totalBytes: number;
}

export type AllocWorkerMode = 'default' | 'pre1580' | 'pre199' | 'planted-unretained';

export const UNRETAINED_TEMP_ARRAY_COUNT = 256; // 256 × 64 B (4-element JSArray cell + butterfly) = 16,384 B/frame

export function touchUnretainedTemp(v: unknown): number {
  return Array.isArray(v) ? v.length : typeof v === 'object' && v !== null ? 1 : 0;
}
(jsc as unknown as { noInline?: (fn: (v: unknown) => number) => void }).noInline?.(touchUnretainedTemp);

export function configForAllocWorkerMode(mode: AllocWorkerMode): RigArmConfig {
  switch (mode) {
    case 'pre1580':
      return {
        label: 'pre-#1580',
        plant: { vertices: worldVerticesPre1580, deformedVertices: deformedWorldVerticesPre1580 },
      };
    case 'pre199':
      return { label: 'pre-#199', frameFn: frameOfPre199 };
    case 'planted-unretained':
      return {
        label: 'alloc-constraints-unretained',
        plant: {
          constraints: (records) => {
            for (let i = 0; i < UNRETAINED_TEMP_ARRAY_COUNT; i++) {
              // Allocate a 4-element temporary array (same shape as `valuesAt`
              // in `src/core/animation.ts`), pass it to a `noInline` consumer
              // that only reads `.length`, and do NOT retain the array anywhere.
              touchUnretainedTemp([i, i + 1, i + 2, i + 3]);
            }
            return records;
          },
        },
      };
    case 'default':
      return { label: 'rig-c', frameFn: frameOfPost199 };
  }
}

function workerModeForConfig(config: RigArmConfig): AllocWorkerMode | null {
  if (config.frameFn === frameOfPre199 || config.label === 'pre-#199') return 'pre199';
  if (config.plant?.vertices === worldVerticesPre1580 || config.label === 'pre-#1580') return 'pre1580';
  if (config.label === 'alloc-constraints-unretained') return 'planted-unretained';
  if (config.plant === undefined || Object.keys(config.plant).length === 0) return 'default';
  return null;
}

export function measureStageAllocationsInProcess(
  modelText: string,
  parsedModel: unknown,
  config: RigArmConfig,
  instances = 10,
  warmupFrames = 45,
  sampleFrames = 160,
): StageAllocationReport {
  const doc = readModel(modelText);
  const view = underSkin(doc, 'default');
  const source = buildFrameSource(view, parsedModel);
  const frameFn = config.frameFn ?? frameOfPost199;

  const cur: Record<RigStage, number> = {
    timeline: 0,
    world: 0,
    constraints: 0,
    geometry: 0,
    readout: 0,
    frame: 0,
  };

  let active = false;
  let m0 = 0;
  const hooks: StageHooks = {
    begin(_s) {
      if (!active) return;
      m0 = process.memoryUsage().heapUsed;
    },
    end(s) {
      if (!active) return;
      cur[s] += process.memoryUsage().heapUsed - m0;
    },
  };

  const tracks: LiveTrack[] = [];
  for (let i = 0; i < instances; i++) {
    const t = openTrack(view, 'walk', { loop: true, reset: 'setup' }, { ...config.plant, stage: hooks });
    const offset = (i * 0.07) % 1.0;
    if (offset > 0) t.step(offset);
    tracks.push(t);
  }

  const warmupPoses: RawPose[] = [];
  for (let w = 0; w < warmupFrames; w++) {
    for (let i = 0; i < tracks.length; i++) {
      warmupPoses.push(tracks[i].step(DT));
    }
  }

  const totalSteps = instances * sampleFrames;
  const poses = new Array<RawPose>(totalSteps);
  let pIdx = 0;
  active = true;
  for (let f = 0; f < sampleFrames; f++) {
    for (let i = 0; i < tracks.length; i++) {
      poses[pIdx++] = tracks[i].step(DT);
    }
  }
  active = false;

  for (let k = 0; k < warmupPoses.length; k++) {
    touchUnretainedTemp(frameFn(source, warmupPoses[k]));
  }
  const fm0 = process.memoryUsage().heapUsed;
  for (let k = 0; k < poses.length; k++) {
    touchUnretainedTemp(frameFn(source, poses[k]));
  }
  cur.frame = process.memoryUsage().heapUsed - fm0;

  const perStageBytes = {} as Record<RigStage, number>;
  let totalBytes = 0;
  for (const s of RIG_STAGES) {
    const val = Math.round(cur[s] / totalSteps);
    perStageBytes[s] = val;
    totalBytes += val;
  }
  return { perStageBytes, totalBytes };
}

export function measureStageAllocations(
  modelText: string,
  parsedModel: unknown,
  config: RigArmConfig,
  instances = 10,
  warmupFrames = 45,
  sampleFrames = 160,
): StageAllocationReport {
  const mode = workerModeForConfig(config);
  if (process.env.BUN_JSC_useGC === '0' || mode === null) {
    return measureStageAllocationsInProcess(modelText, parsedModel, config, instances, warmupFrames, sampleFrames);
  }
  const res = spawnSync(
    process.execPath,
    [BENCH_ENTRY, '--alloc-worker', mode],
    {
      cwd: REPO_ROOT,
      input: modelText,
      encoding: 'utf8',
      env: { ...process.env, BUN_JSC_useGC: '0' },
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  if (res.status !== 0) {
    throw new Error(`--alloc-worker (${mode}) failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout.trim()) as StageAllocationReport;
}
