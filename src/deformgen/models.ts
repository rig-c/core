import type { Fields } from './fields.ts';
import { sampleAffine, sampleBend, sampleWave } from './planar.ts';
import type { ModelReading, Samples } from './sampling.ts';
import { projectTurn } from './turn.ts';

/** Admit the parameters of one model in authoring order before sampling. */
export function turn(
  fields: Fields, samples: Samples, kind: 'yaw' | 'pitch',
  t: { degrees: number; about?: number; depth?: boolean; radius?: number; narrowing?: boolean },
  depth: readonly number[] | null,
): ModelReading {
  const { CompileError, where, num, checkSamples, statedField, optionalBoolean } = fields;
  const { count, round } = samples;
  const degrees = num(statedField(t, 'degrees'), 'degrees');
  const origin = statedField(t, 'about');
  const about = origin === undefined ? undefined : num(origin, 'about');
  // -- which surface the turn is projected off (issue #382) --------------
  //
  // Two models, one closed form. A cylinder derives `z` from how far off
  // the axis a vertex sits; a depth map states it per vertex. Everything
  // below is shared, and the only difference is where `z` comes from — the
  // reason this is a branch on the input and not a second transform kind.
  const fromDepth = optionalBoolean(statedField(t, 'depth'), 'depth') === true;
  const radiusValue = statedField(t, 'radius');
  if (fromDepth && radiusValue !== undefined) {
    throw new CompileError(
      `${where}: transform ${kind} states both "depth": true and a radius ${JSON.stringify(radiusValue)}. They are ` +
        'two answers to how far forward each vertex sits — a cylinder derives it, a map states it — and a key ' +
        'carrying both leaves a reader unable to say which one the output came from. Drop one.', 'CE_DEFORM_DEPTH_RADIUS_CONFLICT',
    );
  }
  if (fromDepth && depth === null) {
    throw new CompileError(
      `${where}: transform ${kind} says "depth": true and this attachment has no depth map. The map is named on ` +
        'an authored attachment or its contour/grid generator, as `"depth": { "image": …, "near": …, "zScale": … }`, because it describes ' +
        'the art rather than this key. Name it there, or give this key a radius.', 'CE_DEFORM_DEPTH_MAP_REQUIRED',
    );
  }
  if (fromDepth && depth !== null && depth.length !== count) {
    // Unreachable while the sampler walks the same vertex list the mesh
    // emitted; stated because a silent mismatch here would turn into a turn
    // evaluated against another vertex's depth.
    throw new CompileError(
      `${where}: transform ${kind} has ${depth.length} sampled depths for ${count} vertices`, 'CE_DEFORM_DEPTH_SAMPLE_COUNT',
    );
  }
  const radius = fromDepth ? 0 : num(radiusValue, 'radius');
  if (!fromDepth && radius <= 0) {
    throw new CompileError(`${where}: transform ${kind} has radius ${radius}; it is the radius of the cylinder the part is painted on, so a positive number`, 'CE_DEFORM_RADIUS_POSITIVE');
  }
  if (fromDepth && depth !== null) checkSamples(depth, 'depth');
  const narrowing = optionalBoolean(statedField(t, 'narrowing'), 'narrowing') !== false;
  return projectTurn(
    samples, kind, degrees, about, narrowing, radius, fromDepth ? depth : null,
    (v, position, excess) => {
      throw new CompileError(
        `${where}: transform ${kind} has radius ${radius}, and vertex ${v} sits at ${kind === 'yaw' ? 'x' : 'y'}=` +
          `${position}, which is ${round(excess)} past it (about=${about ?? 0}). The cylinder has no ` +
          'surface there, so its depth would be 0 and the projection would be a different model at that vertex. ' +
          'Raise the radius to where the part actually sits, or move the vertex.', 'CE_DEFORM_VERTEX_OUTSIDE_CYLINDER',
      );
    },
  );
}

export function affine(fields: Fields, samples: Samples, scaleValue: unknown, origin: unknown): ModelReading {
  const { CompileError, where, pair } = fields;
  const { round } = samples;
  const scale = pair(scaleValue, 'scale');
  const about = origin === undefined ? undefined : pair(origin, 'about');
  const det = scale[0] * scale[1];
  if (det <= 0) {
    throw new CompileError(
      `${where}: transform affine has scale [${scale[0]}, ${scale[1]}], whose determinant is ${round(det)}. ` +
        'At or below zero the map mirrors or collapses the geometry and EVERY triangle reverses its winding, ' +
        'which is the fold A39_DEFORM_KEEPS_TRIANGLE_WINDING refuses. A positive determinant is what makes this ' +
        'kind incapable of folding a mesh.', 'CE_DEFORM_AFFINE_DETERMINANT',
    );
  }
  return sampleAffine(samples, scale, about, det);
}

export function wave(
  fields: Fields, samples: Samples, amplitudeValue: unknown, wavelengthValue: unknown,
  phaseValue: unknown, read: unknown, displace: unknown,
): ModelReading {
  const { CompileError, where, num, axes } = fields;
  const amplitude = num(amplitudeValue, 'amplitude');
  const wavelength = num(wavelengthValue, 'wavelength');
  const phase = phaseValue === undefined ? 0 : num(phaseValue, 'phase');
  if (wavelength === 0) {
    throw new CompileError(`${where}: transform wave has wavelength 0; one period cannot be zero long`, 'CE_DEFORM_WAVELENGTH_ZERO');
  }
  const [along, axis] = axes(read, displace, 'wave');
  return sampleWave(samples, along, axis, amplitude, wavelength, phase);
}

export function bend(
  fields: Fields, samples: Samples, amountValue: unknown, start: unknown, end: unknown,
  powerValue: unknown, read: unknown, displace: unknown,
): ModelReading {
  const { CompileError, where, num, axes } = fields;
  const amount = num(amountValue, 'amount');
  const from = num(start, 'from');
  const to = num(end, 'to');
  const power = powerValue === undefined ? 2 : num(powerValue, 'power');
  if (!Number.isInteger(power) || power < 1) {
    throw new CompileError(
      `${where}: transform bend has power ${power}; it is a whole number ≥ 1 (1 is an affine shear, 2 a cantilever ` +
        'that is flat at "from"). A fractional power is not evaluated because it has no value on the side of "from" ' +
        'the part does not reach.', 'CE_DEFORM_BEND_POWER_WHOLE',
    );
  }
  if (to === from) {
    throw new CompileError(`${where}: transform bend has from ${from} and to ${to}; they are the two ends of the bend, so they differ`, 'CE_DEFORM_BEND_ENDS_EQUAL');
  }
  const [along, axis] = axes(read, displace, 'bend');
  fields.checkSpan(from, to, 'bend.to − bend.from');
  return sampleBend(samples, along, axis, amount, from, to, power);
}
