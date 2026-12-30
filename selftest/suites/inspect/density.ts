import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DENSITY_RAMP, type InspectLegend } from '../../../src/inspect.ts';
import { BACKGROUND } from '../../../src/render.ts';
import { Plate } from '../../../tools/plate.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { INSPECT_MESH_PROBE, meshPixel, inkSet } from './mesh.ts';

// ---------------------------------------------------------------------------
// inspect — density (issue #1371)
// ---------------------------------------------------------------------------

/**
 * The density probe's chosen numbers, world units, in the inspect probe box
 * (every whole coordinate on a pixel centre). Two meshes whose ratio is known
 * by construction: `p`, a 20 × 20 square fanned into 8 triangles about its
 * centre (area 400), and `q`, one triangle of base 40 and height 25 (area 500,
 * its bounding box 1000 — so the box is not the area). The figure is 9
 * triangles over 900, so `p` is 2× the figure and `q` 0.2×. `p`'s top row is
 * weighted half to `p` and half to `q` (two bones, both at the origin, so
 * local is world); `q` is unweighted on `q` (one bone).
 */
const INSPECT_DENSITY_PROBE = {
  /** `p`'s side, its lower-left corner at the origin. */
  side: 20,
  /** `q`'s three corners: a right angle at the first, base along y = −20. */
  q: [[30, -20], [70, -20], [30, 5]] as Array<[number, number]>,
  /** A world point inside each part, clear of every edge, and one outside both. */
  insideP: [13, 7] as [number, number],
  insideQ: [40, -12] as [number, number],
  outside: [50, 30] as [number, number],
} as const;

/** `p`'s vertices, hull first (the eight around the edge, counter-clockwise from the origin), then the centre. */
function densityProbeSquare(): Array<[number, number]> {
  const h = INSPECT_DENSITY_PROBE.side / 2;
  const s = INSPECT_DENSITY_PROBE.side;
  return [[0, 0], [h, 0], [s, 0], [s, h], [s, s], [h, s], [0, s], [0, h], [h, h]];
}

/** The density probe — with `flat`, a third slot whose bone is scaled to 0 on x, so its posed area is 0. */
export function writeInspectDensityProbe(flat = false): { outDir: string; work: string; built: string[] } {
  const square = densityProbeSquare();
  const s = INSPECT_DENSITY_PROBE.side;
  const centre = square.length - 1;
  const fan = Array.from({ length: centre }, (_, i) => [centre, i, (i + 1) % centre]).flat();
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'p', parent: 'root' },
      { name: 'q', parent: 'root' },
      ...(flat ? [{ name: 'z', parent: 'root', x: 60, y: 30, scaleX: 0 }] : []),
    ],
    slots: [
      { name: 'p', bone: 'p', attachment: 'p' },
      { name: 'q', bone: 'q', attachment: 'q' },
      ...(flat ? [{ name: 'flat', bone: 'z', attachment: 'flat' }] : []),
    ],
    skins: {
      default: {
        p: {
          p: {
            type: 'mesh',
            image: 'block.png',
            uvs: square.flatMap(([x, y]) => [x / s, 1 - y / s]),
            triangles: fan,
            hull: centre,
            weights: square.map(([x, y]) => (y === s ? [{ bone: 'p', x, y, weight: 0.5 }, { bone: 'q', x, y, weight: 0.5 }] : [{ bone: 'p', x, y, weight: 1 }])),
          },
        },
        q: { q: { type: 'mesh', image: 'block.png', uvs: [0, 1, 1, 1, 0, 0], triangles: [0, 1, 2], hull: 3, vertices: INSPECT_DENSITY_PROBE.q.flat() } },
        ...(flat ? { flat: { flat: { image: 'marker.png' } } } : {}),
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { still: { duration: 1, loop: false, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] } } }, null, 2)}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the density probe${flat ? ' with a flat slot' : ''} did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/**
 * How far a posed area or a ratio may sit from the probe's number, relative to
 * it. Not slack in the measurement: the posers carry float noise in a posed
 * vertex (IN01 holds an origin to 1e-5 world units), and on these probes it
 * reads 399.99999999999994 for 400 — fourteen orders below this, and every
 * mutant moves a ratio by more than half of itself.
 */
