/**
 * Two triangulations of one attachment compared in motion — the pose/motion
 * half of the contract in docs/MESH_REDUCTION.md (issue #1221, stage C1:
 * issue #1230).
 *
 * One operation lives here, `compareMeshesInMotion`: a reference build and one
 * or more candidate builds of the same rig — the same rig with one
 * attachment's mesh replaced (P8) — posed through rigc's own core over each
 * build's model document, every candidate compared with the reference on the
 * attachment's region UV square (§3), into one `mesh-quality-report/1`
 * document with `operation: 'compare'` (`writeMeshQualityReport` writes its
 * text; no second format).
 *
 * ## What it is for
 *
 * A reduced mesh is fewer vertices carrying the same art. Whether it still
 * moves like the mesh it came from is a question no geometry row answers: a
 * bend needs vertices where it bends, and a mesh without them passes every
 * coverage bound at the setup pose and folds the art at the first key. So the
 * candidate and the reference are posed on one schedule, and the art they
 * carry — the same texel, named by its UV, which no deform and no repack moves
 * — is compared in world units at every frame.
 *
 * ## The comparison, as implemented
 *
 * - **Poser.** `src/core/` over the model document (`readModel`), the walk
 *   `src/render_core.ts` poses an animation with — `poseRawAnimationEach`,
 *   the reset taken at the animation (`'animation'`) — and `poseRawSetup` for
 *   the setup pose; a skin is posed as `underSkin`, no skin as `underNoSkin`
 *   (what `noSkinView` in `src/render_core.ts` is). Nothing here links
 *   spine-core (`CUR07`), and the report says which poser ran (`poser`, P2).
 * - **Equality (correction 5).** Every input of the two model documents is
 *   compared, leaf by leaf, except the allowlist `ALLOWED` states; the first
 *   difference refuses the call (`COMPARE_INPUTS_DIFFER`) naming its path and
 *   both values.
 * - **The domain (correction 4).** The centre of every art pixel of the mask
 *   at the final threshold, carried to UV as `((x + 0.5) / w, (y + 0.5) / h)`,
 *   plus every reference hull vertex's UV. Each sample is carried by the UV
 *   triangle that contains it — barycentric, each coordinate at least `−1e-9`,
 *   the predicate epsilon of `src/mesh.ts` — in the reference and in each
 *   candidate, never by vertex index. A UV triangle inside the A39 area band
 *   (`areaBand` over the UVs) carries nothing. Two carriers are one hit only
 *   when the sample lies on a vertex or an edge both share (the same vertex
 *   indices carry it in each); any other pair is `COMPARE_UV_CARRIER_NOT_UNIQUE`.
 *   A sample no triangle carries is counted and listed, never dropped silently.
 * - **The distance.** At each frame the carried point is the barycentric
 *   combination of the carrying triangle's posed world vertices — the raw
 *   pose's own doubles, weighted vertices through their bones. The row is the
 *   largest distance between the candidate's and the reference's carried point
 *   over the finite sample set and the frames, in world units. Alignment is by
 *   construction (one rig, one schedule); nothing is fitted.
 * - **Stretch and inversion.** Each candidate triangle's map from its setup
 *   world triangle to its posed one: `stretchSingularValues` (`src/areaband.ts`),
 *   and A39's rule for a reversal — the band over the setup and the posed
 *   areas, a triangle with no setup area skipped, one collapsed onto zero not
 *   reversed. A slot `invariants.deformMayFold` names is exempt from the count's
 *   bound and its folds are listed.
 * - **The reference (P8, §3 *Independent evidence*).** Each build's art fit at
 *   the setup pose is measured under its own bounds — the reference under
 *   `referenceArtFit`, each candidate under `candidateArtFit` — and a reference
 *   whose coverage, overshoot or undercut fails its bound is refused (`COMPARE_REFERENCE_FAILS`), never
 *   compared against. (b), the gate on each build, is where it runs: `build`
 *   writes the model document only after every assertion passed, and this
 *   module, handed the document's text, does not run it a second time.
 * - **Schedule (P10, P11).** Frames by `FrameRef.id`; physics reset at time 0
 *   on every walk and stepped at the declared `dt` to each frame (the oracle's
 *   `stepSchedule` rule: from the last frame, steps of `dt` while before the
 *   next, then to it), the same steps for the reference and every candidate. A
 *   nonzero `warmupSteps` is refused, never run as zero. The physics clock
 *   moves by `physicsClockStep` of each step, the render's clock
 *   (`PHYSICS_CLOCK_LEAD` in `src/core/raw.ts`, issue #1380), so a step
 *   lasting a whole number of a constraint's steps takes them as exact
 *   arithmetic does (`comparisonWalk`, issue #1389).
 *
 * ## What it never does
 *
 * - Invent a bound, a frame or a split: rows with no bound are `undeclared`,
 *   the frames are the caller's, selection membership is the caller's.
 * - Pose through spine-core, or reach the compiler.
 * - Put a time, a path or a machine in the document.
 */
