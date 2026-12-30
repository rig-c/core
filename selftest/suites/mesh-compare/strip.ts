import { mqMask, mqFrame } from '../../support/mesh-quality-probes.ts';
import { MeshReductionError, reduceMesh, type ArtFitBounds, type MeasureRow, type MeshReductionInput } from '../../../src/mesh.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { compareMeshesInMotion, type CompareAttachment, type MotionComparisonInput } from '../../../src/meshcompare.ts';
import { MC_W, MC_H, mcMesh, mcBuild } from './rigs.ts';
import { meshCompareMemoKey, MeshCompareMemo, reductionBytes } from './memo.ts';
import type { MeshCompareUnitSpec } from '../mesh-compare.ts';

export function stripFixtures(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void) {
  const plates = join(dir, 'plates');
  mkdirSync(plates, { recursive: true });
  const mask = mqMask(plates, 'strip', MC_W, MC_H, () => 1);
  const frame = mqFrame(MC_W, MC_H);
  const attachment = { skin: null, slot: 'strip', attachment: 'strip' };
  const compared: CompareAttachment = { attachment, art: { mask, threshold: 1, frame }, finalThreshold: 1, minArtSamples: 1, regions: [] };
  const loose: ArtFitBounds = { minCoverage: 0, maxOvershoot: MC_W, maxUndercut: MC_W };
  const fine = [0, 16, 32, 48, 64];
  const reference = mcBuild(dir, 'reference', { mesh: mcMesh({ columns: fine }), physics: true });
  const quad = mcBuild(dir, 'quad', { mesh: mcMesh({ columns: [0, 64] }), physics: true });
  const stillRef = mcBuild(dir, 'still-reference', { mesh: mcMesh({ columns: fine }) });
  const stillQuad = mcBuild(dir, 'still-quad', { mesh: mcMesh({ columns: [0, 64] }) });
  const stepped = (dt: number): MotionComparisonInput['schedule'] => ({ frames: ['setup', { animation: 'bend', fps: 4 }], phases: ['grid', 'irr'], physics: { mode: 'step', dt, warmupSteps: 0 }, selection: [] });
  const mcInput = (ref: string, candidates: Array<{ id: string; model: string }>, over: Partial<MotionComparisonInput> = {}): MotionComparisonInput => ({
    reference: { id: 'reference', model: ref },
    candidates,
    attachments: [compared],
    referenceArtFit: loose,
    candidateArtFit: loose,
    schedule: stepped(1 / 60),
    bounds: { maxLocalDeformation: 0 },
    motionRequired: true,
    perFrame: true,
    ...over,
  });
  const refusalOf = (input: MotionComparisonInput): { code: string; message: string } | null => {
    try {
      compareMeshesInMotion(input);
      return null;
    } catch (err) {
      if (err instanceof MeshReductionError) return { code: err.code, message: err.message };
      return { code: `(not a MeshReductionError: ${(err as Error).name})`, message: (err as Error).message };
    }
  };
  const rowOf = (c: { motion: { rows: MeasureRow[] } | null } | null | undefined, code: string, region: string | null = null): MeasureRow | undefined => c?.motion?.rows.find((r) => r.code === code && r.object.region === region);
  const stepsOf = (s: unknown): string => JSON.stringify(s);
  // A control whose body throws — a refusal where none is due, a crash in the module — fails by its code rather than
  // taking the run down with it: a thrown positive control is a red one, and it has to be read as one.
  const mcGuard = (label: string, run: () => void): void => {
    try {
      run();
    } catch (err) {
      say(`${label.replace(/ \/ /g, '_')}_THREW_BEFORE_ITS_VERDICT`, false, `${(err as Error).name}: ${(err as Error).message}`, 'a control that throws has no verdict, so it is a failure');
    }
  };

  return {
    mcGuard, mcInput, reference, rowOf, dir, fine, say, quad, stillRef, stillQuad, stepped, refusalOf,
    stepsOf, mask, compared, plates, loose,
  };
}

export function compareContext(strip: ReturnType<typeof stripFixtures>, unit: (name: MeshCompareUnitSpec['unit'], body: () => void) => void) {
  /** This process's run memo (issue #1300): unplanted, unobserved reductions of the suite's fixtures, by their whole input. */
  const memo = new MeshCompareMemo();
  /** `reduceMesh` through the memo — for a run another control also reads, never for a control's second run of one input. */
  const memoReduceMesh = (input: MeshReductionInput): ReturnType<typeof reduceMesh> => memo.run(meshCompareMemoKey('reduceMesh', input), reductionBytes, () => reduceMesh(input));
  return { ...strip, unit, memo, memoReduceMesh };
}
