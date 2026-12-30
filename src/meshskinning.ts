/**
 * The skinning-envelope residual — `MQ_SKINNING_RESIDUAL` of
 * `mesh-quality-report/1` (issue #1294, mechanism 1 of #1266):
 * docs/MESH_REDUCTION.md §7 derives it and *Mechanism 1 — implemented* says
 * what it is and what it is not. This module computes it for
 * `measureMeshQuality` (`src/meshquality.ts`), which turns it into a row, and
 * holds the helper that turns declared rotation and scale ranges into an
 * envelope entry (`skinningEnvelopeBone`).
 *
 * ## The quantity
 *
 * A UV sample of the attachment (§3: every art pixel centre, every source hull
 * vertex's UV) is carried by one triangle of each mesh — the original source
 * and the candidate — at barycentric β (`uvCarriers`). In each mesh, per bone
 * k, the carried point has the interpolated share w̄ₖ = Σᵢ βᵢ wᵢₖ, the setup
 * position p = Σᵢ βᵢ xᵢ and the weighted position moment
 * sₖ = Σᵢ βᵢ wᵢₖ (xᵢ − p). For any motion under which bone k's deformation
 * Dₖ (posed ∘ setup⁻¹, in the drawing frame) differs from the reference bone's
 * D₀ by a linear part of spectral norm at most εₖ and a lever
 * |(Dₖ − D₀) q| ≤ εₖ |q − cₖ| + τₖ, the candidate draws the sample within
 *
 *   Σₖ εₖ |sₖ(candidate) − sₖ(source)| + Σₖ |w̄ₖ(candidate) − w̄ₖ(source)| (εₖ |p − cₖ| + τₖ)
 *
 * of where the source draws it, p the source's setup position — provided each
 * vertex's shares sum to 1 and both meshes place the sample at the same setup
 * position. Those two are this measurement's contract, checked rather than
 * assumed: a vertex whose shares miss 1 by more than half a weight-grid step,
 * or whose point is off its UV carried through the frame by more than two
 * `r6` half-steps, refuses the row by name. What the contract still lets
 * through — the setup positions of one UV in the two meshes differing by
 * rounding — is reported beside the value (`setup.sampleGap`), never folded
 * into it: its term is ‖A₀ + Σₖ w̄ₖ (Aₖ − A₀)‖ |Δp|, and ‖A₀‖, the reference
 * bone's own motion, is not something the envelope declares.
 *
 * ## What it never does
 *
 * - Pose, link the runtime, or read a frame: the envelope is declared, so the
 *   value is pose-free and frame-free. It bounds positions under the declared
 *   motion only — no orientation, stretch or squash, nothing outside the
 *   envelope — and never replaces `compareMeshesInMotion`.
 * - Fill a gap. A bone a vertex binds that the envelope does not declare, an
 *   envelope bone the source does not bind, a deform key that moves vertices
 *   outside skinning, an unweighted mesh beside a weighted one: each refuses
 *   the row by name. No sample carried by both meshes, or fewer art samples
 *   than the floor, is `not-measurable` — never a value of 0.
 * - Compare against anything but the source it is handed. The reference is
 *   the original supplied mesh, never a previous candidate.
 *
 * Pure: no clock, no randomness, no runtime. Every loop runs in index order,
 * so one input reads one answer (A18's standard).
 *
 * ⚠️ This module imports types only from `src/meshquality.ts`, which imports
 * it; `src/mesh.ts` re-exports both. As with the other mesh modules, nothing
 * at the top level reads another module's bindings.
 * Keep imports from that cycle (including meshcarriers) here. The residual
 * and carry share the sample arithmetic without importing this entry back.
 */
import { createHash } from 'node:crypto';
import { MeshReductionError, r6 } from './mesh.ts';
import { carrierIn, resolveCarriers, uvCarriers, type Carrier } from './meshcarriers.ts';
import type { AttachmentRef, DeformTimelineInput, SourceFrame, SourceMesh, WorstSample } from './meshquality.ts';
import { hypot2 } from './numeric.ts';
import { checkDeclaration, checkTarget } from './meshskinning/declaration.ts';
import { envelopeBoneWith, type EnvelopeBoneRanges, type EnvelopePlant, type SkinningEnvelope, type SkinningEnvelopeBone } from './meshskinning/envelope.ts';
import {
  envelopeTerms, sampleResidual, skinningSamplesOf as collectSamples, termsAt as interpolateTerms,
  type SampleTerms, type SkinningPlant, type SkinningSample, type TermsMesh,
} from './meshskinning/samples.ts';
import { checkMeshes, nonfiniteResidual, type SkinningContract } from './meshskinning/contract.ts';
import { CarryState, type CarriedMesh, type CarryCheck, type CarryPlant, type CarryReading, type CarryTally, type Tri } from './meshskinning/carry.ts';

