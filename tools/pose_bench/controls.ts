import { worldTransforms } from '../../src/core/world.ts';
import { configForAllocWorkerMode, measureStageAllocations, UNRETAINED_TEMP_ARRAY_COUNT } from './allocation.ts';
import type { RigArmConfig } from './rig-arm.ts';
import { runRigVsRigBench, type SpineVsRigResult } from './runners.ts';
import { RIG_STAGES, type RigStage } from './stages.ts';
import type { StageStats } from './statistics.ts';

// ---------------------------------------------------------------------------
// Verification Bar 2: Planted Controls (`--verify-controls`)
// ---------------------------------------------------------------------------

export interface PlantedControlsReport {
  busyLoopStage: RigStage;
  busyLoopTargetUs: number;
  busyLoopDeltaUsByStage: Record<RigStage, number>;
  busyLoopPassed: boolean;
  allocStage: RigStage;
  allocUnretainedArrays: number;
  allocExpectedBytes: number;
  allocDeltaBytesByStage: Record<RigStage, number>;
  allocPassed: boolean;
  driftControlStage: RigStage;
  driftControlRun1Us: number;
  driftControlRun2Us: number;
  driftControlTotalUs: number;
  driftControlDiffPct: number;
  driftControlShareDeltaPct: number;
  driftControlWithin2Pct: boolean;
  driftControlPassed: boolean;
}

export function verifyPlantedControls(modelText: string, parsedModel: unknown): PlantedControlsReport {
  // 1. Busy-loop control planted in `world` (`plant.evaluate`)
  const busyLoopTargetUs = 120;
  const busyConfig: RigArmConfig = {
    label: 'busy-world',
    plant: {
      evaluate: (bones, active) => {
        const deadline = Bun.nanoseconds() + busyLoopTargetUs * 1000;
        while (Bun.nanoseconds() < deadline) {
          // deliberate busy wait inside `world`
        }
        return worldTransforms(bones, active);
      },
    },
  };
  const busyRun = runRigVsRigBench(
    'spineboy',
    modelText,
    parsedModel,
    1,
    120,
    200,
    'frame',
    { label: 'base' },
    busyConfig,
    false,
    1,
  );
  const busyLoopDeltaUsByStage = {} as Record<RigStage, number>;
  for (const s of RIG_STAGES) {
    const row = busyRun.rows.find((r) => r.stage === s);
    busyLoopDeltaUsByStage[s] = row?.delta.p50 ?? 0;
  }
  const worldDelta = busyLoopDeltaUsByStage.world;
  const otherMaxBusyDelta = Math.max(
    ...RIG_STAGES.filter((s) => s !== 'world').map((s) => Math.abs(busyLoopDeltaUsByStage[s])),
  );
  const busyLoopPassed = worldDelta >= busyLoopTargetUs * 0.8 && otherMaxBusyDelta < 10;

  // 2. Unretained temporary per-frame allocation control planted in `constraints`
  // (`plant.constraints` allocates 256 4-element `[i, i+1, i+2, i+3]` temporary
  // arrays per frame — 16,384 B theoretical — passes each to `noInline`
  // `touchUnretainedTemp` and retains NOTHING). Measured in a child process with
  // `BUN_JSC_useGC=0`.
  const allocUnretainedArrays = UNRETAINED_TEMP_ARRAY_COUNT;
  const allocExpectedBytes = allocUnretainedArrays * 64; // 16,384 B
  const baseAlloc = measureStageAllocations(modelText, parsedModel, configForAllocWorkerMode('default'));
  const plantedAlloc = measureStageAllocations(modelText, parsedModel, configForAllocWorkerMode('planted-unretained'));
  const allocDeltaBytesByStage = {} as Record<RigStage, number>;
  for (const s of RIG_STAGES) {
    allocDeltaBytesByStage[s] = plantedAlloc.perStageBytes[s] - baseAlloc.perStageBytes[s];
  }
  const constraintsAllocDelta = allocDeltaBytesByStage.constraints;
  const otherMaxAllocDelta = Math.max(
    ...RIG_STAGES.filter((s) => s !== 'constraints').map((s) => Math.abs(allocDeltaBytesByStage[s])),
  );
  const allocPassed =
    constraintsAllocDelta >= allocExpectedBytes * 0.88 &&
    otherMaxAllocDelta <= allocExpectedBytes * 0.1;

  // 3. Per-stage relative repeatability drift control (`1 µs → 2 µs` inside a `1000 µs` total):
  // `world` doubles from `1.00 µs` to `2.00 µs` (`+100.00%` relative stage drift) while its
  // share of `total` (`1000.00 µs`) only moves from `0.10%` to `0.20%` (`shareDeltaPct = +0.10%`).
  // `compareRepeatability` must apply the 2% threshold to each stage's own relative drift
  // (`Math.abs(diffPct) <= 2.0`) and therefore mark `world` as `within2Pct === false`.
  const stat = (p50: number): StageStats => ({ p50, p95: p50, mean: p50, iqr: 0 });
  const syntheticRun = (worldUs: number, readoutUs: number): SpineVsRigResult => ({
    skeleton: 'spineboy',
    instances: 100,
    frames: 240,
    interleave: 'frame',
    rigStages: {
      timeline: stat(200),
      world: stat(worldUs),
      constraints: stat(200),
      geometry: stat(200),
      readout: stat(readoutUs),
      frame: stat(100),
      total: stat(200 + worldUs + 200 + 200 + readoutUs + 100),
    },
    spineStages: { timeline: stat(200), world: stat(400), geometry: stat(400), total: stat(1000) },
    mappedRows: [],
  });
  const synthRows = compareRepeatability([syntheticRun(1, 299)], [syntheticRun(2, 298)]);
  const worldDriftRow = synthRows.find((r) => r.stage === 'world')!;
  const driftControlPassed =
    Math.abs(worldDriftRow.diffPct - 100) < 1e-9 &&
    Math.abs(worldDriftRow.shareDeltaPct - 0.1) < 1e-9 &&
    worldDriftRow.within2Pct === false;

  return {
    busyLoopStage: 'world',
    busyLoopTargetUs,
    busyLoopDeltaUsByStage,
    busyLoopPassed,
    allocStage: 'constraints',
    allocUnretainedArrays,
    allocExpectedBytes,
    allocDeltaBytesByStage,
    allocPassed,
    driftControlStage: 'world',
    driftControlRun1Us: worldDriftRow.run1P50Us,
    driftControlRun2Us: worldDriftRow.run2P50Us,
    driftControlTotalUs: 1000,
    driftControlDiffPct: worldDriftRow.diffPct,
    driftControlShareDeltaPct: worldDriftRow.shareDeltaPct,
    driftControlWithin2Pct: worldDriftRow.within2Pct,
    driftControlPassed,
  };
}