const DENSITY_NOISE = 1e-9;

/** `got` is not `want`, beyond the posers' float noise — or it is null where a number is required. */
export const offBy = (got: number | null, want: number): boolean => got === null || Math.abs(got - want) > DENSITY_NOISE * Math.abs(want);

/** The ramp's colour at `ratio`, written out from the stated stops: linear in log2(ratio) between the two either side, each channel rounded. */
function densityRampAt(ratio: number): number[] {
  const stops = DENSITY_RAMP;
  if (ratio <= stops[0].ratio) return [...stops[0].rgba];
  if (ratio >= stops[stops.length - 1].ratio) return [...stops[stops.length - 1].rgba];
  const i = stops.findIndex((s, k) => k + 1 < stops.length && ratio >= s.ratio && ratio <= stops[k + 1].ratio);
  const t = (Math.log2(ratio) - Math.log2(stops[i].ratio)) / (Math.log2(stops[i + 1].ratio) - Math.log2(stops[i].ratio));
  return [0, 1, 2, 3].map((c) => Math.round(stops[i].rgba[c] + (stops[i + 1].rgba[c] - stops[i].rgba[c]) * t));
}

/** Each part's area and the figure's, from the probe's numbers by hand. */
export function densityProbeExpected(): { p: number; q: number; figure: number; ratioP: number; ratioQ: number } {
  const [[ax, ay], [bx], [, cy]] = INSPECT_DENSITY_PROBE.q;
  const p = INSPECT_DENSITY_PROBE.side ** 2;
  const q = ((bx - ax) * (cy - ay)) / 2;
  const fanned = densityProbeSquare().length - 1;
  const figure = (fanned + 1) / (p + q);
  return { p, q, figure, ratioP: fanned / p / figure, ratioQ: 1 / q / figure };
}

/**
 * IN41's reading, for `--show density` over the density probe: the figure is 9
 * triangles over 900, `p` reads 2 and `q` 0.2 as the probe's numbers give them,
 * each with its bones, and the picture holds each part's ramp colour — `p`'s on
 * every pixel centred in its square and nowhere else.
 */