export type { BoneMotionRange, EnvelopeBoneRanges, EnvelopePlant, ReductionSkinning, SkinningEnvelope, SkinningEnvelopeBone } from './meshskinning/envelope.ts';
export { envelopeTerms, sampleResidual, type SampleTerms, type SkinningPlant, type SkinningSample, type TermsMesh } from './meshskinning/samples.ts';
export type { SkinningContract } from './meshskinning/contract.ts';
export { CARRY_TOLERANCE, type CarriedMesh, type CarryCheck, type CarryPlant, type CarryReading, type CarryTally } from './meshskinning/carry.ts';

/**
 * `MeshMeasureInput.skinning` (issue #1294): the source the measured mesh is a candidate of, the envelope, and the
 * bound. The measured mesh (`MeshMeasureInput.source`) is the candidate; this `source` is the comparison reference.
 */
export interface SkinningResidualInput {
  /**
   * The original supplied mesh — never a previous candidate — and the caller's id for it. Its sha-256 over the mesh's
   * own fields is reported beside the id (`SkinningEcho.source.digest`), so a report names the bytes it was measured
   * against.
   */
  source: { id: string; mesh: SourceMesh };
  envelope: SkinningEnvelope;
  /** Drawing px: the row's bound, inclusive. `null` declares it absent — the row is measured and `undeclared`. */
  maxResidual: number | null;
  /**
   * Every deform timeline keyed on the attachment or one of its linked meshes, as `MeshReductionInput.deform`; empty
   * when none. A `vertices` or `transform` key moves vertices outside skinning, so any key but `setup` refuses the row
   * (`SKINNING_DEFORM_UNSUPPORTED`, Q10).
   */
  deform: DeformTimelineInput[];
}

// ---------------------------------------------------------------------------
// the report's fields
// ---------------------------------------------------------------------------

/** What `effective.skinning` echoes: the source by id and digest rather than in full, the envelope, the bound and the deform list. */
export interface SkinningEcho {
  source: { id: string; digest: string };
  envelope: SkinningEnvelope;
  maxResidual: number | null;
  deform: DeformTimelineInput[];
}

/** `MeasureRow.skinning`: written on `MQ_SKINNING_RESIDUAL` when it was measured, and on no other row. */
export interface SkinningDetail {
  /** One fixed sentence: what the value is a reading of, and what it is not. */
  reading: string;
  /** The comparison reference: the caller's id and the sha-256 of its mesh. */
  source: { id: string; digest: string };
  /** The envelope's reference bone. */
  reference: string;
  /** Samples carried by both meshes — the ones the value is the largest over — and every sample one mesh does not carry, by UV. */
  samples: { measured: number; uncarried: { source: Array<[number, number]>; candidate: Array<[number, number]> } };
  /**
   * At the worst sample: the value's two sums — `covariance`, Σₖ εₖ |Δsₖ|, and `lever`, Σₖ |Δw̄ₖ| (εₖ |p − cₖ| + τₖ) —
   * and each envelope bone's share of each, in envelope order. Null when the value is 0 (nothing worse than ideal).
   */
  worst: { covariance: number; lever: number; bones: Array<{ bone: string; covariance: number; lever: number }> } | null;
  /**
   * The weight-field difference alone, over every bone the envelope names and its reference — the largest over
   * samples of Σ |Δw̄| (`l1`) and of max |Δw̄| (`lInf`). A diagnostic: it reads 0 wherever the two fields agree, as
   * on a linear ramp, however far the meshes draw apart, so it is never a guard (§7, M2).
   */
  weightField: { l1: number; lInf: number };
  /**
   * The contract's own figures: `vertexGap`, the largest distance of any vertex of either mesh from its UV carried
   * through the frame, against `vertexSlack` per axis; `sampleGap`, the largest |p(candidate) − p(source)| over the
   * measured samples — the term outside the value; `weightSumGap`, the largest |Σ shares − 1| of any vertex.
   */
  setup: { vertexGap: number; vertexSlack: [number, number]; sampleGap: number; weightSumGap: number };
}

