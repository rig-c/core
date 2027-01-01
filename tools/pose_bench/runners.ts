import { createSpineInstances, stepSpineArm } from './spine-arm.ts';
import { createRigArm, stepRigArm, type RigArmConfig } from './rig-arm.ts';
import { measureStageAllocations, type StageAllocationReport } from './allocation.ts';
import {
  DT, MAPPED_GROUPS, RIG_STAGES, SPINE_STAGES,
  type InterleaveMode, type MappedGroup, type RigStage, type SkeletonName, type SpineStage,
} from './stages.ts';
import { buildPairedRows, computeStats, type PairedStageRow, type StageStats } from './statistics.ts';

export interface RigVsRigResult {
  skeleton: SkeletonName;
  instances: number;
  frames: number;
  interleave: InterleaveMode;
  armALabel: string;
  armBLabel: string;
  rows: PairedStageRow[];
  allocA?: StageAllocationReport;
  allocB?: StageAllocationReport;
}

export function runRigVsRigBench(
  skeleton: SkeletonName,
  modelText: string,
  parsedModel: unknown,
  instances: number,
  frames: number,
  warmup: number,
  interleave: InterleaveMode,
  configA: RigArmConfig,
  configB: RigArmConfig,
  includeAlloc = true,
  subStepsOverride?: number,
): RigVsRigResult {
  Bun.gc(true);
  const subSteps = subStepsOverride ?? (instances < 16 ? Math.ceil(16 / instances) : 1);
  const armA = createRigArm(modelText, parsedModel, instances, configA);
  const armB = createRigArm(modelText, parsedModel, instances, configB);
  const scratchA: Record<RigStage, number> = { timeline: 0, world: 0, constraints: 0, geometry: 0, readout: 0, frame: 0 };
  const scratchB: Record<RigStage, number> = { timeline: 0, world: 0, constraints: 0, geometry: 0, readout: 0, frame: 0 };

  for (let w = 0; w < warmup; w++) {
    stepRigArm(armA, DT, scratchA, subSteps);
    stepRigArm(armB, DT, scratchB, subSteps);
  }
  Bun.gc(true);
  Bun.gc(true);

  const keys = [...RIG_STAGES, 'total'] as const;
  type Key = (typeof keys)[number];
  const seriesA: Record<Key, number[]> = { timeline: [], world: [], constraints: [], geometry: [], readout: [], frame: [], total: [] };
  const seriesB: Record<Key, number[]> = { timeline: [], world: [], constraints: [], geometry: [], readout: [], frame: [], total: [] };

  const recordA = (): void => {
    let sum = 0;
    for (const s of RIG_STAGES) {
      seriesA[s].push(scratchA[s]);
      sum += scratchA[s];
    }
    seriesA.total.push(sum);
  };
  const recordB = (): void => {
    let sum = 0;
    for (const s of RIG_STAGES) {
      seriesB[s].push(scratchB[s]);
      sum += scratchB[s];
    }
    seriesB.total.push(sum);
  };

  let sink = 0;
  if (interleave === 'frame') {
    for (let f = 0; f < frames; f++) {
      if ((f & 1) === 0) {
        sink += stepRigArm(armA, DT, scratchA, subSteps);
        sink += stepRigArm(armB, DT, scratchB, subSteps);
      } else {
        sink += stepRigArm(armB, DT, scratchB, subSteps);
        sink += stepRigArm(armA, DT, scratchA, subSteps);
      }
      recordA();
      recordB();
    }
  } else {
    const rounds = 6;
    const perRound = Math.max(1, Math.floor(frames / rounds));
    for (let r = 0; r < rounds; r++) {
      if ((r & 1) === 0) {
        for (let f = 0; f < perRound; f++) {
          sink += stepRigArm(armA, DT, scratchA, subSteps);
          recordA();
        }
        for (let f = 0; f < perRound; f++) {
          sink += stepRigArm(armB, DT, scratchB, subSteps);
          recordB();
        }
      } else {
        for (let f = 0; f < perRound; f++) {
          sink += stepRigArm(armB, DT, scratchB, subSteps);
          recordB();
        }
        for (let f = 0; f < perRound; f++) {
          sink += stepRigArm(armA, DT, scratchA, subSteps);
          recordA();
        }
      }
    }
  }
  if (sink === -1) console.error(sink);
  armA.tracks.length = 0;
  armB.tracks.length = 0;
  Bun.gc(true);
  Bun.gc(true);

  const rows = buildPairedRows(keys, seriesA, seriesB);
  const allocA = includeAlloc ? measureStageAllocations(modelText, parsedModel, configA) : undefined;
  const allocB = includeAlloc ? measureStageAllocations(modelText, parsedModel, configB) : undefined;

  return {
    skeleton,
    instances,
    frames: seriesA.total.length,
    interleave,
    armALabel: configA.label,
    armBLabel: configB.label,
    rows,
    allocA,
    allocB,
  };
}

export interface SpineVsRigResult {
  skeleton: SkeletonName;
  instances: number;
  frames: number;
  interleave: InterleaveMode;
  rigStages: Record<RigStage | 'total', StageStats>;
  spineStages: Record<SpineStage | 'total', StageStats>;
  mappedRows: PairedStageRow[];
  allocRig?: StageAllocationReport;
}

