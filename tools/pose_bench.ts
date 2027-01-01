/**
 * CPU-only per-stage pose microbenchmark (`rig-c/core#1589`).
 *
 * Poses `spineboy` and `raptor` (`walk`, looping) at `1` and `100` instances
 * for `N` frames in Bun with no renderer:
 * - Default `--interleave frame` (same-frame AB: `AB, BA, AB, ...` per frame)
 *   so machine-state drift hits both arms equally every frame and alternating
 *   order cancels cache-warming bias.
 * - Optional `--interleave batch` (batch `ABAB` rounds).
 * - Reference arm: `@esotericsoftware/spine-core` 4.3.13 timed across its
 *   stages (`timeline apply`, `world update`, `vertex compute`).
 * - Card comparisons: `--card core#1580`, `--card play#199`, `--card self`,
 *   or `--card vs-spine` (default).
 * - Dedicated child-process allocation pass (`BUN_JSC_useGC=0` +
 *   `process.memoryUsage().heapUsed`) separate from CPU timing so every
 *   allocated byte (including unretained temporaries) is measured.
 * - Verification bars: `Object.is` bit-equality against uninstrumented walk,
 *   planted busy-loop, unretained temporary allocation, and per-stage relative
 *   drift controls (`--verify-controls`), and two-invocation repeatability
 *   check (`--repeat 2`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { RIG_STAGES } from './pose_bench/stages.ts';
import { frameOfPost199, frameOfPre199 } from './pose_bench/frames.ts';
import { deformedWorldVerticesPre1580, worldVerticesPre1580 } from './pose_bench/legacy-vertices.ts';
import { runRigVsRigBench, runSpineVsRigBench, type RigVsRigResult, type SpineVsRigResult } from './pose_bench/runners.ts';
import {
  configForAllocWorkerMode,
  measureStageAllocations,
  measureStageAllocationsInProcess,
  type AllocWorkerMode,
} from './pose_bench/allocation.ts';
import { ensureBenchAssets } from './pose_bench/assets.ts';
import { compareRepeatability, verifyPlantedControls, type PlantedControlsReport } from './pose_bench/controls.ts';
import { parseCli } from './pose_bench/options.ts';
import { fmtPct, fmtSignedUs, fmtUs, formatRigVsRigMarkdown, formatSpineVsRigMarkdown } from './pose_bench/report.ts';
import { verifyBitEquality, type RigArmConfig } from './pose_bench/rig-arm.ts';

export {
  MAPPED_GROUPS,
  RIG_STAGES,
  SPINE_STAGES,
  type BenchCard,
  type InterleaveMode,
  type MappedGroup,
  type RigStage,
  type SkeletonName,
  type SpineStage,
} from './pose_bench/stages.ts';
export {
  buildFrameSource,
  frameOfPost199,
  frameOfPre199,
  type FrameSource,
  type PosedClip,
  type PosedFrame,
  type PosedMesh,
  type PosedRegion,
  type PosedSlot,
} from './pose_bench/frames.ts';
export { deformedWorldVerticesPre1580, worldVerticesPre1580 } from './pose_bench/legacy-vertices.ts';
export { createSpineInstances, stepSpineArm } from './pose_bench/spine-arm.ts';
export { createRigArm, stepRigArm, verifyBitEquality, type RigArmConfig, type RigArmState } from './pose_bench/rig-arm.ts';
export {
  UNRETAINED_TEMP_ARRAY_COUNT,
  configForAllocWorkerMode,
  measureStageAllocations,
  measureStageAllocationsInProcess,
  touchUnretainedTemp,
  type AllocWorkerMode,
  type StageAllocationReport,
} from './pose_bench/allocation.ts';
export { buildPairedRows, computeStats, percentile, type PairedStageRow, type StageStats } from './pose_bench/statistics.ts';
export { runRigVsRigBench, runSpineVsRigBench, type RigVsRigResult, type SpineVsRigResult } from './pose_bench/runners.ts';
export { compareRepeatability, verifyPlantedControls, type PlantedControlsReport, type RepeatabilityRow } from './pose_bench/controls.ts';
export { ensureBenchAssets } from './pose_bench/assets.ts';

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  if (process.argv[2] === '--alloc-worker') {
    const mode = (process.argv[3] ?? 'default') as AllocWorkerMode;
    const modelText = readFileSync(0, 'utf8');
    const parsedModel: unknown = JSON.parse(modelText);
    const report = measureStageAllocationsInProcess(modelText, parsedModel, configForAllocWorkerMode(mode));
    process.stdout.write(`${JSON.stringify(report)}\n`);
    return;
  }

  const opts = parseCli(process.argv.slice(2));
  const assets = await ensureBenchAssets(opts.benchDir);

  console.log(`### \`tools/pose_bench.ts\` — \`--card ${opts.card}\` (\`--interleave ${opts.interleave}\`, ${opts.frames} frames, warmup ${opts.warmup}, Bun ${Bun.version})\n`);

  // 1. Always verify bit-equality (`Object.is`) against uninstrumented walk
  const candidateForBitCheck: RigArmConfig | undefined =
    opts.card === 'core#1580'
      ? { label: 'pre-#1580', plant: { vertices: worldVerticesPre1580, deformedVertices: deformedWorldVerticesPre1580 } }
      : opts.card === 'play#199'
        ? { label: 'pre-#199', frameFn: frameOfPre199 }
        : undefined;

  for (const skel of opts.skeletons) {
    const a = assets[skel];
    const check = verifyBitEquality(skel, a.modelText, a.parsedModel, candidateForBitCheck, 60);
    if (!check.ok) {
      throw new Error(`Bit-equality check failed: ${check.detail}`);
    }
    console.log(`- **Bit-equality (\`Object.is\`)**: ${check.detail}`);
  }
  console.log('');

  // 2. Run CPU timing benchmark arm(s); dedicated allocation pass runs in a
  // separate child process with `BUN_JSC_useGC=0`.
  const jsonPayload: Record<string, unknown> = {
    bun: Bun.version,
    options: opts,
  };

  if (opts.card === 'vs-spine') {
    // One-time FTL + heap steady-state pre-warm across every configured
    // `(skeleton, instances)` pair so Pass 1 and Pass 2 run at identical FTL
    // tiering and steady-state heap capacity.
    for (const skel of opts.skeletons) {
      const a = assets[skel];
      for (const count of opts.instances) {
        runSpineVsRigBench(skel, a.modelText, a.parsedModel, a.spineJsonText, a.atlasText, count, 120, 40, opts.interleave, false);
      }
    }

    const allPasses: SpineVsRigResult[][] = [];
    for (let pass = 0; pass < opts.repeat; pass++) {
      const results: SpineVsRigResult[] = [];
      for (const skel of opts.skeletons) {
        const a = assets[skel];
        for (const count of opts.instances) {
          const res = runSpineVsRigBench(
            skel,
            a.modelText,
            a.parsedModel,
            a.spineJsonText,
            a.atlasText,
            count,
            opts.frames,
            opts.warmup,
            opts.interleave,
            false,
          );
          results.push(res);
        }
      }
      allPasses.push(results);
    }

    const selfRepeatResults: RigVsRigResult[] = [];
    if (opts.repeat >= 2) {
      for (const skel of opts.skeletons) {
        const a = assets[skel];
        for (const count of opts.instances) {
          selfRepeatResults.push(
            runRigVsRigBench(
              skel,
              a.modelText,
              a.parsedModel,
              count,
              opts.frames,
              opts.warmup,
              'frame',
              { label: 'rig-c (A)' },
              { label: 'rig-c (B)' },
              false,
            ),
          );
        }
      }
    }

    // Dedicated child-process allocation pass (`BUN_JSC_useGC=0`)
    if (allPasses.length > 0) {
      for (const res of allPasses[0]) {
        if (res.instances === 1) {
          const a = assets[res.skeleton];
          res.allocRig = measureStageAllocations(a.modelText, a.parsedModel, { label: 'rig-c' });
        }
      }
    }

    let controlsReport: PlantedControlsReport | undefined;
    if (opts.verifyControls) {
      controlsReport = verifyPlantedControls(assets.spineboy.modelText, assets.spineboy.parsedModel);
      jsonPayload.controls = controlsReport;
      console.log('#### Planted Controls (`--verify-controls` on `spineboy` × 1)');
      console.log('');
      console.log(`- **Busy-loop control (\`+${controlsReport.busyLoopTargetUs} µs\` planted in \`${controlsReport.busyLoopStage}\`)**: **${controlsReport.busyLoopPassed ? 'PASS' : 'FAIL'}**`);
      console.log(
        `  - Per-stage Δ p50: ${RIG_STAGES.map((s) => `\`${s}\`: ${fmtSignedUs(controlsReport!.busyLoopDeltaUsByStage[s])}`).join(', ')}`,
      );
      console.log(`- **Unretained temporary allocation control (\`${controlsReport.allocUnretainedArrays} × 4-element arrays\` = \`${controlsReport.allocExpectedBytes} B\` unretained temporaries planted in \`${controlsReport.allocStage}\`, measured in child process with \`BUN_JSC_useGC=0\`)**: **${controlsReport.allocPassed ? 'PASS' : 'FAIL'}**`);
      console.log(
        `  - Per-stage Δ bytes/frame: ${RIG_STAGES.map((s) => `\`${s}\`: ${controlsReport!.allocDeltaBytesByStage[s] >= 0 ? '+' : ''}${controlsReport!.allocDeltaBytesByStage[s]} B`).join(', ')}`,
      );
      console.log(`- **Repeatability per-stage relative drift control (\`1.00 µs → 2.00 µs\` in \`${controlsReport.driftControlStage}\` inside \`${controlsReport.driftControlTotalUs.toFixed(2)} µs\` total)**: **${controlsReport.driftControlPassed ? 'PASS (correctly flagged within2Pct: false)' : 'FAIL'}**`);
      console.log(
        `  - \`${controlsReport.driftControlStage}\`: \`${fmtUs(controlsReport.driftControlRun1Us)} → ${fmtUs(controlsReport.driftControlRun2Us)}\`, relative \`diffPct = ${fmtPct(controlsReport.driftControlDiffPct)}\`, context \`shareDeltaPct = ${fmtPct(controlsReport.driftControlShareDeltaPct)}\`, \`within2Pct = ${controlsReport.driftControlWithin2Pct}\` (\`FAIL\` as required)`,
      );
      console.log('');
      if (!controlsReport.busyLoopPassed || !controlsReport.allocPassed || !controlsReport.driftControlPassed) {
        throw new Error('Planted controls verification failed');
      }
    }

    if (allPasses.length > 0) {
      for (const res of allPasses[0]) {
        console.log(formatSpineVsRigMarkdown(res));
        console.log('');
      }
    }
    jsonPayload.passes = allPasses;

    if (allPasses.length >= 2) {
      console.log('#### Repeatability — Same-Frame A vs B on Same Tree (`rig-c (A)` vs `rig-c (B)`, `2%` bar per stage)');
      console.log('');
      console.log('| Case | Stage | `rig-c (A)` p50 | `rig-c (B)` p50 | Paired Δ p50 | Drift % | Within 2% |');
      console.log('|---|---|---:|---:|---:|---:|---|');
      for (const sr of selfRepeatResults) {
        const caseKey = `${sr.skeleton}×${sr.instances}`;
        for (const r of sr.rows) {
          const within = Math.abs(r.pctP50) <= 2.0;
          console.log(
            `| \`${caseKey}\` | \`${r.stage}\` | ${fmtUs(r.armA.p50)} | ${fmtUs(r.armB.p50)} | ${fmtSignedUs(r.delta.p50)} | ${fmtPct(r.pctP50)} | ${within ? 'YES (≤2%)' : 'NO (>2%)'} |`,
          );
        }
      }
      console.log('');

      const repRows = compareRepeatability(allPasses[0], allPasses[1]);
      jsonPayload.repeatability = repRows;
      jsonPayload.selfRepeatability = selfRepeatResults;
      console.log('#### Repeatability — Back-to-Back Invocations (Pass 1 vs Pass 2, `2%` bar on each stage\'s own relative drift; share reported as context)');
      console.log('');
      console.log('| Case | Stage | Pass 1 p50 (Share) | Pass 2 p50 (Share) | Stage Relative Drift % | Share Δ % (context) | Within 2% (`|Drift %| ≤ 2%`) |');
      console.log('|---|---|---:|---:|---:|---:|---|');
      for (const r of repRows) {
        const sh1 = r.stage === 'total' ? '100.0%' : `${r.share1Pct.toFixed(1)}%`;
        const sh2 = r.stage === 'total' ? '100.0%' : `${r.share2Pct.toFixed(1)}%`;
        const shDelta = r.stage === 'total' ? '—' : fmtPct(r.shareDeltaPct);
        console.log(
          `| \`${r.caseKey}\` | \`${r.stage}\` | ${fmtUs(r.run1P50Us)} (${sh1}) | ${fmtUs(r.run2P50Us)} (${sh2}) | ${fmtPct(r.diffPct)} | ${shDelta} | ${r.within2Pct ? 'YES (≤2%)' : 'NO (>2%)'} |`,
        );
      }
      console.log('');
    }
  } else {
    const configA: RigArmConfig =
      opts.card === 'core#1580'
        ? { label: 'pre-#1580', plant: { vertices: worldVerticesPre1580, deformedVertices: deformedWorldVerticesPre1580 } }
        : opts.card === 'play#199'
          ? { label: 'pre-#199', frameFn: frameOfPre199 }
          : { label: 'rig-c (A)' };
    const configB: RigArmConfig =
      opts.card === 'core#1580'
        ? { label: 'post-#1580' }
        : opts.card === 'play#199'
          ? { label: 'post-#199', frameFn: frameOfPost199 }
          : { label: 'rig-c (B)' };

    // One-time FTL + heap steady-state pre-warm (100 instances × 180 frames)
    for (const skel of opts.skeletons) {
      const a = assets[skel];
      runRigVsRigBench(skel, a.modelText, a.parsedModel, 100, 180, 60, opts.interleave, configA, configB, false);
    }

    const results: RigVsRigResult[] = [];
    for (const skel of opts.skeletons) {
      const a = assets[skel];
      for (const count of opts.instances) {
        const res = runRigVsRigBench(
          skel,
          a.modelText,
          a.parsedModel,
          count,
          opts.frames,
          opts.warmup,
          opts.interleave,
          configA,
          configB,
          false,
        );
        results.push(res);
      }
    }

    // Dedicated child-process allocation pass (`BUN_JSC_useGC=0`)
    for (const res of results) {
      if (res.instances === 1) {
        const a = assets[res.skeleton];
        res.allocA = measureStageAllocations(a.modelText, a.parsedModel, configA);
        res.allocB = measureStageAllocations(a.modelText, a.parsedModel, configB);
      }
    }

    if (opts.verifyControls) {
      const controlsReport = verifyPlantedControls(assets.spineboy.modelText, assets.spineboy.parsedModel);
      jsonPayload.controls = controlsReport;
      if (!controlsReport.busyLoopPassed || !controlsReport.allocPassed || !controlsReport.driftControlPassed) {
        throw new Error('Planted controls verification failed');
      }
    }

    for (const res of results) {
      console.log(formatRigVsRigMarkdown(res));
      console.log('');
    }
    jsonPayload.results = results;
  }

  if (opts.jsonOut !== undefined) {
    writeFileSync(opts.jsonOut, JSON.stringify(jsonPayload, null, 2));
  }
}

if (import.meta.main) {
  if (process.argv[2] === '--apply-only') {
    const { applyBenchMain } = await import('./pose_apply_bench.ts');
    await applyBenchMain(process.argv.slice(3));
  } else {
    await main();
  }
}
