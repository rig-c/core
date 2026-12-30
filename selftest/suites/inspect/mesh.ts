import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  INSPECT_COLOURS,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  WEIGHT_RAMP,
  inspectCandidate,
} from '../../../src/inspect.ts';
import { loadCandidate } from '../../../src/render_shared.ts';
import { BACKGROUND } from '../../../src/render.ts';
import { drawText as drawGlyphs } from '../../../tools/font5x7.ts';
import { Plate } from '../../../tools/plate.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { inspectProbePixel } from './probe.ts';

// ---------------------------------------------------------------------------
// inspect, cut 2 — what a bone moves, two builds, and labels that read (issue #1357)
// ---------------------------------------------------------------------------

/**
 * The mesh probe's chosen numbers. The box and scale are the cut-1 probe's
 * (scale 2, a box corner at −20.25), so every whole world coordinate lands on a
 * pixel CENTRE: a vertex's pixel is its floor with half a pixel either way, and
 * a heat pixel whose centre IS a vertex reads that vertex's weight exactly.
 */
export const INSPECT_MESH_PROBE = {
  /** The strip's six vertices in world units, hull order; `a` sits at the origin and `b` at (20, 0), so these are `a`-local too. */
  strip: [[0, -5], [20, -5], [40, -5], [40, 5], [20, 5], [0, 5]] as Array<[number, number]>,
  /** Bone `a`'s weight at each vertex; `b` takes the rest. */
  weightA: [1, 0.5, 0, 0, 0.5, 1],
  triangles: [0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4],
  /** The triangle edges that are not hull edges: inside the strip, never on its outline. */
  interior: [[1, 5], [1, 4], [2, 4]] as Array<[number, number]>,
  /** `tag` is a region on `b`, lifted clear of the strip. */
  tagY: 15,
  /** Three bones at one origin — `knot` and its two identity children — and `near` 3 units (6 px) right of them, on one row. */
  knot: { x: -10, y: 30 },
  near: { x: -7, y: 30 },
  /** A bone no attachment weights; the moved copy lowers it this far. */
  idle: { x: 60, y: 30, movedY: 20 },
  /**
   * The slot-filter probe's third slot (issue #1363): a mesh on `b`, drawn after
   * the others, crossing the strip as the slots stacked at a seam do. World
   * units; `b` sits at (20, 0) unrotated, so `b`-local is x − 20. Its x span
   * keeps it off every strip vertex, so a strip vertex pixel is the strip's alone.
   */
  patch: [[30, -12], [36, -12], [36, 12], [30, 12]] as Array<[number, number]>,
} as const;

export const INSPECT_MESH_BONES = ['root', 'a', 'b', 'knot', 'knot_a', 'knot_b', 'near', 'idle'];