/** The fixed sentence of `SkinningDetail.reading`. */
export const SKINNING_READING =
  'the largest over the samples carried by both meshes of Σk εk·|Δsk| + Σk |Δw̄k|·(εk·|p − ck| + τk): a bound, under the declared envelope only, on how far the candidate draws a UV from where the source draws it — positions only; it certifies no orientation, stretch or squash, no motion outside the envelope, and replaces no motion comparison (docs/MESH_REDUCTION.md §7)';

// ---------------------------------------------------------------------------
// refusals of the declaration's shape — thrown before any work
// ---------------------------------------------------------------------------

function refuse(code: string, message: string): never {
  throw new MeshReductionError(code, message);
}

/**
 * `MeshMeasureInput.skinning`: left out or `null` is accepted as it stands; anything else is a `SkinningResidualInput`
 * in full, else refused `REDUCE_INPUT_MISSING` naming the path. Internal: on `rig-c/mesh` only through `export *`.
 */
export function validateSkinning(who: string, skinning: unknown): void {
  checkDeclaration(refuse, who, skinning);
}

/**
 * `ReductionTargets.skinning` (issue #1295): left out or `null` is accepted as it stands; anything else is
 * `{ envelope, maxResidual }` in full — the measurement's own envelope and bound, refused in its words under
 * `targets.skinning` — else `REDUCE_INPUT_MISSING` naming the path, before any work. The source is the reduction's
 * own `source`, so it is not restated. Internal: on `rig-c/mesh` only through `export *`.
 */
export function validateReductionSkinning(who: string, value: unknown): void {
  checkTarget(refuse, who, value);
}

// ---------------------------------------------------------------------------
// the source's identity
// ---------------------------------------------------------------------------

/** `sha256:<hex>` of the mesh's own fields, written in a fixed key order — the same bytes for the same mesh, whatever order its objects were built in. */
export function sourceMeshDigest(mesh: SourceMesh): string {
  const canonical = JSON.stringify({
    points: mesh.points.map((p) => [p[0], p[1]]),
    uvs: [...mesh.uvs],
    triangles: [...mesh.triangles],
    hull: mesh.hull,
    weights: mesh.weights === null ? null : mesh.weights.map((v) => v.map((b) => ({ bone: b.bone, weight: b.weight }))),
  });
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}

/** The echo `effective.skinning` writes. */
export function skinningEchoOf(skinning: SkinningResidualInput | null): SkinningEcho | null {
  if (skinning === null) return null;
  return { source: { id: skinning.source.id, digest: sourceMeshDigest(skinning.source.mesh) }, envelope: skinning.envelope, maxResidual: skinning.maxResidual, deform: skinning.deform };
}

// ---------------------------------------------------------------------------
// the samples and their terms
// ---------------------------------------------------------------------------

/** §3's sample set over art bits at the threshold: every art pixel centre in row order, then the source hull's UVs. */
export function skinningSamplesOf(artBits: Uint8Array, width: number, height: number, source: SourceMesh): { samples: SkinningSample[]; art: number } {
  return collectSamples(artBits, width, height, source);
}

/**
 * A mesh's terms at a carrier — p, and per bone w̄ and the moment s = Σᵢ βᵢ wᵢₖ (xᵢ − p) — over `bones` (index by name).
 * Shares of a bone `bones` does not name are not read: the coverage check refuses such a mesh before this runs.
 */
export function termsAt(mesh: TermsMesh, c: Pick<Carrier, 'corners' | 'bary'>, bones: ReadonlyMap<string, number>): SampleTerms {
  return interpolateTerms(mesh, c, bones);
}

// ---------------------------------------------------------------------------
// the measurement
// ---------------------------------------------------------------------------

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

function nameOf(ref: AttachmentRef): string {
  return `${ref.skin ?? '(no skin)'}/${ref.slot}/${ref.attachment}`;
}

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

// ---------------------------------------------------------------------------
// the helper: declared ranges → one envelope entry
// ---------------------------------------------------------------------------

