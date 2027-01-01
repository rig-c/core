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
 * The residual and carry share sample arithmetic. Both read mesh primitives
 * and contract types directly so the public mesh entry can re-export them.
 */
import { MeshReductionError, r6 } from './mesh/geometry.ts';
import { carrierIn, resolveCarriers, uvCarriers, type Carrier } from './meshcarriers.ts';
import type { SourceMesh } from './meshquality/contract/geometry.ts';
import { checkDeclaration, checkTarget } from './meshskinning/declaration.ts';
import { envelopeBoneWith, type EnvelopeBoneRanges, type EnvelopePlant, type SkinningEnvelope, type SkinningEnvelopeBone } from './meshskinning/envelope.ts';
import {
  skinningSamplesOf as collectSamples, termsAt as interpolateTerms,
  type SampleTerms, type SkinningSample, type TermsMesh,
} from './meshskinning/samples.ts';
import { CarryState, type CarriedMesh, type CarryCheck, type CarryPlant, type CarryReading, type CarryTally, type Tri } from './meshskinning/carry.ts';

export type { BoneMotionRange, EnvelopeBoneRanges, EnvelopePlant, ReductionSkinning, SkinningEnvelope, SkinningEnvelopeBone } from './meshskinning/envelope.ts';
export { envelopeTerms, sampleResidual, type SampleTerms, type SkinningPlant, type SkinningSample, type TermsMesh } from './meshskinning/samples.ts';
export type { SkinningContract } from './meshskinning/contract.ts';
export { CARRY_TOLERANCE, type CarriedMesh, type CarryCheck, type CarryPlant, type CarryReading, type CarryTally } from './meshskinning/carry.ts';

export type { SkinningDetail, SkinningEcho, SkinningResidualInput } from './meshquality/contract/skinning.ts';

export { SKINNING_READING, skinningContract, skinningResidual, type SkinningMeasureArgs, type SkinningReading } from './meshskinning/measurement.ts';
export { skinningEchoOf, sourceMeshDigest } from './meshskinning/source-identity.ts';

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