export function runSpineVsRigBench(
  skeleton: SkeletonName,
  modelText: string,
  parsedModel: unknown,
  spineJsonText: string,
  atlasText: string,
  instances: number,
  frames: number,
  warmup: number,
  interleave: InterleaveMode,
  includeAlloc = true,
  subStepsOverride?: number,
): SpineVsRigResult {
  Bun.gc(true);
  const subSteps = subStepsOverride ?? (instances < 16 ? Math.ceil(16 / instances) : 1);
  const spineArm = createSpineInstances(spineJsonText, atlasText, instances);
  const rigArm = createRigArm(modelText, parsedModel, instances, { label: 'rig-c' });
  const scratchSpine: Record<SpineStage, number> = { timeline: 0, world: 0, geometry: 0 };
  const scratchRig: Record<RigStage, number> = { timeline: 0, world: 0, constraints: 0, geometry: 0, readout: 0, frame: 0 };

  for (let w = 0; w < warmup; w++) {
    stepSpineArm(spineArm, DT, scratchSpine, subSteps);
    stepRigArm(rigArm, DT, scratchRig, subSteps);
  }
  Bun.gc(true);
  Bun.gc(true);

  const rigKeys = [...RIG_STAGES, 'total'] as const;
  const spineKeys = [...SPINE_STAGES, 'total'] as const;
  const rigSeries: Record<(typeof rigKeys)[number], number[]> = {
    timeline: [],
    world: [],
    constraints: [],
    geometry: [],
    readout: [],
    frame: [],
    total: [],
  };
  const spineSeries: Record<(typeof spineKeys)[number], number[]> = {
    timeline: [],
    world: [],
    geometry: [],
    total: [],
  };
  const mappedSpine: Record<MappedGroup, number[]> = {
    timeline: [],
    'world+constraints': [],
    'geometry+readout+frame': [],
    total: [],
  };
  const mappedRig: Record<MappedGroup, number[]> = {
    timeline: [],
    'world+constraints': [],
    'geometry+readout+frame': [],
    total: [],
  };

  const recordSpine = (): void => {
    const total = scratchSpine.timeline + scratchSpine.world + scratchSpine.geometry;
    spineSeries.timeline.push(scratchSpine.timeline);
    spineSeries.world.push(scratchSpine.world);
    spineSeries.geometry.push(scratchSpine.geometry);
    spineSeries.total.push(total);
    mappedSpine.timeline.push(scratchSpine.timeline);
    mappedSpine['world+constraints'].push(scratchSpine.world);
    mappedSpine['geometry+readout+frame'].push(scratchSpine.geometry);
    mappedSpine.total.push(total);
  };

  const recordRig = (): void => {
    let total = 0;
    for (const s of RIG_STAGES) {
      rigSeries[s].push(scratchRig[s]);
      total += scratchRig[s];
    }
    rigSeries.total.push(total);
    mappedRig.timeline.push(scratchRig.timeline);
    mappedRig['world+constraints'].push(scratchRig.world + scratchRig.constraints);
    mappedRig['geometry+readout+frame'].push(scratchRig.geometry + scratchRig.readout + scratchRig.frame);
    mappedRig.total.push(total);
  };

  let sink = 0;
  if (interleave === 'frame') {
    for (let f = 0; f < frames; f++) {
      if ((f & 1) === 0) {
        sink += stepSpineArm(spineArm, DT, scratchSpine, subSteps);
        sink += stepRigArm(rigArm, DT, scratchRig, subSteps);
      } else {
        sink += stepRigArm(rigArm, DT, scratchRig, subSteps);
        sink += stepSpineArm(spineArm, DT, scratchSpine, subSteps);
      }
      recordSpine();
      recordRig();
    }
  } else {
    const rounds = 6;
    const perRound = Math.max(1, Math.floor(frames / rounds));
    for (let r = 0; r < rounds; r++) {
      if ((r & 1) === 0) {
        for (let f = 0; f < perRound; f++) {
          sink += stepSpineArm(spineArm, DT, scratchSpine, subSteps);
          recordSpine();
        }
        for (let f = 0; f < perRound; f++) {
          sink += stepRigArm(rigArm, DT, scratchRig, subSteps);
          recordRig();
        }
      } else {
        for (let f = 0; f < perRound; f++) {
          sink += stepRigArm(rigArm, DT, scratchRig, subSteps);
          recordRig();
        }
        for (let f = 0; f < perRound; f++) {
          sink += stepSpineArm(spineArm, DT, scratchSpine, subSteps);
          recordSpine();
        }
      }
    }
  }
  if (sink === -1) console.error(sink);
  spineArm.length = 0;
  rigArm.tracks.length = 0;
  Bun.gc(true);
  Bun.gc(true);

  const rigStages = {} as Record<RigStage | 'total', StageStats>;
  for (const k of rigKeys) rigStages[k] = computeStats(rigSeries[k]);
  const spineStages = {} as Record<SpineStage | 'total', StageStats>;
  for (const k of spineKeys) spineStages[k] = computeStats(spineSeries[k]);

  const mappedRows = buildPairedRows(MAPPED_GROUPS, mappedSpine, mappedRig);
  const allocRig = includeAlloc ? measureStageAllocations(modelText, parsedModel, { label: 'rig-c' }) : undefined;

  return {
    skeleton,
    instances,
    frames: rigSeries.total.length,
    interleave,
    rigStages,
    spineStages,
    mappedRows,
    allocRig,
  };
}
