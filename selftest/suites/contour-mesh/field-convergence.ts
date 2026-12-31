import {
  compareTurnFields, DEPTH_TONE_IDENTITY, DepthError, depthStepLevels, foldPrecedes,
  turnCeiling, turnDisplacement, type FieldAgreement,
} from '../../../src/depth.ts';
import { buildGridMesh } from '../../../src/mesh.ts';
import type { Say } from './shared.ts';

export function checkFieldConvergence(say: Say): void {
  // --- the mesh evaluates the same model the pixels do (issue #382 step 3) --
  //
  // The cross-check the issue asks for, as arithmetic rather than as a picture.
  // A consumer that renders a depth sheet in a shader displaces every PIXEL by
  // its own depth; rigc displaces VERTICES and interpolates across triangles.
  // Two evaluations of one model, and the question is whether the second is
  // approaching the first.
  //
  // ⚠️ Both sides read the same sheet through the same sampler, deliberately —
  // DP01–DP03 are what hold the sampler honest, and a comparison whose two
  // sides disagreed about the depth would measure the wrong thing. What differs
  // is the interpolation, which is the whole approximation a mesh IS.
  //
  // ⭐ So the claim is CONVERGENCE, not agreement. It has to be: at a coarse
  // lattice the wrong model reads BETTER than the right one (measured below),
  // so no single reading can tell them apart.
  {
    const D = 128;
    const R = D / 2 - 2;
    // A dome, because a ramp would be reproduced exactly by any lattice and
    // prove nothing: piecewise-linear interpolation is exact on a linear field.
    // A hemisphere is the shape FACE §1's cylinder is a one-dimensional guess at.
    const level = new Uint8Array(D * D);
    const alpha = new Uint8Array(D * D);
    for (let y = 0; y < D; y++) {
      for (let x = 0; x < D; x++) {
        const dx = (x + 0.5 - D / 2) / R;
        const dy = (y + 0.5 - D / 2) / R;
        const r2 = dx * dx + dy * dy;
        if (r2 > 1) continue;
        level[y * D + x] = Math.round(Math.sqrt(1 - r2) * 255);
        alpha[y * D + x] = 255;
      }
    }
    const map = { width: D, height: D, level };
    const zScale = 60;
    const degrees = 18;
    const sizes = [3, 5, 9, 17, 33];
    const good: FieldAgreement[] = [];
    const bad: FieldAgreement[] = [];
    for (const n of sizes) {
      const ticks = Array.from({ length: n }, (_, i) => i / (n - 1));
      const g = buildGridMesh({ size: [D, D], us: ticks, vs: ticks });
      const base = {
        map,
        near: 'white' as const,
        tone: DEPTH_TONE_IDENTITY,
        zScale,
        alpha,
        threshold: 1,
        points: g.points,
        triangles: g.triangles,
        degrees,
        about: D / 2,
      };
      good.push(compareTurnFields(base));
      // The negative control: the SAME lattice at the SAME angle, with z taken
      // from a cylinder of radius R instead of from the sheet. This is the
      // model `yaw` had before #382, evaluated against the surface the art
      // actually has.
      const cylinder = g.points.map(([x]) => {
        const u = x - D / 2;
        const q = R * R - u * u;
        return q > 0 ? Math.sqrt(q) * (zScale / R) : 0;
      });
      bad.push(compareTurnFields({ ...base, vertexDepths: cylinder }));
    }
    const fell = good.every((a, i) => i === 0 || a.mean < good[i - 1].mean);
    const meanDrop = good[0].mean / good[good.length - 1].mean;
    const worstDrop = good[0].worst / good[good.length - 1].worst;
    say(
      'CS01_REFINING_THE_LATTICE_CONVERGES_ON_THE_PER_PIXEL_MODEL',
      fell && meanDrop > 20 && worstDrop > 3 && good[0].skipped === 0,
      `${sizes.map((n, i) => `${n}x${n} mean ${good[i].mean.toFixed(4)}`).join(', ')} — mean falls ${meanDrop.toFixed(1)}x, ` +
        `worst ${good[0].worst.toFixed(2)} -> ${good[good.length - 1].worst.toFixed(2)} (${worstDrop.toFixed(1)}x)`,
      'the worst case converges more slowly than the mean and is expected to: the dome\'s rim has an unbounded depth gradient, so the largest error stays pinned there whatever the lattice does. The mean is the figure that says the mesh is approaching the model',
    );
    const badLast = bad[bad.length - 1];
    const badFirst = bad[0];
    say(
      'CS02_A_MESH_EVALUATING_A_DIFFERENT_MODEL_DOES_NOT_CONVERGE',
      badLast.mean > badFirst.mean / 2 && badLast.mean > good[good.length - 1].mean * 10,
      `cylinder z on the same lattices: ${sizes.map((n, i) => `${n}x${n} ${bad[i].mean.toFixed(4)}`).join(', ')} — ` +
        `settles at ${badLast.mean.toFixed(3)}px while the depth-read mesh reaches ${good[good.length - 1].mean.toFixed(4)}px`,
      'without this, CS01 says only that a fine mesh has small errors — which a fine mesh of the WRONG surface also has, up to a point it never passes',
    );
    say(
      'CS03_AT_A_COARSE_LATTICE_THE_WRONG_MODEL_READS_BETTER_THAN_THE_RIGHT_ONE',
      bad[0].mean < good[0].mean,
      `3x3: cylinder ${bad[0].mean.toFixed(3)}px vs depth ${good[0].mean.toFixed(3)}px — the wrong surface wins by ` +
        `${(good[0].mean - bad[0].mean).toFixed(3)}px, and only refinement separates them`,
      'this is why the claim above is convergence and not agreement: one reading at one density cannot tell the two models apart, and would have picked the wrong one here',
    );
  }

  // A sparse shift used to poison the mean while leaving the worst error
  // at zero. Check the offending value as well as the refusal family.
  const points = [[0, 0], [2, 0], [0, 2]] as const;
  const triangles = [0, 1, 2];
  const field = {
    map: { width: 1, height: 1, level: Uint8Array.of(0) },
    near: 'white' as const, tone: DEPTH_TONE_IDENTITY, zScale: 1,
    alpha: Uint8Array.of(255), threshold: 1, points, triangles, degrees: 30,
  };
  const sparse = new Array<number>(3);
  sparse[0] = 0;
  sparse[2] = 2;
  const max = Number.MAX_VALUE;
  const limit = { degrees: 45, triangle: 1 };
  const refusals: Array<[RegExp, () => unknown]> = [
    [/degrees is NaN.*finite/, () => compareTurnFields({ ...field, degrees: NaN })],
    [/alpha has 0.*one byte per pixel/, () => compareTurnFields({ ...field, alpha: new Uint8Array(0) })],
    [/map has 0.*one byte per pixel/, () => compareTurnFields({ ...field, map: { ...field.map, level: new Uint8Array(0) } })],
    [/vertex 1 depth is undefined.*finite/, () => compareTurnFields({ ...field, vertexDepths: sparse })],
    [/vertex 1 depth is Infinity.*finite/, () => turnCeiling(points, [0, Infinity, 1], triangles)],
    [/triangle 0 index 1 is undefined/, () => turnCeiling(points, [0, 1, 2], sparse)],
    [/triangle 0 yaw area is Infinity/, () => turnCeiling(points, [0, max, 0], triangles)],
    [/fold a degrees is -1/, () => foldPrecedes({ ...limit, degrees: -1 }, limit)],
    [/fold b degrees is NaN/, () => foldPrecedes(limit, { ...limit, degrees: NaN })],
    [/depthStep is -1/, () => depthStepLevels(-1, 1)],
    [/"zScale" is 0/, () => depthStepLevels(1, 0)],
    [/turn radians is Infinity/, () => turnDisplacement(1, 1, Infinity)],
    [/turn displacement is -Infinity/, () => turnDisplacement(max, 1, Math.PI)],
  ];
  const faults: string[] = [];
  for (const [pattern, run] of refusals) {
    try {
      run();
      faults.push(`accepted ${pattern}`);
    } catch (err) {
      if (!(err instanceof DepthError) || !pattern.test(err.message)) faults.push(`${pattern} got ${String(err)}`);
    }
  }
  say(
    'CS04_INVALID_TURN_INPUTS_AND_OVERFLOW_ARE_REFUSED_BY_NAME',
    faults.length === 0,
    faults.length ? faults.join('; ') : `${refusals.length} named depth refusals`,
    'a missing vertex or non-finite measurement cannot establish agreement or pick a limiting triangle',
  );
  const empty = compareTurnFields({ ...field, points: [], triangles: [] });
  const levels = depthStepLevels(max, max);
  const flat = turnCeiling(points, [0, 1e-20, 0], triangles).yaw.positive;
  const steep = turnCeiling(points, [0, 1e20, 0], triangles).yaw.positive;
  const endpoints = flat?.degrees === 90 && steep?.degrees === 0 && foldPrecedes(steep, flat);
  say(
    'CS05_EMPTY_COVERAGE_AND_REPRESENTABLE_EXTREME_STEPS_KEEP_THEIR_MEANING',
    endpoints && empty.samples === 0 && empty.skipped === 1 && levels === 255 && depthStepLevels(0, 1) === 0,
    `${empty.samples} samples, ${empty.skipped} skipped, full range spans ${levels} levels, reported grid endpoints ${steep?.degrees} and ${flat?.degrees}`,
    'an uncovered pixel still counts as skipped and a full step spans the encoding even if its product with 255 overflows',
  );
}
