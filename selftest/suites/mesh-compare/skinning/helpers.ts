import { MV_W, MV_H, MV_BEND } from '../../../support/mesh-quality-probes.ts';
import {
  measureMeshQuality, measureMeshQualitySkinningPlanted,
  skinningEnvelopeBone, skinningEnvelopeBonePlanted, skinningSamplesOf, termsAt,
  artOf, type BoneMotionRange, type EnvelopePlant, type SkinningEnvelope, type SkinningPlant,
  type SkinningResidualInput, type MeasureRow, type MeshMeasureInput, type MeshQualityReport,
  type SourceMesh,
} from '../../../../src/mesh.ts';
import { compareMeshesInMotion, uvCarriers } from '../../../../src/meshcompare.ts';
import { readModel, underNoSkin } from '../../../../src/core/index.ts';
import { poseRawAnimation, poseRawSetup } from '../../../../src/core/raw.ts';
import { type SkBone, SK_A_JOINT, SK_A_WORLD, skClosed, skSource, skBuild } from '../rigs.ts';
import { lazily } from '../memo.ts';
import type { compareContext } from '../strip.ts';
import type { runRamp } from '../ramp.ts';

export function createSkinningHelpers(
  context: ReturnType<typeof compareContext>,
  ramp: ReturnType<typeof runRamp>,
) {
  const { dir, memoReduceMesh } = context;
  const { mvReduceInput, mvStrict, mvMask, mvFrame } = ramp;
  const skVariants: Array<{ name: string; field: (x: number, y: number) => Record<string, number>; bones: SkBone[] }> = [
    { name: 'ramp', field: (x) => ({ a: 1 - x / MV_W, b: x / MV_W }), bones: [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2], rotate: [MV_BEND, -MV_BEND], scale: null }] },
    { name: 'far pivot', field: (x) => ({ a: 1 - x / MV_W, b: x / MV_W }), bones: [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2 - 400], rotate: [MV_BEND, -MV_BEND], scale: null }] },
    {
      name: 'scale',
      field: (x) => ({ a: 1 - x / MV_W, b: x / MV_W }),
      bones: [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2], rotate: [MV_BEND, -MV_BEND], scale: [[1.15, 0.85], [0.85, 1.15]] }],
    },
    {
      name: 'kinked',
      field: (x) => {
        const t = Math.min(1, Math.max(0, (x - 48) / 64));
        return { a: 1 - t, b: t };
      },
      bones: [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2], rotate: [MV_BEND, -MV_BEND], scale: null }],
    },
    { name: 'diagonal', field: (x, y) => ({ a: 1 - (x + y) / (MV_W + MV_H), b: (x + y) / (MV_W + MV_H) }), bones: [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2], rotate: [MV_BEND, -MV_BEND], scale: null }] },
    {
      name: 'three bones',
      field: (x) => {
        const t = x / MV_W;
        return { a: (1 - t) ** 2, b: 2 * t * (1 - t), c: t * t };
      },
      bones: [
        { name: 'b', parent: 'a', joint: [56, MV_H / 2], rotate: [6, -4], scale: null },
        { name: 'c', parent: 'b', joint: [112, MV_H / 2], rotate: [-8, 8], scale: null },
      ],
    },
    {
      name: 'three bones, far pivot, scale',
      field: (x, y) => {
        const t = (x + y / 2) / (MV_W + MV_H / 2);
        return { a: (1 - t) ** 2, b: 2 * t * (1 - t), c: t * t };
      },
      bones: [
        { name: 'b', parent: 'a', joint: [56, MV_H / 2], rotate: [6, -4], scale: null },
        { name: 'c', parent: 'b', joint: [112, 300], rotate: [-3, 3], scale: [[1.1, 0.9], [0.92, 1.08]] },
      ],
    },
  ];
  const skAttachment = { skin: null, slot: 'ramp', attachment: 'ramp' };
  /** A bone that does not move, at a joint — the reference chain's bones, and the shape every range starts from. */
  const skStill = (bone: string, pivot: [number, number]): BoneMotionRange => ({
    bone,
    source: 'keys',
    pivot,
    rotate: [0, 0],
    scaleX: [1, 1],
    scaleY: [1, 1],
    translate: 0,
    setup: { scaleX: 1, scaleY: 1, shearX: 0, shearY: 0, inherit: 'normal' },
  });
  /** A fixture bone's declared range, read off the keys `skBuild` writes for it (setup included). */
  const skRange = (b: SkBone): BoneMotionRange => {
    const rot = b.rotate ?? [0, 0];
    const sc = b.scale ?? [[1, 1], [1, 1]];
    return {
      ...skStill(b.name, b.joint),
      rotate: [Math.min(0, ...rot), Math.max(0, ...rot)],
      scaleX: [Math.min(1, sc[0][0], sc[1][0]), Math.max(1, sc[0][0], sc[1][0])],
      scaleY: [Math.min(1, sc[0][1], sc[1][1]), Math.max(1, sc[0][1], sc[1][1])],
    };
  };
  /** The reference chain: `root` at world (0, 0), which is drawing (−50, 74), and `a`; neither moves. */
  const skReferenceChain = [skStill('root', [-SK_A_WORLD, MV_H / 2 + SK_A_WORLD]), skStill('a', SK_A_JOINT)];
  const skChainOf = (bones: readonly SkBone[], b: SkBone): SkBone[] => {
    const out: SkBone[] = [];
    for (let x: SkBone | undefined = b; x !== undefined; x = bones.find((y) => y.name === x!.parent)) out.unshift(x);
    return out;
  };
  const skEnvelope = (bones: readonly SkBone[], plant: EnvelopePlant | null = null): SkinningEnvelope => ({
    reference: 'a',
    bones: bones.map((b) => {
      const ranges = { referenceChain: skReferenceChain, chain: skChainOf(bones, b).map(skRange) };
      return plant === null ? skinningEnvelopeBone(ranges) : skinningEnvelopeBonePlanted(ranges, plant);
    }),
  });
  const skInput = (candidate: SourceMesh, skinning: SkinningResidualInput | null | undefined, over: Partial<MeshMeasureInput> = {}): MeshMeasureInput => ({
    id: 'candidate',
    attachment: skAttachment,
    art: { mask: mvMask, threshold: 1, frame: mvFrame },
    source: candidate,
    targets: { artFit: mvStrict, maxBoundaryDeviation: null, regions: [] },
    referenceHull: null,
    minArtSamples: 1,
    regionArtSamples: [],
    protect: null,
    influences: null,
    boneOrder: null,
    preset: null,
    ...(skinning === undefined ? {} : { skinning }),
    ...over,
  });
  const skDeclared = (source: SourceMesh, envelope: SkinningEnvelope, maxResidual: number | null = 1, over: Partial<SkinningResidualInput> = {}): SkinningResidualInput => ({
    source: { id: 'source', mesh: source },
    envelope,
    maxResidual,
    deform: [],
    ...over,
  });
  const skMeasure = (candidate: SourceMesh, skinning: SkinningResidualInput | null | undefined, plant: SkinningPlant | null = null, over: Partial<MeshMeasureInput> = {}): MeshQualityReport =>
    plant === null ? measureMeshQuality(skInput(candidate, skinning, over)) : measureMeshQualitySkinningPlanted(skInput(candidate, skinning, over), plant);
  const skRow = (r: MeshQualityReport): MeasureRow | undefined => r.candidates[0]?.geometry?.rows.find((x) => x.code === 'MQ_SKINNING_RESIDUAL');
  const skSaid = (row: MeasureRow | undefined): string => `${row?.state} ${row?.value ?? row?.reason}`;
  const skCompare = (reference: string, candidates: Array<{ id: string; model: string }>): MeshQualityReport =>
    compareMeshesInMotion({
      reference: { id: 'source', model: reference },
      candidates,
      attachments: [{ attachment: skAttachment, art: { mask: mvMask, threshold: 1, frame: mvFrame }, finalThreshold: 1, minArtSamples: 1, regions: [] }],
      referenceArtFit: mvStrict,
      candidateArtFit: mvStrict,
      schedule: { frames: ['setup', { animation: 'idle', fps: 12 }], phases: ['grid', 'irr'], physics: { mode: 'none' }, selection: [] },
      bounds: { maxLocalDeformation: 1 },
      motionRequired: true,
      perFrame: true,
    });
  /** Each bone's deformation D = posed world × setup world⁻¹, as 2×3 [a, b, c, d, x, y], by name — read off the core poser. */
  type SkAffine = [number, number, number, number, number, number];
  const skWorld = (b: { a: number; b: number; c: number; d: number; worldX: number; worldY: number }): SkAffine => [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
  const skInverse = (m: SkAffine): SkAffine => {
    const det = m[0] * m[3] - m[1] * m[2];
    const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
    return [a, b, c, d, -(a * m[4] + b * m[5]), -(c * m[4] + d * m[5])];
  };
  const skCompose = (p: SkAffine, q: SkAffine): SkAffine => [
    p[0] * q[0] + p[1] * q[2],
    p[0] * q[1] + p[1] * q[3],
    p[2] * q[0] + p[3] * q[2],
    p[2] * q[1] + p[3] * q[3],
    p[0] * q[4] + p[1] * q[5] + p[4],
    p[2] * q[4] + p[3] * q[5] + p[5],
  ];
  /** Every bone's deformation at each pose of `idle` the steps reach (the setup pose first), from the build's model document. */
  const skDeformations = (model: string, steps: number[]): Array<Map<string, SkAffine>> => {
    const view = underNoSkin(readModel(model));
    const setup = poseRawSetup(view);
    return poseRawAnimation(view, 'idle', steps).map((pose) => {
      const out = new Map<string, SkAffine>();
      for (const b of pose.bones) out.set(b.name, skCompose(skWorld(b), skInverse(skWorld(setup.bones.find((s) => s.name === b.name)!))));
      return out;
    });
  };
  /**
   * The drawn difference at each sample carried by both meshes under one pose's deformations, by §7's identity — the
   * covariance term, the weight-field term and the setup-position term, in world units (`mvBuild`'s placement: x, then
   * y flipped about MV_H / 2, offset by bone `a`'s world position). `dropCovariance` leaves the first term out — the
   * suite's own plant of the identity. The largest over the samples.
   */
  const skIdentity = (source: SourceMesh, candidate: SourceMesh, bones: readonly string[], D: Map<string, SkAffine>, dropCovariance: boolean): number => {
    const index = new Map(bones.map((b, i) => [b, i]));
    const { samples } = skinningSamplesOf(artOf(mvMask, 1), MV_W, MV_H, source);
    const cs = uvCarriers(source.uvs, source.triangles, samples, 'source');
    const cc = uvCarriers(candidate.uvs, candidate.triangles, samples, 'candidate');
    const D0 = D.get('a')!;
    const toWorld = (q: readonly [number, number]): [number, number] => [SK_A_WORLD + q[0], SK_A_WORLD + MV_H / 2 - q[1]];
    const flip = (d: readonly [number, number]): [number, number] => [d[0], -d[1]];
    const lin = (m: readonly number[], q: readonly [number, number]): [number, number] => [m[0] * q[0] + m[1] * q[1], m[2] * q[0] + m[3] * q[1]];
    let worst = 0;
    for (let j = 0; j < samples.length; j++) {
      const sj = cs[j];
      const cj = cc[j];
      if (sj === null || cj === null) continue;
      const r = termsAt(source, sj, index);
      const c = termsAt(candidate, cj, index);
      const dp = flip([c.p[0] - r.p[0], c.p[1] - r.p[1]]);
      const pr = toWorld(r.p);
      const base = lin(D0, dp);
      let x = base[0];
      let y = base[1];
      for (const name of bones) {
        const k = index.get(name)!;
        const Dk = D.get(name)!;
        const E = Dk.map((v, i) => v - D0[i]);
        const cov = lin(E, flip([c.moment[k][0] - r.moment[k][0], c.moment[k][1] - r.moment[k][1]]));
        const lever = [E[0] * pr[0] + E[1] * pr[1] + E[4], E[2] * pr[0] + E[3] * pr[1] + E[5]];
        const setupTerm = lin(E, dp);
        const dw = c.wbar[k] - r.wbar[k];
        x += (dropCovariance ? 0 : cov[0]) + dw * lever[0] + c.wbar[k] * setupTerm[0];
        y += (dropCovariance ? 0 : cov[1]) + dw * lever[1] + c.wbar[k] * setupTerm[1];
      }
      worst = Math.max(worst, Math.hypot(x, y));
    }
    return worst;
  };
  /** Each shared vertex of a three-bone source pruned to its two strongest shares and closed on the grid — §6's pruning, written. */
  const skPruned = (source: SourceMesh): SourceMesh => ({
    ...source,
    weights: source.weights!.map((ws) => {
      if (ws.length < 3) return ws;
      const keep = [...ws].sort((p, q) => q.weight - p.weight || (p.bone < q.bone ? -1 : 1)).slice(0, 2);
      const sum = keep[0].weight + keep[1].weight;
      return skClosed(Object.fromEntries(keep.map((k) => [k.bone, k.weight / sum])));
    }),
  });
  /**
   * The population: each variant's source, its strict reduction and — three bones — its pruned bindings; each
   * candidate's residual under the variant's helper envelope at maxResidual 1, and the poser's `MQ_LOCAL_DEFORMATION`
   * over `idle` at 12 fps, grid and irr, with every frame's value.
   */
  interface SkCase {
    label: string;
    variant: (typeof skVariants)[number];
    source: SourceMesh;
    candidate: SourceMesh;
    envelope: SkinningEnvelope;
    row: MeasureRow | undefined;
    oracle: MeasureRow | undefined;
    perFrame: Map<string, number | null>;
    sourceModel: string;
  }
  // Made on first read (issue #1300): only the process whose unit reads the population builds it.
  const skPopulation = lazily(() => {
    const skCases: SkCase[] = [];
    let skBuildError: string | null = null;
    try {
      skVariants.forEach((v, vi) => {
        const source = skSource(v.field);
        const envelope = skEnvelope(v.bones);
        const strict = memoReduceMesh(mvReduceInput(source, { boneOrder: ['root', 'a', ...v.bones.map((b) => b.name)] }));
        const candidates: Array<[string, SourceMesh]> = [];
        if (strict.mesh !== null) candidates.push([`${v.name}, strict`, strict.mesh]);
        if (v.bones.length > 1) candidates.push([`${v.name}, pruned to two`, skPruned(source)]);
        const sourceModel = skBuild(dir, `sk-${vi}-source`, source, v.bones);
        const report = skCompare(
          sourceModel,
          candidates.map(([label, m], ci) => ({ id: label, model: skBuild(dir, `sk-${vi}-${ci}`, m, v.bones) })),
        );
        candidates.forEach(([label, candidate], ci) => {
          const c = report.candidates[ci];
          skCases.push({
            label,
            variant: v,
            source,
            candidate,
            envelope,
            row: skRow(skMeasure(candidate, skDeclared(source, envelope))),
            oracle: c?.motion?.rows.find((r) => r.code === 'MQ_LOCAL_DEFORMATION' && r.object.region === null),
            perFrame: new Map((c?.perFrame ?? []).filter((p) => p.code === 'MQ_LOCAL_DEFORMATION').map((p) => [p.frame, p.value])),
            sourceModel,
          });
        });
      });
    } catch (err) {
      skBuildError = `${(err as Error).name}: ${(err as Error).message}`;
    }
    return { skCases, skBuildError };
  });
  const skCase = (label: string): SkCase | undefined => skPopulation().skCases.find((c) => c.label === label);
  /** The term outside the value — ‖A₀ + Σ w̄ₖ (Aₖ − A₀)‖ |Δp|, ‖A₀‖ 1 here since `a` never moves — plus the identity's measured band. */
  const SK_IDENTITY_TOLERANCE = 1e-5;
  const skTolerance = (c: SkCase): number => (1 + Math.max(0, ...c.envelope.bones.map((b) => b.linear))) * (c.row?.skinning?.setup.sampleGap ?? 0) + SK_IDENTITY_TOLERANCE;

  return {
    skVariants, skAttachment, skStill, skRange, skChainOf, skReferenceChain, skEnvelope, skInput, skDeclared,
    skMeasure, skRow, skSaid, skCompare, skWorld, skInverse, skCompose,
    skDeformations, skIdentity, skPruned, skPopulation, skCase,
    SK_IDENTITY_TOLERANCE, skTolerance,
  };
}

export type SkinningHelpers = ReturnType<typeof createSkinningHelpers>;
