import { round6 } from './weighted-turn-probes.ts';

// ---------------------------------------------------------------------------
// the blended quad: a model over a mesh that TWO bones share (issue #389)
// ---------------------------------------------------------------------------
//
// ⭐ Both bones have to be in DIFFERENT poses or the whole case is vacuous.
// `TIMELINE_RIG`'s `bound` is weighted across `thigh` and `shin`, and both sit
// at rotation 0 — so every bone inverse there is the identity, world equals bind
// everywhere, and a build that forgot the inverse entirely would measure
// perfect. `armB` is turned 60° off `armA` for exactly that reason, and the
// difference it makes is what DT10's second mutant is.
//
// The quad's corners are stated in setup WORLD, and each bone's bind pairs are
// derived from them by that bone's own inverse — the fixture's arithmetic, not
// the compiler's, and `block.png`'s own 12x8 so the attachment is honest about
// its size.
// 47° and not a round number: at 60° the chord `|rot θ · D − D|` is exactly
// `|D|`, which makes DT11's two mutants print the SAME worst error on the same
// vertex — two distinct mistakes reading as one channel, which is the failure
// this repository has walked into four times. 47° separates them.
const BLEND_B_DEGREES = 47;

const BLEND_B_ORIGIN: [number, number] = [40, 0];

/** The quad's setup world corners, wound the way `flat`'s are. */
const BLEND_WORLD: Array<[number, number]> = [
  [0, 0],
  [12, 0],
  [12, 8],
  [0, 8],
];

/** How much of each corner `armB` carries; `armA` carries the rest. */
const BLEND_B_SHARE = [0, 0.25, 0.75, 1];

/** A world point in `armB`'s bind space, by this file's own arithmetic. */
function blendBindB(wx: number, wy: number): [number, number] {
  const rad = (BLEND_B_DEGREES * Math.PI) / 180;
  const px = wx - BLEND_B_ORIGIN[0];
  const py = wy - BLEND_B_ORIGIN[1];
  return [round6(px * Math.cos(rad) + py * Math.sin(rad)), round6(-px * Math.sin(rad) + py * Math.cos(rad))];
}

/**
 * The blended-quad rig spec.
 *
 * `shortAt` names a vertex whose weights are made to sum to 0.9 instead of 1 —
 * the one case issue #389 leaves refused, because `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D·Σwᵢ`
 * is the whole identity and that sum is what it cancels against.
 */
function blendRig(shortAt: number | null = null): Record<string, unknown> {
  return {
    bones: [
      { name: 'root' },
      { name: 'armA', parent: 'root', x: 0, y: 0 },
      { name: 'armB', parent: 'root', x: BLEND_B_ORIGIN[0], y: BLEND_B_ORIGIN[1], rotation: BLEND_B_DEGREES },
    ],
    slots: [{ name: 'band', bone: 'armA', attachment: 'band' }],
    skins: {
      default: {
        band: {
          band: {
            type: 'mesh',
            image: 'block.png',
            path: 'block',
            uvs: [0, 0, 1, 0, 1, 1, 0, 1],
            triangles: [0, 1, 2, 0, 2, 3],
            weights: BLEND_WORLD.map(([wx, wy], v) => {
              const b = BLEND_B_SHARE[v];
              const a = (v === shortAt ? 0.9 : 1) - b;
              const influences: Array<Record<string, unknown>> = [];
              if (a > 0) influences.push({ bone: 'armA', x: wx, y: wy, weight: round6(a) });
              if (b > 0) influences.push({ bone: 'armB', x: blendBindB(wx, wy)[0], y: blendBindB(wx, wy)[1], weight: round6(b) });
              return influences;
            }),
            hull: 4,
            width: 12,
            height: 8,
          },
        },
      },
    },
  };
}

export { BLEND_B_SHARE, BLEND_WORLD, blendRig };
