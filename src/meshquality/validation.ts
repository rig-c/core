import { r6 } from '../mesh/geometry.ts';
import { checkDeclaration, isFiniteNumber, isObject, isPoint, type Refuse } from '../meshskinning/declaration.ts';
import type { MeshMeasureInput } from './contract.ts';
import { validateMeasureLines } from './line-validation.ts';
import { nameOf } from './attachment.ts';

/** A22's slack on a region UV (`src/assertions/bodies/a22.ts`): outside 0..1 by more than this is refused. */
const UV_RANGE_SLACK = 1e-6;

/** A field that has to be present: `undefined` is a refusal naming it. */
function present(refuse: Refuse, owner: string, field: string, value: unknown, required: string): void {
  if (value === undefined) refuse('REDUCE_INPUT_MISSING', `${owner}: ${field} is missing; required ${required} — no field has a default`);
}

/**
 * Everything §1 refuses before a pixel is read, by code. The order is the order
 * a fix has to happen in: the attachment's identity, then the art, then the
 * mesh, then the bounds.
 */
export function validateInput(refuse: Refuse, input: MeshMeasureInput): void {
  if (!isObject(input)) refuse('REDUCE_INPUT_MISSING', `the input is ${JSON.stringify(input)}; required a MeshMeasureInput object`);
  const ref = input.attachment;
  if (!isObject(ref) || typeof ref.slot !== 'string' || ref.slot === '' || typeof ref.attachment !== 'string' || ref.attachment === '' || !(ref.skin === null || typeof ref.skin === 'string')) {
    refuse('REDUCE_INPUT_MISSING', `attachment is ${JSON.stringify(ref)}; required { skin: string | null, slot: string, attachment: string } with a slot and an attachment name`);
  }
  const who = `attachment ${nameOf(ref)}`;
  if (typeof input.id !== 'string' || input.id === '') refuse('REDUCE_INPUT_MISSING', `${who}: id is ${JSON.stringify(input.id)}; required a non-empty string naming the mesh measured`);

  // The art.
  const art = input.art;
  present(refuse, who, 'art', art, '{ mask, threshold, frame }');
  if (!isObject(art)) refuse('REDUCE_INPUT_MISSING', `${who}: art is ${JSON.stringify(art)}; required { mask, threshold, frame }`);
  present(refuse, who, 'art.threshold', art.threshold, 'a whole number in 1..255');
  if (!Number.isInteger(art.threshold) || art.threshold < 1 || art.threshold > 255) {
    refuse('REDUCE_THRESHOLD_RANGE', `${who}: art.threshold is ${JSON.stringify(art.threshold)}; required a whole number in 1..255 (art is alpha >= threshold)`);
  }
  const frame = art.frame;
  present(refuse, who, 'art.frame', frame, '{ space, width, height, pageScale, conversion }');
  if (!isObject(frame)) refuse('REDUCE_INPUT_MISSING', `${who}: art.frame is ${JSON.stringify(frame)}; required { space, width, height, pageScale, conversion }`);
  if (frame.space !== 'part-local-drawing-px-y-down') refuse('REDUCE_INPUT_MISSING', `${who}: art.frame.space is ${JSON.stringify(frame.space)}; required "part-local-drawing-px-y-down"`);
  if (frame.conversion !== 'texels = px * pageScale') refuse('REDUCE_INPUT_MISSING', `${who}: art.frame.conversion is ${JSON.stringify(frame.conversion)}; required "texels = px * pageScale"`);
  for (const field of ['width', 'height', 'pageScale'] as const) {
    const v = frame[field];
    if (!isFiniteNumber(v) || v <= 0) refuse('REDUCE_INPUT_MISSING', `${who}: art.frame.${field} is ${JSON.stringify(v)}; required a finite number above 0`);
  }
  const mask = art.mask;
  present(refuse, who, 'art.mask', mask, '{ width, height, alpha }');
  if (!isObject(mask) || !(mask.alpha instanceof Uint8Array)) refuse('REDUCE_INPUT_MISSING', `${who}: art.mask is not { width, height, alpha: Uint8Array }; required an AlphaMask`);
  if (!Number.isInteger(mask.width) || !Number.isInteger(mask.height) || mask.width < 1 || mask.height < 1) {
    refuse('REDUCE_MASK_SIZE', `${who}: the mask is ${mask.width}x${mask.height}; required whole dimensions of at least 1x1`);
  }
  if (mask.alpha.length !== mask.width * mask.height) {
    refuse('REDUCE_MASK_SIZE', `${who}: the mask holds ${mask.alpha.length} bytes for ${mask.width}x${mask.height}; required width × height = ${mask.width * mask.height}`);
  }
  // Correction 1: the mask has to be THIS attachment's — its grid is the frame's, by the stated scale.
  const wantW = r6(frame.width * frame.pageScale);
  const wantH = r6(frame.height * frame.pageScale);
  if (mask.width !== wantW || mask.height !== wantH) {
    refuse(
      'REDUCE_MASK_SIZE',
      `${who}: the mask is ${mask.width}x${mask.height} and the frame is ${frame.width}x${frame.height} px at pageScale ${frame.pageScale}; ` +
        `required a ${wantW}x${wantH} mask (frame × pageScale) — a mask is one attachment's and is never shared with another of a different size`,
    );
  }

  // The mesh.
  const src = input.source;
  present(refuse, who, 'source', src, '{ points, uvs, triangles, hull, weights }');
  if (!isObject(src) || !Array.isArray(src.points) || !Array.isArray(src.uvs) || !Array.isArray(src.triangles)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: source is not { points, uvs, triangles, hull, weights } with three arrays`);
  }
  // Read every index, including holes, without allocating an entry pair per coordinate on every step.
  for (let i = 0; i < src.points.length; i++) {
    const p = src.points[i];
    if (!isPoint(p)) refuse('REDUCE_INPUT_MISSING', `${who}: source.points[${i}] is ${JSON.stringify(p)}; required a pair of finite numbers`);
  }
  if (src.uvs.length !== 2 * src.points.length) {
    refuse('REDUCE_INPUT_MISSING', `${who}: source.uvs holds ${src.uvs.length} numbers for ${src.points.length} points; required one u, v pair per point (${2 * src.points.length})`);
  }
  for (let i = 0; i < src.uvs.length; i++) {
    const u = src.uvs[i];
    if (!isFiniteNumber(u) || u < -UV_RANGE_SLACK || u > 1 + UV_RANGE_SLACK) {
      refuse('REDUCE_UV_RANGE', `${who}: source.uvs[${i}] (vertex ${Math.floor(i / 2)}, ${i % 2 === 0 ? 'u' : 'v'}) is ${u}; required 0..1 within ${UV_RANGE_SLACK} (A22)`);
    }
  }
  if (!Number.isInteger(src.hull)) refuse('REDUCE_INPUT_MISSING', `${who}: source.hull is ${JSON.stringify(src.hull)}; required the whole number of hull vertices`);
  if (src.weights !== null) {
    if (!Array.isArray(src.weights) || src.weights.length !== src.points.length) {
      refuse('REDUCE_INPUT_MISSING', `${who}: source.weights is not one binding list per point (${src.points.length}); required that, or null for an unweighted mesh`);
    }
    for (let i = 0; i < src.weights.length; i++) {
      const vertex = src.weights[i];
      if (!Array.isArray(vertex) || vertex.findIndex((b) => !isObject(b) || typeof b.bone !== 'string' || !isFiniteNumber(b.weight)) !== -1) {
        refuse('REDUCE_INPUT_MISSING', `${who}: source.weights[${i}] is not a list of { bone, weight }; required that`);
      }
    }
  }

  // The bounds.
  const targets = input.targets;
  present(refuse, who, 'targets', targets, '{ artFit, maxBoundaryDeviation, regions }');
  if (!isObject(targets)) refuse('REDUCE_INPUT_MISSING', `${who}: targets is ${JSON.stringify(targets)}; required { artFit, maxBoundaryDeviation, regions }`);
  present(refuse, who, 'targets.artFit', targets.artFit, 'an ArtFitBounds or null');
  if (targets.artFit !== null) {
    const fit = targets.artFit;
    const coverage = fit.minCoverage;
    if (!isFiniteNumber(coverage) || coverage < 0 || coverage > 1) refuse('REDUCE_INPUT_MISSING', `${who}: targets.artFit.minCoverage is ${JSON.stringify(coverage)}; required a fraction in 0..1`);
    for (const field of ['maxOvershoot', 'maxUndercut'] as const) {
      const v = fit[field];
      if (v !== null && (!isFiniteNumber(v) || v < 0)) refuse('REDUCE_INPUT_MISSING', `${who}: targets.artFit.${field} is ${JSON.stringify(v)}; required a finite number of px, 0 or more, or null (declared absent: measured, reported undeclared)`);
    }
  }
  present(refuse, who, 'targets.maxBoundaryDeviation', targets.maxBoundaryDeviation, 'a number of px or null');
  if (targets.maxBoundaryDeviation !== null && (!isFiniteNumber(targets.maxBoundaryDeviation) || targets.maxBoundaryDeviation < 0)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: targets.maxBoundaryDeviation is ${JSON.stringify(targets.maxBoundaryDeviation)}; required a finite number of px, 0 or more, or null`);
  }
  if (targets.minAngle !== undefined && (!isFiniteNumber(targets.minAngle) || targets.minAngle < 0)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: targets.minAngle is ${JSON.stringify(targets.minAngle)}; required a finite number of degrees, 0 or more, or the field left out`);
  }
  present(refuse, who, 'targets.regions', targets.regions, 'a list of regions (empty when none)');
  if (!Array.isArray(targets.regions)) refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions is ${JSON.stringify(targets.regions)}; required a list (empty when none)`);
  present(refuse, who, 'referenceHull', input.referenceHull, 'a polygon or null');
  if (input.referenceHull !== null) {
    if (!Array.isArray(input.referenceHull) || input.referenceHull.length < 3 || input.referenceHull.findIndex((p) => !isPoint(p)) !== -1) {
      refuse('REDUCE_INPUT_MISSING', `${who}: referenceHull is not a polygon of at least 3 finite points; required that, or null`);
    }
  }

  // P9: the sample floors.
  present(refuse, who, 'minArtSamples', input.minArtSamples, 'a whole number >= 1');
  if (!Number.isInteger(input.minArtSamples) || input.minArtSamples < 1) {
    refuse('REDUCE_INPUT_MISSING', `${who}: minArtSamples is ${JSON.stringify(input.minArtSamples)}; required a whole number >= 1 (P9, no hidden constant)`);
  }
  present(refuse, who, 'regionArtSamples', input.regionArtSamples, 'one { region, minArtSamples } per region');
  if (!Array.isArray(input.regionArtSamples)) refuse('REDUCE_INPUT_MISSING', `${who}: regionArtSamples is not a list; required one { region, minArtSamples } per region`);
  for (let i = 0; i < input.regionArtSamples.length; i++) {
    if (!Object.hasOwn(input.regionArtSamples, i)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: regionArtSamples[${i}] is missing; required a { region, minArtSamples } entry for a declared region`);
    }
  }
  const names = new Set<string>();
  for (let i = 0; i < targets.regions.length; i++) {
    if (!Object.hasOwn(targets.regions, i)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions[${i}] is missing; required a refinement region with a non-empty name`);
    }
    const region = targets.regions[i];
    if (!isObject(region) || typeof region.name !== 'string' || region.name === '') {
      refuse('REDUCE_INPUT_MISSING', `${who}: targets.regions[${i}] has no name; required a non-empty name, which every row of the region is keyed by`);
    }
    if (names.has(region.name)) refuse('REDUCE_INPUT_MISSING', `${who}: region "${region.name}" is named twice; required one name per region, which its rows and its sample floor are keyed by`);
    names.add(region.name);
    if (!Array.isArray(region.polygon) || region.polygon.length < 3) {
      refuse('REDUCE_INPUT_MISSING', `${who}: region "${region.name}" has a polygon of ${Array.isArray(region.polygon) ? region.polygon.length : 'no'} vertices; required at least 3`);
    }
    for (const field of ['maxEdgeLength', 'transition', 'grade'] as const) present(refuse, `${who}, region "${region.name}"`, field, region[field], 'a finite number');
    const approximation = region.approximation;
    present(refuse, `${who}, region "${region.name}"`, 'approximation', approximation, 'an approximation or null');
    if (approximation !== null && !isFiniteNumber(approximation.maxError)) {
      refuse('REDUCE_INPUT_MISSING', `${who}, region "${region.name}": approximation.maxError is ${String(approximation.maxError)}; required a finite number`);
    }
    const floors = input.regionArtSamples.filter((f) => isObject(f) && f.region === region.name);
    if (floors.length !== 1 || !Number.isInteger(floors[0].minArtSamples) || floors[0].minArtSamples < 1) {
      refuse('REDUCE_INPUT_MISSING', `${who}: region "${region.name}" has ${floors.length} sample floor(s) in regionArtSamples; required exactly one, a whole number >= 1 (P9)`);
    }
  }
  input.regionArtSamples.forEach((f, i) => {
    if (!isObject(f) || !names.has(f.region)) refuse('REDUCE_INPUT_MISSING', `${who}: regionArtSamples[${i}] names ${JSON.stringify(isObject(f) ? f.region : f)}, which no region is; required a floor for a declared region`);
  });

  // Echoed, never read — but present, since nothing has a default.
  for (const field of ['protect', 'influences', 'boneOrder', 'preset'] as const) present(refuse, who, field, input[field], 'a value or null');
  if (input.protect !== null) {
    const p = input.protect;
    const ok =
      isObject(p) &&
      typeof p.hull === 'boolean' &&
      Array.isArray(p.vertices) &&
      Array.isArray(p.edges) &&
      Array.isArray(p.regionBoundaries) &&
      (p.weightJump === null || isFiniteNumber(p.weightJump)) &&
      Array.isArray(p.influences);
    if (!ok) refuse('REDUCE_INPUT_MISSING', `${who}: protect is not a ProtectedFeatures with every field; required { hull, vertices, edges, regionBoundaries, weightJump, influences }, or null`);
  }
  if (input.influences !== null && (!isObject(input.influences) || !isFiniteNumber(input.influences.maxInfluences) || !isFiniteNumber(input.influences.minWeight))) {
    refuse('REDUCE_INPUT_MISSING', `${who}: influences is not { maxInfluences, minWeight }; required that, or null`);
  }
  if (input.boneOrder !== null && (!Array.isArray(input.boneOrder) || input.boneOrder.findIndex((b) => typeof b !== 'string') !== -1)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: boneOrder is not a list of bone names; required that, or null`);
  }
  if (input.preset !== null && (!isObject(input.preset) || typeof input.preset.name !== 'string' || typeof input.preset.version !== 'string')) {
    refuse('REDUCE_INPUT_MISSING', `${who}: preset is not { name, version }; required that, or null`);
  }
  checkMotionAmplitude(refuse, who, input.motionAmplitude);
  checkDeclaration(refuse, who, input.skinning);
  validateMeasureLines(refuse, who, input);
}

/**
 * Issue #1280: `motionAmplitude` left out or `null` is accepted as it stands; anything else is a `MotionAmplitude` in
 * full, else refused `REDUCE_INPUT_MISSING` naming the path. `reduceMesh` refuses its own field with it before any work
 * (issue #1287), so a reduction and a measurement refuse one value in the same words. Internal, as
 * `measureMeshQualityWith` is: on `rig-c/mesh` only through `export *`.
 */
export function checkMotionAmplitude(refuse: Refuse, who: string, amplitude: unknown): void {
  if (amplitude === undefined || amplitude === null) return;
  const shape = '{ tracks: [{ track, pairs: [{ bones: [a, b], theta }], epsilon }], gradation }';
  if (!isObject(amplitude) || !Array.isArray(amplitude.tracks)) refuse('REDUCE_INPUT_MISSING', `${who}: motionAmplitude is ${JSON.stringify(amplitude)}; required ${shape}, null, or the field left out`);
  // Issue #1291: `gradation` left out or `null` is accepted — MQ_ALLOCATION_CONTRAST then reads not-measurable naming it.
  if (amplitude.gradation !== undefined && amplitude.gradation !== null && (!isFiniteNumber(amplitude.gradation) || amplitude.gradation < 0)) {
    // A non-finite number is named as itself: JSON would print NaN as null, which this field now accepts.
    const found = typeof amplitude.gradation === 'number' ? String(amplitude.gradation) : JSON.stringify(amplitude.gradation);
    refuse('REDUCE_INPUT_MISSING', `${who}: motionAmplitude.gradation is ${found}; required a finite number of px per px, 0 or more, null, or the field left out — no gradation is assumed`);
  }
  for (const [i, track] of (amplitude.tracks as unknown[]).entries()) {
    const at = `motionAmplitude.tracks[${i}]`;
    if (!isObject(track) || typeof track.track !== 'string' || track.track === '' || !Array.isArray(track.pairs)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: ${at} is ${JSON.stringify(track)}; required { track: a non-empty name, pairs: a list, epsilon }`);
    }
    if (!isFiniteNumber(track.epsilon) || track.epsilon <= 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.epsilon is ${JSON.stringify(track.epsilon)}; required a finite number of px above 0`);
    for (const [j, pair] of (track.pairs as unknown[]).entries()) {
      const here = `${at}.pairs[${j}]`;
      const bones = isObject(pair) ? pair.bones : undefined;
      if (!Array.isArray(bones) || bones.length !== 2 || bones.findIndex((b: unknown) => typeof b !== 'string' || b === '') !== -1 || bones[0] === bones[1]) {
        refuse('REDUCE_INPUT_MISSING', `${who}: ${here}.bones is ${JSON.stringify(bones)}; required two different bone names`);
      }
      const theta = (pair as Record<string, unknown>).theta;
      if (!isFiniteNumber(theta) || theta < 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${here}.theta is ${JSON.stringify(theta)}; required a finite number, 0 or more (‖M − I‖ of the pair's relative linear part)`);
    }
  }
}