import { isObject, missing, nameOf, refuse, validateInput } from './meshcompare/input.ts';
import { measureMeshQuality, type ArtFitBounds, type AttachmentRef, type EvidenceSection, type MeshCounts, type MeshQualityReport, type MotionAmplitude } from './meshquality.ts';
import { readBuild, requireSameInputs, type Build } from './meshcompare/build.ts';
import type { ComparePlant, MotionComparisonInput, MotionReferenceInput, PreparedMotionReference } from './meshcompare/contract.ts';
import { boundDigests } from './meshcompare/digests.ts';
import { measureMotion, prepareMotion, type MotionRead, type PreparedMotionData } from './meshcompare/motion.ts';
import { comparisonReport, type GeometryRead } from './meshcompare/report.ts';
import { joinSections } from './meshcompare/rows.ts';

export type { BuiltCandidate, CompareAttachment, ComparePlant, MotionComparisonInput, MotionReferenceInput, OverBoundPlant, PreparedMotionReference } from './meshcompare/contract.ts';
export { comparisonWalk, comparisonWalks } from './meshcompare/walk.ts';
/** Promised on `rig-c/meshcompare` since issue #1230; defined in `src/meshcarriers.ts` since issue #1294, which the skinning residual shares. */
export { uvCarriers } from './meshcarriers.ts';

/** §3 *Independent evidence* (a): the rows a reference is refused on — its art fit against its own mask, and only that. */
const REFERENCE_ART_FIT: readonly string[] = ['MQ_COVERAGE', 'MQ_OVERSHOOT', 'MQ_UNDERCUT'];

interface PreparedState {
  reference: Build;
  refs: AttachmentRef[];
  order: number[];
  refGeometry: GeometryRead;
  motionData: PreparedMotionData | null;
  referenceMotion: MotionRead;
  digests: Record<string, string>;
}

const preparedReferences = new WeakMap<PreparedMotionReference, PreparedState>();

/** Prepare the source once for sequential candidates on the same schedule and the same art. */
export function prepareMotionReference(input: MotionReferenceInput): PreparedMotionReference {
  if (!isObject(input)) missing('the prepared reference input', input, 'a MotionReferenceInput object');
  const ref: unknown = input.reference;
  let id = 'prepared-candidate';
  while (isObject(ref) && id === ref.id) id += '-';
  const model = isObject(ref) && typeof ref.model === 'string' ? ref.model : '';
  validateInput({ ...input, candidates: [{ id, model }] }, null);
  // No caller-owned array enters the cache: a later mutation is detected against this snapshot at use.
  let snapshot: MotionReferenceInput;
  try { snapshot = structuredClone(input); }
  catch (e) { refuse('COMPARE_INPUT_MISSING', `the prepared reference input cannot be copied (${(e as Error).message}); required cloneable model, schedule, art and options`); }
  let state: PreparedState | null = null;
  const asComparison: MotionComparisonInput = { ...snapshot, candidates: [{ id, model: snapshot.reference.model }] };
  compareMeshesInMotionWith(asComparison, null, undefined, (ready) => { state = ready; });
  if (state === null) throw new Error('prepareMotionReference: reference preparation produced no state');
  const ready: PreparedState = state;
  try { ready.digests = boundDigests(snapshot); }
  catch (e) { refuse('COMPARE_INPUT_MISSING', `the prepared reference input cannot be digested (${(e as Error).message}); required a complete mask and comparison options`); }
  const handle: PreparedMotionReference = Object.freeze({ kind: 'prepared-motion-reference/1' });
  preparedReferences.set(handle, ready);
  return handle;
}

