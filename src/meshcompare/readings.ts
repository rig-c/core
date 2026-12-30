import { areaBand, stretchSingularValues, triangleAreas } from '../areaband.ts';
import type { Carrier } from '../meshcarriers.ts';
import type { WorstSample } from '../meshquality.ts';
import { hypot2 } from '../numeric.ts';
import type { MeshOf } from './build.ts';
import type { ComparePlant } from './contract.ts';
import type { Reading } from './rows.ts';
import { carried, type Sample } from './samples.ts';
import type { Planned, Posed } from './walk.ts';

interface FrameInputs {
  mesh: MeshOf;
  frames: readonly Planned[];
  /** Position in skeleton order, shared by both posed builds. */
  attachmentIndex: number;
  posed: Posed;
  refPosed: Posed;
  samples: readonly Sample[];
  candCarrier: readonly (Carrier | null)[];
  refCarrier: readonly (Carrier | null)[];
  inRegion: readonly boolean[][];
  mayFold: boolean;
  track: boolean;
  plant: ComparePlant | null;
}

/** Per-frame extrema and the optional selection tables for a single attachment in walk order. */
export function readFrames(input: FrameInputs) {
  const { mesh, frames, attachmentIndex: k, posed, refPosed, samples, candCarrier, refCarrier, inRegion, mayFold, track, plant } = input;
  const both = samples.map((_s, j) => refCarrier[j] !== null && candCarrier[j] !== null);
  const uncarried = {
    reference: samples.filter((_s, j) => refCarrier[j] === null).map((s) => s.uv),
    candidate: samples.filter((_s, j) => candCarrier[j] === null).map((s) => s.uv),
  };
  const notDrawn: string[] = [];
  const local: Reading[] = [];
  const localByRegion: Reading[][] = inRegion.map(() => []);
  const stretch: Reading[] = [];
  const squash: Reading[] = [];
  const inversion: Reading[] = [];
  const folds: Array<{ triangle: number; frame: string }> = [];
  // Issue #1315: each sample's worst distance over every frame and the frame of it (first in walk order); each
  // triangle's worst reading of each row over the selection frames. Bookkeeping over values computed below anyway.
  const nTri = mesh.triangles.length / 3;
  const sampleWorst = new Float64Array(track ? samples.length : 0).fill(-1);
  const sampleFrame = new Int32Array(track ? samples.length : 0).fill(-1);
  const triLocal = new Float64Array(track ? nTri : 0).fill(-1);
  const triHi = new Float64Array(track ? nTri : 0).fill(-Infinity);
  const triLo = new Float64Array(track ? nTri : 0).fill(Infinity);
  const triStretchRead = new Uint8Array(track ? nTri : 0);
  const triReversed = new Int32Array(track ? nTri : 0);
  const triInversionRead = new Uint8Array(track ? nTri : 0);
  const setupWorld = posed.setup[k];
  const setupAreas = setupWorld === null ? [] : triangleAreas(setupWorld, mesh.triangles);
  const setupBand = setupWorld === null ? 0 : areaBand(setupAreas, setupWorld);
  const degenerateAtSetup = setupAreas.filter((x) => Math.abs(x) <= setupBand).length;
  frames.forEach((f, fi) => {
    const cw = posed.frames[fi][k];
    const rw = refPosed.frames[fi][k];
    if (cw === null || rw === null) {
      notDrawn.push(f.ref.id);
      return;
    }
    const selected = track && (f.ref.role === 'selection' || plant === 'over-bound-table-every-frame');
    // Local deformation: the carried points, sample by sample.
    let worst = -1;
    let worstAt = -1;
    const regionWorst = inRegion.map(() => ({ d: -1, j: -1 }));
    for (let j = 0; j < samples.length; j++) {
      if (!both[j]) continue;
      const p = carried(refCarrier[j]!, rw);
      const q = carried(candCarrier[j]!, cw);
      const d = hypot2(q[0] - p[0], q[1] - p[1]);
      if (d > worst) {
        worst = d;
        worstAt = j;
      }
      if (track) {
        if (d > sampleWorst[j]) {
          sampleWorst[j] = d;
          sampleFrame[j] = fi;
        }
        if (selected) {
          const t = candCarrier[j]!.triangle;
          if (d > triLocal[t]) triLocal[t] = d;
        }
      }
      for (let r = 0; r < inRegion.length; r++) {
        if (inRegion[r][j] && d > regionWorst[r].d) regionWorst[r] = { d, j };
      }
    }
    const atOf = (j: number): WorstSample['at'] => {
      const s = samples[j];
      return s.pixel !== null ? { pixel: s.pixel, uv: s.uv } : { vertex: s.vertex ?? undefined, uv: s.uv };
    };
    if (worstAt >= 0) local.push({ frame: fi, value: worst, at: atOf(worstAt) });
    regionWorst.forEach((rw2, r) => {
      if (rw2.j >= 0) localByRegion[r].push({ frame: fi, value: rw2.d, at: atOf(rw2.j) });
    });
    // Stretch, squash and reversal: each triangle's map from its setup world triangle to this frame's, A39's band.
    if (setupWorld === null) return;
    const after = triangleAreas(cw, mesh.triangles);
    const band = areaBand(setupAreas, setupWorld, cw);
    let hi: Reading | null = null;
    let lo: Reading | null = null;
    let reversed = 0;
    let hasSetupSign = false;
    let firstReversed = -1;
    for (let t = 0; t < setupAreas.length; t++) {
      if (Math.abs(setupAreas[t]) <= band) continue;
      hasSetupSign = true;
      const sv = stretchSingularValues(setupWorld, cw, mesh.triangles, t);
      if (sv !== null) {
        if (hi === null || sv.max > hi.value) hi = { frame: fi, value: sv.max, at: { triangle: t } };
        if (lo === null || sv.min < lo.value) lo = { frame: fi, value: sv.min, at: { triangle: t } };
        if (selected) {
          triStretchRead[t] = 1;
          if (sv.max > triHi[t]) triHi[t] = sv.max;
          if (sv.min < triLo[t]) triLo[t] = sv.min;
        }
      }
      if (selected) triInversionRead[t] = 1;
      if (Math.abs(after[t]) <= band) continue;
      if (Math.sign(setupAreas[t]) !== Math.sign(after[t])) {
        if (selected) triReversed[t]++;
        reversed++;
        if (firstReversed === -1) firstReversed = t;
        if (mayFold) folds.push({ triangle: t, frame: f.ref.id });
      }
    }
    if (hi !== null) stretch.push(hi);
    if (lo !== null) squash.push(lo);
    // A posed collapse counts as zero reversals. With no setup sign at all there was no comparison.
    if (hasSetupSign) inversion.push({ frame: fi, value: reversed, at: firstReversed === -1 ? {} : { triangle: firstReversed } });
  });
  return {
    uncarried, notDrawn, local, localByRegion, stretch, squash, inversion, folds, setupWorld, degenerateAtSetup,
    nTri, sampleWorst, sampleFrame, triLocal, triHi, triLo, triStretchRead, triReversed, triInversionRead,
  };
}
