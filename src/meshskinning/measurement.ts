import { MeshReductionError, r6 } from '../mesh/geometry.ts';
import { uvCarriers, type Carrier } from '../meshcarriers.ts';
import { nameOf } from '../meshquality/attachment.ts';
import type { WorstSample } from '../meshquality/contract/evidence.ts';
import type { AttachmentRef, SourceFrame, SourceMesh } from '../meshquality/contract/geometry.ts';
import type { SkinningDetail, SkinningResidualInput } from '../meshquality/contract/skinning.ts';
import { hypot2 } from '../numeric.ts';
import { checkMeshes, nonfiniteResidual, type SkinningContract } from './contract.ts';
import { envelopeTerms, sampleResidual, skinningSamplesOf, termsAt, type SkinningPlant } from './samples.ts';
import { sourceMeshDigest } from './source-identity.ts';

/** The fixed sentence of `SkinningDetail.reading`. */
export const SKINNING_READING =
  'the largest over the samples carried by both meshes of Σk εk·|Δsk| + Σk |Δw̄k|·(εk·|p − ck| + τk): a bound, under the declared envelope only, on how far the candidate draws a UV from where the source draws it — positions only; it certifies no orientation, stretch or squash, no motion outside the envelope, and replaces no motion comparison (docs/MESH_REDUCTION.md §7)';

/** What `measureMeshQuality` hands the residual: the candidate (the mesh measured), the field, and the art read at the measurement's threshold. */
export interface SkinningMeasureArgs {
  attachment: AttachmentRef;
  frame: SourceFrame;
  /** Art bits on the mask grid at the measurement's threshold, and the grid's size. */
  artBits: Uint8Array;
  maskWidth: number;
  maskHeight: number;
  minArtSamples: number;
  threshold: number;
  candidate: SourceMesh;
  skinning: SkinningResidualInput;
}

/** The residual's reading, which the row is built from. */
export type SkinningReading =
  | { state: 'measured'; value: number; worst: WorstSample; detail: SkinningDetail; samples: number; art: number }
  | { state: 'refused' | 'not-measurable'; reason: string; samples: number; art: number };

/**
 * The residual's contract checked, in the order a fix has to happen in — what the motion is, which bones bind, the
 * shares, the setup positions, the art floor — or the reading that refuses or cannot measure it. Every check
 * `skinningResidual` makes before it carries a sample; the reduction (issue #1295) reads it once at admission.
 * Internal: on `rig-c/mesh` only through `export *`.
 */
export function skinningContract(args: SkinningMeasureArgs, plant: SkinningPlant | null = null): SkinningReading | SkinningContract {
  const { frame, candidate, skinning } = args;
  const source = skinning.source.mesh;
  const envelope = skinning.envelope;
  const attachment = args.attachment;
  const who = `attachment ${nameOf(attachment)}`;
  const { samples, art } = skinningSamplesOf(args.artBits, args.maskWidth, args.maskHeight, source);
  const out = (state: 'refused' | 'not-measurable', reason: string): SkinningReading => ({ state, reason, samples: samples.length, art });

  // What moves the vertices: skinning alone, or a deform key besides it.
  if (plant !== 'deform-unchecked') {
    for (const t of skinning.deform) {
      const k = t.keys.findIndex((key) => key.kind !== 'setup');
      if (k >= 0) {
        return out(
          'refused',
          `SKINNING_DEFORM_UNSUPPORTED: ${who}: skinning.deform names animation "${t.animation}" keyed on ${nameOf(t.attachment)}, whose key ${k} is a "${t.keys[k].kind}" key; required setup keys only — a vertices or transform deform moves vertices outside skinning, which the envelope does not bound (Q10)`,
        );
      }
    }
  }

  const checked = checkMeshes(who, skinning.source.id, source, candidate, envelope, frame, plant, r6);
  if ('state' in checked) return out(checked.state, checked.reason);

  // The samples: under the floor is not a measurement.
  if (art < args.minArtSamples) {
    return out('not-measurable', `${who} has ${art} art sample(s) at alpha >= ${args.threshold}; required at least ${args.minArtSamples} (minArtSamples, P9) — the source hull's UVs are samples and do not count towards it`);
  }
  return { samples, art, who, ...checked };
}

/**
 * The residual over the §3 sample set, or the reason it is refused or not measurable — the order of the checks is
 * the order a fix has to happen in: what the motion is, which bones bind, the shares, the setup positions, the
 * samples. Internal: on `rig-c/mesh` only through `export *`.
 */