/** Compare a candidate against the prepared source; every bound input must still have the prepared bytes. */
export function comparePreparedMotion(handle: PreparedMotionReference, input: MotionComparisonInput): MeshQualityReport {
  const ready = preparedReferences.get(handle);
  if (ready === undefined) refuse('COMPARE_PREPARED_HANDLE', 'the prepared reference handle was not made by prepareMotionReference; required its opaque handle');
  let now: Record<string, string>;
  try { now = boundDigests(input); }
  catch { refuse('COMPARE_PREPARED_MISMATCH', 'the bound input cannot be digested; required the reference, schedule, attachments and options used to prepare the handle'); }
  for (const [field, digest] of Object.entries(ready.digests)) {
    if (now[field] !== digest) refuse('COMPARE_PREPARED_MISMATCH', `${field} changed after prepareMotionReference; required the same reference, schedule, art and options for this handle`);
  }
  const report = compareMeshesInMotionWith(input, null, ready);
  if (report === null) throw new Error('comparePreparedMotion: comparison produced no report');
  return report;
}

/**
 * Compare one or more candidate builds with a reference build in motion — §3
 * and §4's motion rows — and measure each build's art fit at the setup pose
 * (§3, *Independent evidence* (a)), into one `mesh-quality-report/1` with
 * `operation: 'compare'`. Throws a `MeshReductionError` for an input it
 * refuses (`COMPARE_INPUT_MISSING`, `COMPARE_INPUTS_DIFFER`,
 * `COMPARE_WARMUP_UNSUPPORTED`, `COMPARE_UV_CARRIER_NOT_UNIQUE`,
 * `COMPARE_REFERENCE_FAILS` for a reference whose coverage, overshoot or
 * undercut at the setup pose fails `referenceArtFit`, and `measureMeshQuality`'s own codes for the art
 * or an unsupported topology).
 */
export function compareMeshesInMotion(input: MotionComparisonInput): MeshQualityReport {
  const report = compareMeshesInMotionWith(input, null);
  if (report === null) throw new Error('compareMeshesInMotion: comparison produced no report');
  return report;
}

/**
 * `compareMeshesInMotion` with a fault planted in how it carries `motionAmplitude` (`ComparePlant`) — the
 * `mesh-compare` suite's negative controls. Internal: merely exported, so not promised (RELEASING.md *The import
 * surface*).
 */
export function compareMeshesInMotionPlanted(input: MotionComparisonInput, plant: ComparePlant): MeshQualityReport {
  const report = compareMeshesInMotionWith(input, plant);
  if (report === null) throw new Error('compareMeshesInMotionPlanted: comparison produced no report');
  return report;
}