// ---------------------------------------------------------------------------
// Repeatability comparison between two invocations (`<= 2%` per stage bar)
// ---------------------------------------------------------------------------

export interface RepeatabilityRow {
  caseKey: string;
  stage: string;
  run1P50Us: number;
  run2P50Us: number;
  diffPct: number;
  share1Pct: number;
  share2Pct: number;
  shareDeltaPct: number;
  within2Pct: boolean;
}

export function compareRepeatability(run1: SpineVsRigResult[], run2: SpineVsRigResult[]): RepeatabilityRow[] {
  const out: RepeatabilityRow[] = [];
  for (let i = 0; i < Math.min(run1.length, run2.length); i++) {
    const a = run1[i];
    const b = run2[i];
    const caseKey = `${a.skeleton}×${a.instances}`;
    const tot1 = a.rigStages.total.p50;
    const tot2 = b.rigStages.total.p50;
    for (const s of [...RIG_STAGES, 'total'] as const) {
      const p1 = a.rigStages[s].p50;
      const p2 = b.rigStages[s].p50;
      const diffPct = p1 === 0 ? 0 : ((p2 - p1) / p1) * 100;
      const share1Pct = tot1 === 0 ? 0 : (p1 / tot1) * 100;
      const share2Pct = tot2 === 0 ? 0 : (p2 / tot2) * 100;
      const shareDeltaPct = s === 'total' ? diffPct : share2Pct - share1Pct;
      out.push({
        caseKey,
        stage: s,
        run1P50Us: p1,
        run2P50Us: p2,
        diffPct,
        share1Pct,
        share2Pct,
        shareDeltaPct,
        within2Pct: Math.abs(diffPct) <= 2.0,
      });
    }
  }
  return out;
}
