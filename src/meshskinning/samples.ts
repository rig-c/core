import { hypot2 } from '../numeric.ts';
import type { Pt, SkinningEnvelope } from './envelope.ts';

// ---------------------------------------------------------------------------
// plants
// ---------------------------------------------------------------------------

/**
 * A fault planted on purpose, for the `mesh-compare` suite's negative controls (MQ116 onward). `measureMeshQuality`
 * plants none.
 *
 * - `drop-covariance`: the first sum left out — the weight-field bound the card proposed first.
 * - `drop-lever`: the second sum left out.
 * - `uncarried-read-as-zero`: no sample carried by both meshes read as a value of 0 rather than not measurable.
 * - `undeclared-bone-ignored`: a bound bone the envelope does not declare read as contributing nothing.
 * - `unknown-bone-accepted`: an envelope bone the source does not bind accepted.
 * - `setup-unchecked`: a vertex off its UV accepted.
 * - `deform-unchecked`: a `vertices` or `transform` deform key accepted.
 * - `echo-when-unset`, `row-when-unset`: the report writes the echo, or the row, for a call that did not set the field.
 */
export type SkinningPlant =
  | 'drop-covariance'
  | 'drop-lever'
  | 'uncarried-read-as-zero'
  | 'undeclared-bone-ignored'
  | 'unknown-bone-accepted'
  | 'setup-unchecked'
  | 'deform-unchecked'
  | 'echo-when-unset'
  | 'row-when-unset';

/** One §3 sample: its UV, and the art pixel (mask grid) or source hull vertex it is. */
export interface SkinningSample {
  uv: [number, number];
  pixel: [number, number] | null;
  vertex: number | null;
}

/** One mesh's terms at one sample: p, and per bone (envelope order, then the reference last) w̄ and s. */
export interface SampleTerms {
  p: [number, number];
  wbar: number[];
  moment: Array<[number, number]>;
}

/** What `termsAt` reads of a mesh: its setup points and its bindings — a `SourceMesh`, or a reduction's working mesh by id. */
export interface TermsMesh {
  points: ReadonlyArray<readonly [number, number]>;
  weights: ReadonlyArray<ReadonlyArray<{ bone: string; weight: number }>> | null;
}

// The arithmetic needs just these fields. The public signatures use SourceMesh and Carrier at the facade.
export interface SampleMesh extends TermsMesh {
  uvs: readonly number[];
  hull: number;
  triangles: readonly number[];
}

export interface SampleLocation {
  corners: [number, number, number];
  bary: [number, number, number];
}

/** §3's sample set over art bits at the threshold: every art pixel centre in row order, then the source hull's UVs. */
export function skinningSamplesOf(artBits: Uint8Array, width: number, height: number, source: SampleMesh): { samples: SkinningSample[]; art: number } {
  const samples: SkinningSample[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (artBits[y * width + x]) samples.push({ uv: [(x + 0.5) / width, (y + 0.5) / height], pixel: [x, y], vertex: null });
    }
  }
  const art = samples.length;
  for (let v = 0; v < source.hull; v++) samples.push({ uv: [source.uvs[v * 2], source.uvs[v * 2 + 1]], pixel: null, vertex: v });
  return { samples, art };
}

/**
 * A mesh's terms at a carrier — p, and per bone w̄ and the moment s = Σᵢ βᵢ wᵢₖ (xᵢ − p) — over `bones` (index by name).
 * Shares of a bone `bones` does not name are not read: the coverage check refuses such a mesh before this runs.
 */
export function termsAt(mesh: TermsMesh, c: SampleLocation, bones: ReadonlyMap<string, number>): SampleTerms {
  const n = bones.size;
  const wbar = new Array<number>(n).fill(0);
  const moment: Array<[number, number]> = Array.from({ length: n }, () => [0, 0]);
  let px = 0;
  let py = 0;
  for (let k = 0; k < 3; k++) {
    const pt = mesh.points[c.corners[k]];
    px += c.bary[k] * pt[0];
    py += c.bary[k] * pt[1];
  }
  for (let k = 0; k < 3; k++) {
    const v = c.corners[k];
    const b = c.bary[k];
    const pt = mesh.points[v];
    const dx = pt[0] - px;
    const dy = pt[1] - py;
    for (const bind of mesh.weights![v]) {
      const j = bones.get(bind.bone);
      if (j === undefined) continue;
      wbar[j] += b * bind.weight;
      moment[j][0] += b * bind.weight * dx;
      moment[j][1] += b * bind.weight * dy;
    }
  }
  return { p: [px, py], wbar, moment };
}

/** The envelope as the arithmetic reads it: bones in envelope order, the reference last with εk and τk 0 (it enters only the weight-field diagnostic). */
export function envelopeTerms(envelope: SkinningEnvelope): { index: Map<string, number>; eps: number[]; tau: number[]; pivot: Pt[] } {
  const index = new Map<string, number>();
  envelope.bones.forEach((b, i) => index.set(b.bone, i));
  index.set(envelope.reference, envelope.bones.length);
  const eps = [...envelope.bones.map((b) => b.linear), 0];
  const tau = [...envelope.bones.map((b) => b.translation), 0];
  const pivot: Pt[] = [...envelope.bones.map((b) => b.pivot), [0, 0]];
  return { index, eps, tau, pivot };
}

/**
 * One sample's value of the residual from the two meshes' terms there — Σₖ εₖ |Δsₖ| + Σₖ |Δw̄ₖ| (εₖ |pʳ − cₖ| + τₖ), each
 * bone's two shares, and the field-only differences. The one place the arithmetic is written: the measurement and the
 * reduction's carried form (`SkinningCarry`, issue #1295) both call it, so equal terms give the same bits.
 */
export function sampleResidual(
  r: SampleTerms,
  c: SampleTerms,
  eps: readonly number[],
  tau: readonly number[],
  pivot: readonly Pt[],
  plant: SkinningPlant | null = null,
): { total: number; cov: number[]; lev: number[]; l1: number; lInf: number } {
  const K = eps.length;
  let total = 0;
  let l1 = 0;
  let lInf = 0;
  const cov = new Array<number>(K).fill(0);
  const lev = new Array<number>(K).fill(0);
  for (let k = 0; k < K; k++) {
    const dw = Math.abs(c.wbar[k] - r.wbar[k]);
    l1 += dw;
    lInf = Math.max(lInf, dw);
    if (plant !== 'drop-covariance') cov[k] = eps[k] * hypot2(c.moment[k][0] - r.moment[k][0], c.moment[k][1] - r.moment[k][1]);
    if (plant !== 'drop-lever') lev[k] = dw * (eps[k] * hypot2(r.p[0] - pivot[k][0], r.p[1] - pivot[k][1]) + tau[k]);
    total += cov[k] + lev[k];
  }
  return { total, cov, lev, l1, lInf };
}