function compareMeshesInMotionWith(input: MotionComparisonInput, plant: ComparePlant | null, prepared?: PreparedState, capture?: (state: PreparedState) => void): MeshQualityReport | null {
  validateInput(input, plant);
  const amplitude = input.motionAmplitude;
  // What the setup measurement is handed: the field as the caller set it — left out as left out, `null` as `null`.
  const handed: { motionAmplitude?: MotionAmplitude | null } =
    plant === 'amplitude-not-carried' || amplitude === undefined || (plant === 'null-read-as-left-out' && amplitude === null) ? {} : { motionAmplitude: amplitude };
  const refs = prepared?.refs ?? input.attachments.map((a) => a.attachment);
  const reference = prepared?.reference ?? readBuild(input.reference, 'reference', refs);
  const candidates = capture === undefined ? input.candidates.map((c, i) => readBuild(c, `candidates[${i}]`, refs)) : [];
  requireSameInputs(reference, candidates, refs);
  // The slots in skeleton order fix the order attachments are reported in (§2).
  const slotRank = new Map(reference.doc.slots.map((s, i) => [s.name, i]));
  const order = prepared?.order ?? input.attachments.map((_a, i) => i).sort((p, q) => (slotRank.get(refs[p].slot) ?? 0) - (slotRank.get(refs[q].slot) ?? 0) || (refs[p].attachment < refs[q].attachment ? -1 : refs[p].attachment > refs[q].attachment ? 1 : 0));
  for (const ref of refs) {
    if (!slotRank.has(ref.slot)) missing(`attachment ${nameOf(ref)}'s slot`, ref.slot, `one of the reference's slots [${[...slotRank.keys()].join(', ')}]`);
  }

  // --- the setup art fit, each build under its own bounds (§3 (a)) ----------------------------
  const geometryOf = (b: Build, fit: ArtFitBounds): GeometryRead => {
    const sections: EvidenceSection[] = [];
    const counts: MeshCounts[] = [];
    for (const i of order) {
      const a = input.attachments[i];
      const m = b.meshes[i];
      const frame = a.art.frame;
      const points: Array<[number, number]> = [];
      for (let k = 0; k + 1 < m.uvs.length; k += 2) points.push([m.uvs[k] * frame.width, m.uvs[k + 1] * frame.height]);
      const measured = measureMeshQuality({
        id: b.id,
        attachment: a.attachment,
        art: { mask: a.art.mask, threshold: a.finalThreshold, frame },
        source: { points, uvs: m.uvs, triangles: m.triangles, hull: m.hull, weights: m.weights },
        targets: { artFit: fit, maxBoundaryDeviation: null, regions: [] },
        referenceHull: null,
        minArtSamples: a.minArtSamples,
        regionArtSamples: [],
        protect: null,
        influences: null,
        boneOrder: null,
        preset: null,
        ...handed,
      });
      const c = measured.candidates[0];
      // A comparison has no per-build termination field. Losing the measurement's refusal here would
      // let a candidate be accepted against a reference with no measurable outline.
      if (measured.termination?.reason === 'unsupported-topology') {
        refuse(measured.termination.code, `build "${b.id}": ${measured.termination.detail}`);
      }
      if (c.geometry === null || c.counts === null) return { geometry: null, counts: null };
      if (plant === 'amplitude-gates-acceptance') {
        const load = c.geometry.rows.find((r) => r.code === 'MQ_DEFORM_LOAD');
        if (load !== undefined && load.state === 'undeclared') c.geometry.verdict = 'fail';
      }
      sections.push(c.geometry);
      counts.push(c.counts);
    }
    const total: MeshCounts = {
      boundaryVertices: counts.reduce((s, c) => s + c.boundaryVertices, 0),
      interiorVertices: counts.reduce((s, c) => s + c.interiorVertices, 0),
      triangles: counts.reduce((s, c) => s + c.triangles, 0),
      bindings: counts.reduce((s, c) => s + c.bindings, 0),
      maxInfluences: counts.reduce((s, c) => Math.max(s, c.maxInfluences), 0),
    };
    return { geometry: joinSections(sections), counts: total };
  };
  const refGeometry = prepared?.refGeometry ?? geometryOf(reference, input.referenceArtFit);
  // §3 *Independent evidence* (a), P8: a reference that fails its own art fit — coverage, overshoot or undercut against
  // its own mask under `referenceArtFit` — is refused AS A REFERENCE: a deviation from a reference that does not carry
  // its own art is not evidence, so no candidate is measured against it. (a) is those three rows and no other: winding
  // is (b)'s (A39, the build's own gate), and a row the reference could not measure (an attachment under its sample
  // floor, P9) leaves its section not-measured and the reference not accepted, which the report already says.
  const artFitFailed = (refGeometry.geometry?.rows ?? []).filter((r) => r.state === 'fail' && REFERENCE_ART_FIT.includes(r.code));
  if (artFitFailed.length > 0) {
    refuse(
      'COMPARE_REFERENCE_FAILS',
      `reference "${reference.id}" fails its own art fit at the setup pose under referenceArtFit — ${artFitFailed
        .map((r) => `${r.code} of ${nameOf(r.object.attachment)}${r.object.region === null ? '' : ` region "${r.object.region}"`} is ${r.value}${r.bound === null ? '' : `, required ${r.bound.op} ${r.bound.value}`}`)
        .join('; ')}; required the reference's coverage, overshoot and undercut within referenceArtFit (P8 and §3, Independent evidence (a): a deviation from a reference that does not carry its own art is not evidence)`,
    );
  }
  const candGeometry = candidates.map((c) => geometryOf(c, input.candidateArtFit));

  // --- motion ---------------------------------------------------------------------------------
  const schedule = input.schedule;
  const motionData = prepared?.motionData ?? (schedule === null ? null : prepareMotion(input, schedule, reference, refs, order, plant));
  const motionOf = (b: Build): MotionRead => motionData === null ? null : measureMotion(input, motionData, reference, b, refs, order, plant);
  const referenceMotion = prepared?.referenceMotion ?? motionOf(reference);
  if (capture !== undefined) {
    capture({ reference, refs, order, refGeometry, motionData, referenceMotion, digests: {} });
    return null;
  }
  const candidateMotions = candidates.map(motionOf);
  const report = comparisonReport(input, plant, order, reference, refGeometry, referenceMotion, candidates, candGeometry, candidateMotions);
  // The prepared geometry, pose and reference rows live across calls. A caller may edit a returned report.
  return prepared === undefined ? report : structuredClone(report);
}
