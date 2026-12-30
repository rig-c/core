import { type MqPt, mqMask, mqFrame } from '../../support/mesh-quality-probes.ts';
import {
  type SourceMesh, type AlphaMask, type MeasureTargets, type MeshMeasureInput, type MeshQualityReport,
  type ReducedMesh, type RefinementRegion, r6, type ArtFitBounds, measureMeshQuality, MeshReductionError,
  MeshError, type ProtectedFeatures, type MeshReductionInput, reduceMesh, type DeformTimelineInput,
} from '../../../src/mesh.ts';
import { mqFan, mqSquare, mqGrid } from './geometry.ts';

export function qualityFixtures(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void) {
  // The base fixture: a plate whose art is one rectangle, and the mesh that is exactly that rectangle.
  const W = 48;
  const H = 40;
  const [X0, Y0, X1, Y1] = [8, 8, 40, 32];
  const C: MqPt = [(X0 + X1) / 2, (Y0 + Y1) / 2];
  const inRect = (x: number, y: number): boolean => x >= X0 && x < X1 && y >= Y0 && y < Y1;
  const rectMask = mqMask(dir, 'rect', W, H, (x, y) => (inRect(x, y) ? 1 : 0));
  const frame = mqFrame(W, H);
  const hull: MqPt[] = [
    [X0, Y0],
    [X1, Y0],
    [X1, Y1],
    [X0, Y1],
  ];
  const exact = mqFan(hull, C, W, H);
  const strict: ArtFitBounds = { minCoverage: 1, maxOvershoot: 0, maxUndercut: 0 };
  const noTargets: MeasureTargets = { artFit: null, maxBoundaryDeviation: null, regions: [] };
  const artCount = (mask: AlphaMask, threshold: number): number => mask.alpha.reduce((n, a) => n + (a >= threshold ? 1 : 0), 0);
  const K_IN = 4;
  const K_OUT = 3;
  const inward = mqFan([hull[0], [X1 - K_IN, Y0 + K_IN], hull[2], hull[3]], C, W, H);
  const pushed = mqFan([hull[0], hull[1], [X1 + K_OUT, Y1], hull[3]], C, W, H);
  /** A refusal's code and text, or null when the call returned. */
  const refusalOf = (input: MeshMeasureInput): { code: string; message: string; isMeshError: boolean } | null => {
    try {
      measureMeshQuality(input);
      return null;
    } catch (err) {
      if (err instanceof MeshReductionError) return { code: err.code, message: err.message, isMeshError: err instanceof MeshError };
      return { code: '(not a MeshReductionError)', message: (err as Error).message, isMeshError: err instanceof MeshError };
    }
  };

  // --- the reduction's fixtures (stage B2) ---------------------------------
  // A 4 × 3 lattice over the art rectangle: exactly the art, with collinear hull vertices and interior ones a
  // reduction can take away, and coarse enough that a small region asks the refinement for density.
  const lattice = mqGrid(X0, Y0, X1, Y1, 4, 3, W, H);
  const noProtection: ProtectedFeatures = { hull: false, vertices: [], edges: [], regionBoundaries: [], weightJump: null, influences: [] };
  const mqReduceInput = (source: SourceMesh, over: Partial<MeshReductionInput> = {}): MeshReductionInput => ({
    attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
    art: { mask: rectMask, threshold: 1, frame },
    source,
    sourceBounds: strict,
    targets: { artFit: strict, maxBoundaryDeviation: 0, regions: [] },
    protect: noProtection,
    influences: null,
    boneOrder: null,
    preset: null,
    budget: { maxCandidates: 1000 },
    minArtSamples: 1,
    regionArtSamples: [],
    deform: [],
    linkedMeshes: [],
    ...over,
  });
  /** A region the lattice does not meet: L0 under its spacing, with a band wide enough for the refinement to reach the lattice from inside it. */
  const dense: RefinementRegion = { name: 'dense', polygon: mqSquare(C[0], C[1], 3), maxEdgeLength: 4, transition: 8, grade: 1, approximation: null };
  const regionTargets = (region: RefinementRegion): Partial<MeshReductionInput> => ({
    targets: { artFit: strict, maxBoundaryDeviation: 0, regions: [region] },
    regionArtSamples: [{ region: region.name, minArtSamples: 1 }],
  });
  /** Every source index, for a protection that leaves the reduction nothing to try. */
  const everySource = (mesh: SourceMesh): ProtectedFeatures => ({ ...noProtection, hull: true, vertices: mesh.points.map((_, i) => i) });
  /** reduceMesh, timed: wall time and candidates tried, kept outside the report document (it would break byte identity). */
  const cpu: string[] = [];
  const mqReduce = (label: string, input: MeshReductionInput): { mesh: ReducedMesh | null; report: MeshQualityReport; ms: number; tried: number | null } => {
    const t0 = performance.now();
    const out = reduceMesh(input);
    const ms = performance.now() - t0;
    const t = out.report.termination;
    const tried = t !== null && 'candidatesTried' in t ? t.candidatesTried : null;
    cpu.push(`${label}: ${tried ?? '—'} candidate(s) in ${ms.toFixed(1)} ms`);
    return { ...out, ms, tried };
  };
  const reduceRefusalOf = (input: MeshReductionInput): { code: string; message: string; isMeshError: boolean } | null => {
    try {
      reduceMesh(input);
      return null;
    } catch (err) {
      if (err instanceof MeshReductionError) return { code: err.code, message: err.message, isMeshError: err instanceof MeshError };
      return { code: '(not a MeshReductionError)', message: (err as Error).message, isMeshError: err instanceof MeshError };
    }
  };
  /** Weights over the lattice by a rule on each vertex's position — a weighted copy of a source. */
  const weighted = (mesh: SourceMesh, rule: (p: MqPt, i: number) => Array<{ bone: string; weight: number }>): SourceMesh => ({ ...mesh, weights: mesh.points.map((p, i) => rule(p, i)) });
  /** The lattice vertex one row down from the top, in the middle column: the one nearest the dense region from above. */
  const nearRegion = lattice.points.findIndex(([x, y]) => x === C[0] && y === Y0 + (Y1 - Y0) / 3);
  /** Two bones split down the middle column, so a vertex inserted in the region interpolates both. */
  const twoBone = weighted(lattice, ([x]) => (x < C[0] ? [{ bone: 'a', weight: 1 }] : x > C[0] ? [{ bone: 'b', weight: 1 }] : [{ bone: 'a', weight: 0.5 }, { bone: 'b', weight: 0.5 }]));
  /** One grid step of a third bone on the vertex nearest the region, so an insertion away from it interpolates a share under half a step (a midpoint lands on half a step exactly, which either rounding reads). */
  const TINY = 0.000001;
  const tinyShare = weighted(lattice, (_, i) => (i === nearRegion ? [{ bone: 'a', weight: r6(1 - TINY) }, { bone: 'c', weight: TINY }] : [{ bone: 'a', weight: 1 }]));
  const weightedOver = (source: SourceMesh, limits: { maxInfluences: number; minWeight: number }, guarded: string[]): Partial<MeshReductionInput> => ({
    ...regionTargets(dense),
    influences: limits,
    boneOrder: ['a', 'b', 'c'],
    protect: { ...everySource(source), influences: guarded },
  });
  const wave = (offset: number, vertices: number[]): DeformTimelineInput => ({
    animation: 'probe-wave',
    attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
    keys: [{ time: 0, kind: 'setup' }, { time: 0.5, kind: 'vertices', offset, vertices }, { time: 1, kind: 'transform' }],
  });

  return {
    exact, pushed, rectMask, frame, say, inward, strict, W, H, K_IN, K_OUT, X0, Y0, dir, inRect, noTargets,
    X1, Y1, hull, C, artCount, refusalOf, reduceRefusalOf, mqReduceInput, lattice, regionTargets, dense,
    twoBone, weightedOver, tinyShare, wave, nearRegion, mqReduce, everySource, weighted, noProtection, TINY,
    cpu,
  };
}