export function skinningResidual(args: SkinningMeasureArgs, plant: SkinningPlant | null = null): SkinningReading {
  const contract = skinningContract(args, plant);
  if ('state' in contract) return contract;
  const { attachment, candidate, skinning } = args;
  const source = skinning.source.mesh;
  const envelope = skinning.envelope;
  const { samples, art, who, slack, vertexGap, weightSumGap } = contract;
  const out = (state: 'refused' | 'not-measurable', reason: string): SkinningReading => ({ state, reason, samples: samples.length, art });
  let sourceCarriers: Array<Carrier | null>;
  let candidateCarriers: Array<Carrier | null>;
  try {
    sourceCarriers = uvCarriers(source.uvs, source.triangles, samples, `source "${skinning.source.id}", attachment ${nameOf(attachment)}`);
    candidateCarriers = uvCarriers(candidate.uvs, candidate.triangles, samples, `candidate, attachment ${nameOf(attachment)}`);
  } catch (err) {
    if (err instanceof MeshReductionError && err.code === 'COMPARE_UV_CARRIER_NOT_UNIQUE') return out('refused', `SKINNING_UV_CARRIER_NOT_UNIQUE: ${err.message}`);
    throw err;
  }

  // The bones in envelope order, the reference last (its εk and τk are 0, so it enters only the weight-field diagnostic).
  const { index, eps, tau, pivot } = envelopeTerms(envelope);

  const uncarried = {
    source: samples.filter((_s, j) => sourceCarriers[j] === null).map((s) => s.uv),
    candidate: samples.filter((_s, j) => candidateCarriers[j] === null).map((s) => s.uv),
  };
  let measured = 0;
  let worst = -1;
  let worstAt = -1;
  let worstCov: number[] = [];
  let worstLev: number[] = [];
  let l1Max = 0;
  let lInfMax = 0;
  let sampleGap = 0;
  for (let j = 0; j < samples.length; j++) {
    const cs = sourceCarriers[j];
    const cc = candidateCarriers[j];
    if (cs === null || cc === null) continue;
    measured++;
    const r = termsAt(source, cs, index);
    const c = termsAt(candidate, cc, index);
    sampleGap = Math.max(sampleGap, hypot2(c.p[0] - r.p[0], c.p[1] - r.p[1]));
    const { total, cov, lev, l1, lInf } = sampleResidual(r, c, eps, tau, pivot, plant);
    if (!Number.isFinite(total)) return out('refused', nonfiniteResidual(`${who} sample ${j}`, total));
    l1Max = Math.max(l1Max, l1);
    lInfMax = Math.max(lInfMax, lInf);
    if (total > worst) {
      worst = total;
      worstAt = j;
      worstCov = cov;
      worstLev = lev;
    }
  }
  if (measured === 0 && plant !== 'uncarried-read-as-zero') {
    return out('not-measurable', `${who}: no sample is carried by both the source "${skinning.source.id}"'s and the candidate's UV triangles, so there is nothing to bound — ${uncarried.source.length} uncarried by the source, ${uncarried.candidate.length} by the candidate`);
  }
  const value = measured === 0 ? 0 : r6(worst);
  if (!Number.isFinite(value)) return out('refused', nonfiniteResidual(`${who} sample ${worstAt}`, value));
  const s = worstAt >= 0 ? samples[worstAt] : null;
  const at: WorstSample['at'] = s === null ? {} : s.pixel !== null ? { pixel: s.pixel, uv: s.uv } : { vertex: s.vertex ?? undefined, uv: s.uv };
  const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
  const detail: SkinningDetail = {
    reading: SKINNING_READING,
    source: { id: skinning.source.id, digest: sourceMeshDigest(source) },
    reference: envelope.reference,
    samples: { measured, uncarried },
    worst:
      value === 0
        ? null
        : {
            covariance: r6(sum(worstCov)),
            lever: r6(sum(worstLev)),
            bones: envelope.bones.map((b, k) => ({ bone: b.bone, covariance: r6(worstCov[k]), lever: r6(worstLev[k]) })),
          },
    weightField: { l1: r6(l1Max), lInf: r6(lInfMax) },
    setup: { vertexGap: r6(vertexGap), vertexSlack: slack, sampleGap: r6(sampleGap), weightSumGap },
  };
  return { state: 'measured', value, worst: value === 0 ? { at: {} } : { at }, detail, samples: samples.length, art };
}