/** The mesh probe, and its copy with `idle` lowered — the one change a compare of the two may show. */
export function writeInspectMeshProbe(idleY: number, withPatch = false): { outDir: string; work: string; built: string[] } {
  const { strip, weightA, triangles, tagY, knot, near, idle, patch } = INSPECT_MESH_PROBE;
  const dirs = writeProbeRig({
    bones: [
      { name: 'root' },
      { name: 'a', parent: 'root', x: 0, y: 0, length: 20 },
      { name: 'b', parent: 'a', x: 20, y: 0, length: 20 },
      { name: 'knot', parent: 'root', x: knot.x, y: knot.y },
      { name: 'knot_a', parent: 'knot' },
      { name: 'knot_b', parent: 'knot' },
      { name: 'near', parent: 'root', x: near.x, y: near.y },
      { name: 'idle', parent: 'root', x: idle.x, y: idleY },
    ],
    slots: [
      { name: 'strip', bone: 'a', attachment: 'strip' },
      { name: 'tag', bone: 'b', attachment: 'tag' },
      ...(withPatch ? [{ name: 'patch', bone: 'b', attachment: 'patch' }] : []),
    ],
    skins: {
      default: {
        strip: {
          strip: {
            type: 'mesh',
            image: 'block.png',
            uvs: [0, 1, 0.5, 1, 1, 1, 1, 0, 0.5, 0, 0, 0],
            triangles,
            hull: strip.length,
            weights: strip.map(([x, y], i) =>
              [
                ...(weightA[i] > 0 ? [{ bone: 'a', x, y, weight: weightA[i] }] : []),
                ...(weightA[i] < 1 ? [{ bone: 'b', x: x - 20, y, weight: 1 - weightA[i] }] : []),
              ],
            ),
          },
        },
        tag: { tag: { image: 'marker.png', y: tagY } },
        ...(withPatch
          ? {
              patch: {
                patch: {
                  type: 'mesh',
                  image: 'block.png',
                  uvs: [0, 1, 1, 1, 1, 0, 0, 0],
                  triangles: [0, 1, 2, 0, 2, 3],
                  hull: patch.length,
                  weights: patch.map(([x, y]) => [{ bone: 'b', x: x - 20, y, weight: 1 }]),
                },
              },
            }
          : {}),
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      animations: { swap: { duration: 1, loop: false, drawOrder: [{ t: 0.5, offsets: [{ slot: 'strip', offset: 1 }] }, { t: 1 }], tracks: [] } },
    }, null, 2)}\n`,
  );
  const built: string[] = [];
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  if (build.status !== 0) built.push(`the mesh probe (idle at y ${idleY}${withPatch ? ', with the patch' : ''}) did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`);
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/** A build's view in this process, through the loading `cmdInspect` does — with a second build beside it when `compareDir` is named. */
export function inspectView2(dir: string, request: InspectRequest, plant: InspectPlant = {}, compareDir?: string): ReturnType<typeof inspectCandidate> {
  const load = (d: string): { candidate: ReturnType<typeof loadCandidate>; texts: { skeletonText: string; modelText: string | undefined } } => {
    const skeletonPath = join(d, 'skeleton.json');
    const atlasPath = join(d, 'skeleton.atlas');
    const skeletonText = readFileSync(skeletonPath, 'utf8');
    const candidate = loadCandidate(
      { skeletonText, atlasText: readFileSync(atlasPath, 'utf8'), atlasDir: d, label: skeletonPath },
      { skeleton: skeletonPath, atlas: atlasPath },
      undefined,
    );
    const modelPath = join(d, 'skeleton.model.json');
    return { candidate, texts: { skeletonText, modelText: existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : undefined } };
  };
  const a = load(dir);
  return inspectCandidate(a.candidate, a.texts, request, plant, compareDir === undefined ? undefined : load(compareDir));
}

/** The probe box's pixel for a world point — the transform written out, as `inspectProbePixel`. */
export const meshPixel = (wx: number, wy: number): [number, number] => inspectProbePixel(wx, wy);

/** How many pixels `text` lights in the 5x7 font — counted by drawing it, so a label's ink is known before it is read. */
export function glyphInk(text: string): number {
  let n = 0;
  drawGlyphs(text, 0, 0, 1, () => {
    n++;
  });
  return n;
}

/** A text's width in the 5x7 font: five columns a glyph and one between. */
const textWidthOf = (text: string): number => text.length * 6 - 1;

/** Pixels of one exact colour inside a box of the picture. */
export function inkIn(plate: Plate, box: { x: number; y: number; width: number; height: number }, rgba: readonly number[]): number {
  let n = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      if (x < 0 || y < 0 || x >= plate.width || y >= plate.height) continue;
      if (plate.get(x, y).join() === rgba.join()) n++;
    }
  }
  return n;
}

/** IN16's reading: the strip's legend entry is the spec's mesh, and every vertex and edge midpoint of it is drawn in the mesh colour; the region is not. */
export function inspectMeshFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { strip, triangles, tagY } = INSPECT_MESH_PROBE;
  const entry = legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip');
  if (entry === undefined) return ['legend: no meshes[] entry for slot "strip"'];
  if (entry.kind !== 'mesh' || entry.vertexCount !== strip.length || entry.triangleCount !== triangles.length / 3 || entry.hull !== strip.length) {
    faults.push(`legend: strip is ${entry.kind} with ${entry.vertexCount} vertices, ${entry.triangleCount} triangles, hull ${entry.hull}; the spec states a mesh of ${strip.length}, ${triangles.length / 3}, hull ${strip.length}`);
  }
  if (entry.edges.length !== 9) faults.push(`legend: strip has ${entry.edges.length} edges, its four triangles have 9`);
  const mesh = INSPECT_COLOURS.mesh.rgba;
  strip.forEach(([wx, wy], v) => {
    const [px, py] = meshPixel(wx, wy);
    if (Math.abs(entry.world[2 * v] - wx) > 1e-4 || Math.abs(entry.world[2 * v + 1] - wy) > 1e-4) faults.push(`legend: strip vertex ${v} at world (${entry.world[2 * v]}, ${entry.world[2 * v + 1]}), the spec puts it at (${wx}, ${wy})`);
    if (Math.abs(entry.pixel[2 * v] - px) > 1e-3 || Math.abs(entry.pixel[2 * v + 1] - py) > 1e-3) faults.push(`legend: strip vertex ${v} at pixel (${entry.pixel[2 * v]}, ${entry.pixel[2 * v + 1]}), the probe box puts it at (${px}, ${py})`);
    const got = plate.get(Math.floor(px), Math.floor(py));
    if (got.join() !== mesh.join()) faults.push(`picture: strip vertex ${v}'s pixel (${Math.floor(px)}, ${Math.floor(py)}) is ${got.join(',')}, not the mesh colour ${mesh.join(',')}`);
  });
  for (const [p, q] of entry.edges) {
    const [ax, ay] = meshPixel(...strip[p]);
    const [bx, by] = meshPixel(...strip[q]);
    const box = { x: Math.floor((ax + bx) / 2) - 1, y: Math.floor((ay + by) / 2) - 1, width: 3, height: 3 };
    if (inkIn(plate, box, mesh) === 0) faults.push(`picture: no mesh colour within a pixel of edge ${p}-${q}'s midpoint (${box.x + 1}, ${box.y + 1})`);
  }
  const [tx, ty] = meshPixel(20, tagY);
  if (inkIn(plate, { x: Math.floor(tx) - 1, y: Math.floor(ty) - 1, width: 3, height: 3 }, mesh) !== 0) faults.push('picture: mesh colour at the centre of the region "tag" — a region is not a mesh');
  return faults;
}