export function inspectDensityFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const want = densityProbeExpected();
  const d = legend.tiles[0]?.density;
  if (d === undefined) return ['legend: the tile states no density'];
  if (JSON.stringify(legend.density?.ramp) !== JSON.stringify(DENSITY_RAMP.map((s) => ({ ratio: s.ratio, rgba: [...s.rgba] })))) faults.push('legend: density.ramp is not the stated stops');
  if (d.figure.slots !== 2 || d.figure.triangles !== 9 || offBy(d.figure.area, want.p + want.q)) faults.push(`legend: figure ${JSON.stringify(d.figure)}, required 2 slots, 9 triangles, area ${want.p + want.q}`);
  const rows = new Map(d.slots.map((r) => [r.slot, r]));
  const p = rows.get('p');
  const q = rows.get('q');
  if (d.slots.map((r) => `${r.slot}:${r.order}`).join() !== 'p:0,q:1') faults.push(`legend: rows ${d.slots.map((r) => `${r.slot}:${r.order}`).join()}, required p:0,q:1`);
  if (p === undefined || q === undefined) return [...faults, 'legend: a part has no row'];
  if (p.kind !== 'mesh' || p.vertices !== 9 || p.triangles !== 8 || p.hull !== 8 || offBy(p.area, want.p)) faults.push(`legend: p is ${p.kind} ${p.vertices}v ${p.triangles}t hull ${String(p.hull)} area ${p.area}, required mesh 9v 8t hull 8 area ${want.p}`);
  if (q.triangles !== 1 || offBy(q.area, want.q)) faults.push(`legend: q has ${q.triangles} triangle(s) over ${q.area}, required 1 over ${want.q}`);
  if (offBy(p.ratio, want.ratioP)) faults.push(`legend: p's ratio ${String(p.ratio)}, required ${want.ratioP} (8 / ${want.p} over 9 / ${want.p + want.q})`);
  if (offBy(q.ratio, want.ratioQ)) faults.push(`legend: q's ratio ${String(q.ratio)}, required ${want.ratioQ} (1 / ${want.q} over 9 / ${want.p + want.q})`);
  if (p.boneNames.join() !== 'p,q' || p.bones !== 2) faults.push(`legend: p is weighted to ${p.bones} [${p.boneNames.join(', ')}], required 2 [p, q]`);
  if (q.boneNames.join() !== 'q' || q.bones !== 1) faults.push(`legend: q is weighted to ${q.bones} [${q.boneNames.join(', ')}], required its slot's one bone [q]`);
  const colourP = densityRampAt(want.ratioP);
  const colourQ = densityRampAt(want.ratioQ);
  if (JSON.stringify(p.rgba) !== JSON.stringify(colourP)) faults.push(`legend: p is painted ${JSON.stringify(p.rgba)}, the stops give ${JSON.stringify(colourP)} at ${want.ratioP}`);
  const at = (w: readonly [number, number]): [number, number] => {
    const [x, y] = meshPixel(w[0], w[1]);
    return [Math.floor(x), Math.floor(y)];
  };
  for (const [name, w, rgba] of [['p', INSPECT_DENSITY_PROBE.insideP, colourP], ['q', INSPECT_DENSITY_PROBE.insideQ, colourQ], ['outside both', INSPECT_DENSITY_PROBE.outside, [...BACKGROUND]]] as const) {
    const [x, y] = at(w);
    if (plate.get(x, y).join() !== rgba.join()) faults.push(`picture: (${x}, ${y}), ${name}, is ${plate.get(x, y).join(',')}, required ${rgba.join(',')}`);
  }
  // p's square spans whole world units, so its corners sit on pixel centres and every centre from one to the other is in it.
  const [x0, y1] = at([0, 0]);
  const [x1, y0] = at([INSPECT_DENSITY_PROBE.side, INSPECT_DENSITY_PROBE.side]);
  const ink = inkSet(plate, colourP);
  const box = (x1 - x0 + 1) * (y1 - y0 + 1);
  const outsideBox = [...ink].filter((k) => {
    const [x, y] = k.split(',').map(Number);
    return x < x0 || x > x1 || y < y0 || y > y1;
  });
  if (ink.size !== box || outsideBox.length > 0) faults.push(`picture: ${ink.size} pixels in p's colour, ${outsideBox.length} outside its square; its square holds ${box} pixel centres`);
  return faults;
}

/**
 * IN43's reading over the patch probe: `--overlay-slot strip` lists and paints
 * the strip alone, and its figure — and so the strip's ratio — is the
 * unfiltered run's, over all three slots.
 */
export function inspectDensityFilterFaults(filtered: { plate: Plate; legend: InspectLegend }, all: { plate: Plate; legend: InspectLegend }): string[] {
  const faults: string[] = [];
  const f = filtered.legend.tiles[0]?.density;
  const u = all.legend.tiles[0]?.density;
  if (f === undefined || u === undefined) return ['legend: a run states no density'];
  if (u.figure.slots !== 3) faults.push(`the unfiltered figure is over ${u.figure.slots} slots, the patch probe shows 3`);
  if (JSON.stringify(f.figure) !== JSON.stringify(u.figure)) faults.push(`legend: the filtered figure ${JSON.stringify(f.figure)} is not the unfiltered ${JSON.stringify(u.figure)}`);
  if (f.slots.map((r) => r.slot).join() !== 'strip') faults.push(`legend: rows [${f.slots.map((r) => r.slot).join(', ')}], the filter keeps [strip]`);
  if (JSON.stringify(f.slots[0]) !== JSON.stringify(u.slots.find((r) => r.slot === 'strip'))) faults.push("legend: the filtered strip row is not the unfiltered run's");
  const [tx, ty] = meshPixel(20, INSPECT_MESH_PROBE.tagY);
  const tag = [Math.floor(tx), Math.floor(ty)] as const;
  if (all.plate.get(...tag).join() === BACKGROUND.join()) faults.push('the unfiltered run leaves the tag unpainted, so its absence would prove nothing');
  if (filtered.plate.get(...tag).join() !== BACKGROUND.join()) faults.push(`picture: --overlay-slot strip paints the tag at (${tag[0]}, ${tag[1]})`);
  return faults;
}