/**
 * One `SkinningEnvelopeBone` from declared ranges (issue #1294; rig-parts#126 Q3: one definition of `linear`, rig-c's).
 *
 * The definition. Under the assumptions below, each bone j's local change is, in the drawing frame, an affine map
 * Fⱼ(q) = cⱼ + Mⱼ (q − cⱼ) + tⱼ with ‖Mⱼ − I‖ ≤ eⱼ = 2 sin(θⱼ / 2) + max |σⱼ − 1| (θⱼ the largest |rotation|, capped
 * at 180°, σⱼ every scale ratio's endpoint), ‖Mⱼ‖ ≤ max σⱼ, and |tⱼ| ≤ the declared `translate`. The bone's deformation
 * relative to the reference is G = F₁ ∘ … ∘ Fₘ over `chain`, and the reference's own deformation scales by at most
 * S = Π max σ over `referenceChain`. Then
 *
 * - `linear` ε = S · (Πⱼ (1 + eⱼ) − 1) ≥ ‖Aₖ − A₀‖ — the composition is a product, because a chain's changes multiply;
 * - `pivot` c = the last bone's setup joint;
 * - `translation` τ = S · δ₁, where δₘ = translate of the last bone and δⱼ = eⱼ |c − cⱼ| + (1 + eⱼ) δⱼ₊₁ + translateⱼ,
 *   so that |(Dₖ − D₀) q| ≤ ε |q − c| + τ for every q.
 *
 * Every step is a triangle inequality, so the entry is conservative for any motion inside the declared ranges, and
 * claims nothing outside them. The reference chain's rotations and translations cancel in Dₖ − D₀ and are not read.
 *
 * The assumptions, checked where the input can show them and refused by name (`SKINNING_RANGE_UNSUPPORTED`): each
 * bone's range is declared by its keys (`source: 'keys'`; a physics swing is not certified); every bone of both
 * chains has a uniform setup scale, no setup shear and inherit `normal`, so every setup world map is a similarity and
 * conjugating by it keeps each norm. Not checkable here, and assumed: the attachment's drawing frame maps to world by a
 * similarity (the slot's bone at its setup, as the compile places a part), and the chain listed is the bone's real
 * ancestry. Malformed input is `REDUCE_INPUT_MISSING` naming the path.
 */
export function skinningEnvelopeBone(ranges: EnvelopeBoneRanges): SkinningEnvelopeBone {
  return envelopeBoneWith(refuse, ranges, null);
}

/** `skinningEnvelopeBone` with a fault planted (`EnvelopePlant`) — the helper's negative controls. Internal: merely exported. */
export function skinningEnvelopeBonePlanted(ranges: EnvelopeBoneRanges, plant: EnvelopePlant): SkinningEnvelopeBone {
  return envelopeBoneWith(refuse, ranges, plant);
}

// ---------------------------------------------------------------------------
// the residual carried through a reduction (issue #1295)
// ---------------------------------------------------------------------------

/* The public class keeps the SourceMesh boundary. Only the state machine sees the mutable working mesh. */
export class SkinningCarry {
  readonly tally: CarryTally;
  readonly #state: CarryState;

  constructor(
    who: string,
    mesh: CarriedMesh,
    nSource: number,
    triangles: ReadonlyArray<Tri>,
    source: SourceMesh,
    envelope: SkinningEnvelope,
    artBits: Uint8Array,
    maskWidth: number,
    maskHeight: number,
    frame: { width: number; height: number },
    plant: CarryPlant | null = null,
  ) {
    this.#state = new CarryState(
      { r6, uvCarriers, carrierIn, resolveCarriers, isMeshError: (err): err is MeshReductionError => err instanceof MeshReductionError },
      who, mesh, nSource, triangles, source, envelope, artBits, maskWidth, maskHeight, frame, plant,
    );
    this.tally = this.#state.tally;
  }

  trial(triangles: ReadonlyArray<Tri>): CarryReading { return this.#state.trial(triangles); }
  reading(): CarryReading { return this.#state.reading(); }
  commit(): void { this.#state.commit(); }
  rollback(): void { this.#state.rollback(); }
  memoryBytes(): number { return this.#state.memoryBytes(); }
  compareWithFull(candidate: SourceMesh): CarryCheck { return this.#state.compareWithFull(candidate); }
}