/** IN17's reading: the hull's six edges in the hull colour, the three inside edges in the mesh colour and not the hull's. */
export function inspectHullFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { strip, interior } = INSPECT_MESH_PROBE;
  if (legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip')?.hull !== strip.length) faults.push(`legend: strip's hull is not ${strip.length}`);
  const near = (p: number, q: number): { x: number; y: number; width: number; height: number } => {
    const [ax, ay] = meshPixel(...strip[p]);
    const [bx, by] = meshPixel(...strip[q]);
    return { x: Math.floor((ax + bx) / 2) - 1, y: Math.floor((ay + by) / 2) - 1, width: 3, height: 3 };
  };
  for (let i = 0; i < strip.length; i++) {
    if (inkIn(plate, near(i, (i + 1) % strip.length), INSPECT_COLOURS.hull.rgba) === 0) faults.push(`picture: hull edge ${i}-${(i + 1) % strip.length} has no hull colour at its midpoint`);
  }
  for (const [p, q] of interior) {
    if (inkIn(plate, near(p, q), INSPECT_COLOURS.hull.rgba) !== 0) faults.push(`picture: inside edge ${p}-${q} is drawn in the hull colour — it is not on the hull`);
    if (inkIn(plate, near(p, q), INSPECT_COLOURS.mesh.rgba) === 0) faults.push(`picture: inside edge ${p}-${q} has no mesh colour at its midpoint`);
  }
  return faults;
}

/** The ramp at `w` from the stops the module states, interpolated here: each channel rounded. */
function rampAt(w: number): number[] {
  for (let i = 0; i + 1 < WEIGHT_RAMP.length; i++) {
    const lo = WEIGHT_RAMP[i];
    const hi = WEIGHT_RAMP[i + 1];
    if (w <= hi.weight) return lo.rgba.map((c, k) => Math.round(c + ((hi.rgba[k] - c) * (w - lo.weight)) / (hi.weight - lo.weight)));
  }
  return [...WEIGHT_RAMP[WEIGHT_RAMP.length - 1].rgba];
}

/** IN18's reading, for `weights:a`: the legend's weights are the spec's, and the heat at each vertex's pixel is the ramp at its weight — a weight of 0 unpainted. */
export function inspectWeightFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const { strip, weightA, tagY } = INSPECT_MESH_PROBE;
  if (legend.weights?.bone !== 'a') faults.push(`legend: weights.bone is ${JSON.stringify(legend.weights?.bone)}, the request named "a"`);
  const entry = legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip');
  if (entry?.weights === undefined) return [...faults, 'legend: strip states no weights'];
  if (JSON.stringify(entry.weights) !== JSON.stringify(weightA)) faults.push(`legend: strip's weights for "a" are [${entry.weights.join(', ')}], the spec states [${weightA.join(', ')}]`);
  const tag = legend.tiles[0]?.meshes?.find((m) => m.slot === 'tag');
  if (tag?.weights?.join() !== '0,0,0,0') faults.push(`legend: region "tag" on bone b states weights [${tag?.weights?.join(', ')}] for "a", required [0, 0, 0, 0]`);
  strip.forEach(([wx, wy], v) => {
    const [px, py] = meshPixel(wx, wy);
    const want = weightA[v] === 0 ? [...BACKGROUND] : rampAt(weightA[v]);
    const got = plate.get(Math.floor(px), Math.floor(py));
    if (got.join() !== want.join()) faults.push(`picture: vertex ${v} (weight ${weightA[v]}) is ${got.join(',')} at (${Math.floor(px)}, ${Math.floor(py)}), the ramp at its weight is ${want.join(',')}`);
  });
  // A quarter of the way along the bottom edge from vertex 0 (weight 1) to vertex 1 (0.5): a pixel centre on the edge,
  // so its weight is 0.875 — a point whose ramp channels (223.75, 66.25, 15) sit clear of a rounding tie, so the float
  // noise of a posed vertex cannot flip one.
  const [mx, my] = meshPixel(strip[0][0] + (strip[1][0] - strip[0][0]) / 4, strip[0][1]);
  const mid = weightA[0] + (weightA[1] - weightA[0]) / 4;
  const got = plate.get(Math.floor(mx), Math.floor(my));
  if (got.join() !== rampAt(mid).join()) faults.push(`picture: the bottom edge a quarter along (weight ${mid}) is ${got.join(',')}, the ramp says ${rampAt(mid).join(',')}`);
  const [tx, ty] = meshPixel(20, tagY);
  if (plate.get(Math.floor(tx), Math.floor(ty)).join() !== BACKGROUND.join()) faults.push('picture: region "tag" is painted for "a", which does not move it');
  return faults;
}

/** IN20's reading: the slot order is `want`, and each number is drawn in its box. */
export function inspectSlotFaults(plate: Plate, legend: InspectLegend, want: string[]): string[] {
  const faults: string[] = [];
  const slots = legend.tiles[0]?.slots ?? [];
  const got = slots.map((s) => s.slot);
  if (got.join() !== want.join()) faults.push(`legend: slot order [${got.join(', ')}], the skeleton draws [${want.join(', ')}]`);
  for (const s of slots) {
    if (want[s.order] !== s.slot) faults.push(`legend: slot "${s.slot}" numbered ${s.order}, the skeleton draws it ${want.indexOf(s.slot)}`);
    const ink = inkIn(plate, s.box, INSPECT_COLOURS.slot.rgba);
    if (ink !== glyphInk(String(s.order))) faults.push(`picture: slot "${s.slot}"'s box holds ${ink} slot-colour pixels, "${s.order}" in the font is ${glyphInk(String(s.order))}`);
  }
  return faults;
}

/** IN22's reading: two halves on one transform that differ only around `idle`, whose origin moved by the copy's one change. */
export function inspectMovedFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const [ta, tb] = legend.tiles;
  if (ta?.build !== 'A' || tb?.build !== 'B') return [`legend: tiles are [${legend.tiles.map((t) => t.build).join(', ')}], required [A, B]`];
  if (ta.transform.minX !== tb.transform.minX || ta.transform.maxY !== tb.transform.maxY || ta.transform.scale !== tb.transform.scale) faults.push('legend: the two halves state different transforms');
  const dy = INSPECT_MESH_PROBE.idle.movedY - INSPECT_MESH_PROBE.idle.y;
  for (const bone of ta.bones) {
    const other = tb.bones.find((b) => b.name === bone.name);
    const shift = bone.name === 'idle' ? dy : 0;
    // 1e-5 world units: the posers carry float noise of ~1e-7 in a world origin (IN01's tolerance).
    if (other === undefined || Math.abs(other.origin.world[0] - bone.origin.world[0]) > 1e-5 || Math.abs(other.origin.world[1] - bone.origin.world[1] - shift) > 1e-5) {
      faults.push(`legend: bone "${bone.name}" at (${bone.origin.world.join(', ')}) in A and (${other?.origin.world.join(', ')}) in B; the copy moves only idle, by ${dy} in y`);
    }
  }
  const ia = ta.bones.find((b) => b.name === 'idle');
  const ib = tb.bones.find((b) => b.name === 'idle');
  if (ia === undefined || ib === undefined) return [...faults, 'legend: no idle bone'];
  const near = [
    [Math.floor(ia.origin.pixel[0]) - ta.box.x, Math.floor(ia.origin.pixel[1]) - ta.box.y],
    [Math.floor(ib.origin.pixel[0]) - tb.box.x, Math.floor(ib.origin.pixel[1]) - tb.box.y],
  ];
  let differ = 0;
  let stray = '';
  for (let y = 0; y < ta.box.height; y++) {
    for (let x = 0; x < ta.box.width; x++) {
      if (plate.get(ta.box.x + x, ta.box.y + y).join() === plate.get(tb.box.x + x, tb.box.y + y).join()) continue;
      const inLabel = [ta, tb].some((t) => t.label !== undefined && x + t.box.x >= t.label.box.x && x + t.box.x < t.label.box.x + t.label.box.width && y + t.box.y >= t.label.box.y && y + t.box.y < t.label.box.y + t.label.box.height);
      if (inLabel) continue;
      differ++;
      if (!near.some(([nx, ny]) => Math.abs(x - nx) <= 2 && Math.abs(y - ny) <= 2) && stray === '') stray = `(${x}, ${y})`;
    }
  }
  if (differ === 0) faults.push('picture: the two halves are the same — the moved bone made no difference');
  if (stray !== '') faults.push(`picture: the halves differ at tile pixel ${stray}, more than 2 px from idle's origin in either build`);
  return faults;
}

/** IN24's reading: three bones on one pixel are one label, "knot +2", with all three in the legend's label and bones. */
export function inspectFoldFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const tile = legend.tiles[0];
  const [kx, ky] = meshPixel(INSPECT_MESH_PROBE.knot.x, INSPECT_MESH_PROBE.knot.y).map(Math.floor);
  const at = (tile?.labels ?? []).filter((l) => l.anchor[0] === kx && l.anchor[1] === ky);
  if (at.length !== 1) return [`legend: ${at.length} label(s) on knot's pixel (${kx}, ${ky}) — [${at.map((l) => l.text).join(', ')}]; three bones on one pixel are one label`];
  const label = at[0];
  if (label.text !== 'knot +2' || label.bones.join() !== 'knot,knot_a,knot_b') faults.push(`legend: the label is ${JSON.stringify(label.text)} for [${label.bones.join(', ')}], required "knot +2" for [knot, knot_a, knot_b]`);
  for (const name of ['knot', 'knot_a', 'knot_b']) {
    const bone = tile?.bones.find((b) => b.name === name);
    if (bone === undefined || bone.undrawn !== null) faults.push(`legend: bone "${name}" is ${bone === undefined ? 'missing' : `undrawn (${bone.undrawn})`} — folding a label leaves every bone in the legend`);
  }
  const ink = inkIn(plate, label.box, INSPECT_COLOURS.name.rgba);
  if (ink !== glyphInk(label.text)) faults.push(`picture: the label's box holds ${ink} name-colour pixels, "${label.text}" in the font is ${glyphInk(label.text)}`);
  return faults;
}

/** IN25's reading: no two labels crowd each other, and `near`'s — which began on knot's — was moved with a leader. */
export function inspectAvoidFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const labels = legend.tiles[0]?.labels ?? [];
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const [p, q] = [labels[i].box, labels[j].box];
      if (p.x < q.x + q.width + 1 && q.x < p.x + p.width + 1 && p.y < q.y + q.height + 1 && q.y < p.y + p.height + 1) faults.push(`legend: labels "${labels[i].text}" and "${labels[j].text}" crowd each other at (${p.x}, ${p.y}) and (${q.x}, ${q.y})`);
    }
  }
  const near = labels.find((l) => l.bones.includes('near'));
  if (near === undefined) return [...faults, 'legend: no label for near'];
  if (!near.moved) faults.push(`legend: near's label was not moved, though it begins 6 px right of knot's on the same row and "knot +2" is ${textWidthOf('knot +2')} px wide`);
  const [ax, ay] = near.anchor;
  if (plate.get(ax, ay).join() !== INSPECT_COLOURS.leader.rgba.join()) faults.push(`picture: near's anchor pixel (${ax}, ${ay}) is ${plate.get(ax, ay).join(',')}, not the leader colour — a moved label is joined to its origin`);
  return faults;
}

/** IN26's reading for `--hide-bone 'knot_*'`: the two children are left out by name and the label is knot's alone. */
export function inspectFilterFaults(plate: Plate, legend: InspectLegend): string[] {
  const faults: string[] = [];
  const tile = legend.tiles[0];
  for (const name of ['knot_a', 'knot_b']) {
    const bone = tile?.bones.find((b) => b.name === name);
    if (bone === undefined || bone.undrawn === null || !bone.undrawn.includes("--hide-bone knot_*")) faults.push(`legend: bone "${name}" undrawn ${JSON.stringify(bone?.undrawn)}, required the --hide-bone pattern that left it out`);
  }
  const knot = (tile?.labels ?? []).find((l) => l.bones.includes('knot'));
  if (knot?.text !== 'knot' || knot.bones.length !== 1) faults.push(`legend: knot's label is ${JSON.stringify(knot?.text)} for [${knot?.bones.join(', ')}], required "knot" alone`);
  else if (inkIn(plate, knot.box, INSPECT_COLOURS.name.rgba) !== glyphInk('knot')) faults.push('picture: knot\'s label is not "knot" in the font');
  if (JSON.stringify(legend.boneFilter) !== JSON.stringify({ include: null, exclude: ['knot_*'] })) faults.push(`legend: boneFilter ${JSON.stringify(legend.boneFilter)}`);
  return faults;
}

/** Every pixel of one exact colour in the picture, as `x,y` keys. */
export function inkSet(plate: Plate, rgba: readonly number[]): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < plate.height; y++) for (let x = 0; x < plate.width; x++) if (plate.get(x, y).join() === rgba.join()) out.add(`${x},${y}`);
  return out;
}

/**
 * IN36's reading, for `--show mesh --overlay-slot strip` over the patch probe:
 * the legend lists the strip alone, its entry is the strip of the probe that has
 * no patch, and the mesh-colour pixels are exactly that probe's — counted pixel
 * by pixel against the picture of the strip with nothing else in the rig, so the
 * patch crossing it left no edge behind.
 */
export function inspectSlotFilterFaults(plate: Plate, legend: InspectLegend, alone: { plate: Plate; legend: InspectLegend }): string[] {
  const faults: string[] = [];
  const meshes = legend.tiles[0]?.meshes ?? [];
  if (meshes.map((m) => m.slot).join() !== 'strip') faults.push(`legend: meshes[] lists [${meshes.map((m) => m.slot).join(', ')}], the filter keeps [strip]`);
  const strip = JSON.stringify(meshes.find((m) => m.slot === 'strip'));
  const want = JSON.stringify(alone.legend.tiles[0]?.meshes?.find((m) => m.slot === 'strip'));
  if (strip !== want) faults.push('legend: the strip entry is not the strip of the probe without the patch');
  if (JSON.stringify(legend.slotFilter) !== JSON.stringify({ include: ['strip'], exclude: null })) faults.push(`legend: slotFilter ${JSON.stringify(legend.slotFilter)}, required {"include":["strip"],"exclude":null}`);
  const mesh = INSPECT_COLOURS.mesh.rgba;
  const got = inkSet(plate, mesh);
  const ref = inkSet(alone.plate, mesh);
  const extra = [...got].filter((k) => !ref.has(k));
  const missing = [...ref].filter((k) => !got.has(k));
  if (ref.size === 0) faults.push('picture: the strip alone draws no mesh-colour pixel, so there is nothing to count against');
  if (extra.length > 0 || missing.length > 0) faults.push(`picture: ${got.size} mesh-colour pixels, the strip alone draws ${ref.size} — ${extra.length} not the strip's (first ${extra[0] ?? '-'}), ${missing.length} of the strip's missing (first ${missing[0] ?? '-'})`);
  return faults;
}
