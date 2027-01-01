import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clippedPiece } from '../../../src/render/clip-output.ts';
import { CandidatePairError, GeometryError, loadPosedSkeleton, posableFromText, SlotSubsetError, spinePoser } from '../../../src/render.ts';
import { probeDetail } from '../../support/report.ts';
import type { Gallery } from './gallery.ts';

export function checkPoserBoundaries(work: string, say: Gallery['say']): void {
  const names = ['__proto__', 'constructor'];
  const skeleton = { bones: [{ name: 'root' }], slots: names.map((name) => ({ name, bone: 'root' })), animations: { turn: {} } };
  const poser = spinePoser(posableFromText(JSON.stringify(skeleton), '', '.').data);
  const faults: string[] = [];
  const selected = poser.subset({ slots: ['constructor', '__proto__', 'constructor'] }, undefined);
  if (selected?.mode !== 'slots' || selected.names.join() !== names.join()) faults.push('slot order or membership changed');
  const roster = 'this skeleton declares, in draw order: __proto__, constructor (2)';
  const selections: Array<[Parameters<typeof poser.subset>[0], string]> = [
    [{ slots: [] }, `--slot was given no slot name; ${roster}`],
    [{ slots: ['missing'] }, `--slot "missing" names no slot; ${roster}`],
    [{ slots: names, hidden: names }, '--slot and --hide are one statement two ways; name the slots to draw or the slots to hide, not both'],
  ];
  for (const [options, expected] of selections) {
    try {
      poser.subset(options, undefined);
      faults.push(`accepted ${JSON.stringify(options)}`);
    } catch (err) {
      if (!(err instanceof SlotSubsetError) || err.message !== expected) faults.push(String(err));
    }
  }
  say('RC45_SPINE_SUBSETS_KEEP_DECLARED_NAMES_AND_REFUSE_INVALID_SELECTIONS', faults.length === 0,
    probeDetail(faults.length === 0, faults, 'two prototype names selected in draw order, empty, unknown and conflicting requests refused by name'),
    'a repeated selection draws once and a name shared with an object property is an ordinary slot');

  const timing: string[] = [];
  const sparse = new Array<number>(2);
  sparse[0] = 0;
  for (const [fps, count, times, clock, reason] of [
    [NaN, 1, undefined, undefined, 'fps is NaN, expected a finite positive rate'],
    [Infinity, 1, undefined, undefined, 'fps is Infinity, expected a finite positive rate'],
    [1e-310, 1, undefined, undefined, 'at 1e-310 fps has step Infinity, expected a finite step'],
    [30, 1.5, undefined, undefined, 'count is 1.5, expected a non-negative safe integer'],
    [30, 1, sparse, undefined, 'times[1] is undefined, expected a finite time greater than 0'],
    [30, 1, [0, 0], undefined, 'times[1] is 0, expected a finite time greater than 0'],
    [30, 1, [0, -1], undefined, 'times[1] is -1, expected a finite time greater than 0'],
    [30, 1, [0, 1], [Infinity], 'clockSteps[0] is Infinity, expected a finite non-negative step'],
    [30, 2, [0, 1, 2], [1e308, 1e308], 'physics clock is non-finite at step 2'],
  ] as const) {
    let visits = 0;
    let message = '';
    try {
      poser.animation('turn', undefined, fps, count, () => visits++, undefined, false, times, false, clock);
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    if (message !== `animation "turn" ${reason}` || visits !== 0) timing.push(`${reason}: ${message || 'accepted'} after ${visits} visits`);
  }
  const frames: number[] = [];
  poser.animation('turn', undefined, 30, 2, (i) => frames.push(i), undefined, false, [0, 0.25, 0.5], false, [0, 0.25]);
  if (frames.join() !== '0,1,2') timing.push(`explicit zero clock step visited [${frames}]`);
  say('RC46_SPINE_REJECTS_INVALID_WALKS_BEFORE_FRAME_ZERO', timing.length === 0,
    probeDetail(timing.length === 0, timing, 'invalid rates, counts, time grids and clocks refused before visiting a frame, zero clock step retained'),
    'a bad step can poison the rest of a walk, while a pre-roll may genuinely advance the track alone');

  const path = join(work, 'boundary.json');
  const atlas = join(work, 'boundary.atlas');
  writeFileSync(atlas, 'page.png\nsize: 4,4\nart\nbounds: 0,0,4,4\n');
  const region = { name: 'art', width: 4, height: 4 };
  const parse = (attachment: object) => {
    writeFileSync(path, JSON.stringify({
      bones: skeleton.bones, slots: [{ name: 'panel', bone: 'root', attachment: 'constructor' }],
      skins: [
        { name: 'default', attachments: { panel: { constructor: attachment } } },
        { name: 'alternate', attachments: { panel: { ['__proto__']: region, plain: region } } },
      ],
    }));
    return loadPosedSkeleton(path, atlas, 'checking attachment lookup');
  };
  const mesh = { ...region, type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], vertices: [0, 0, 4, 0, 0, 4], triangles: [0, 1, 2] };
  const [original, alternate] = parse(mesh).skins;
  const own = Object.hasOwn(alternate.attachments[0], '__proto__') &&
    alternate.getAttachments().some((a) => a.placeholder === '__proto__') &&
    alternate.getAttachment(0, 'constructor') == null && alternate.getAttachment(0, 'toString') == null &&
    original.getAttachment(0, 'constructor')?.name === 'art';
  say('RC47_SPINE_SKINS_KEEP_OWN_PLACEHOLDERS_AND_ALLOW_DEFAULT_FALLBACK', own,
    `alternate entries [${alternate.getAttachments().map((a) => a.placeholder)}], own keys and absent lookups correct: ${own}`,
    'a placeholder must survive enumeration and an inherited function must never hide a default attachment');

  const topology: string[] = [];
  for (const [triangles, reason] of [
    [[0, 1], 'triangles has 2 indices, expected a multiple of 3'],
    [[0, 1, 3], 'triangles[2] is 3, expected a vertex index in [0, 3)'],
    [[0, 1.5, 2], 'triangles[1] is 1.5, expected a vertex index in [0, 3)'],
  ] as const) {
    try {
      parse({ ...mesh, triangles });
      topology.push(`accepted [${triangles}]`);
    } catch (err) {
      const detail = `skin "default" slot "panel" attachment "constructor" ${reason}`;
      if (!(err instanceof CandidatePairError) || !err.message.includes(JSON.stringify(detail))) topology.push(String(err));
    }
  }
  say('RC48_SPINE_MESH_TRIANGLES_ADDRESS_COMPLETE_VERTICES', topology.length === 0,
    probeDetail(topology.length === 0, topology, 'one triangle loaded, incomplete, out-of-range and fractional indices refused at the attachment'),
    'an invalid triangle can reach a geometry read without a vertex at the requested index');

  const clipping: string[] = [];
  const uvs = new Float32Array(8);
  const tint: [number, number, number, number] = [1, 1, 1, 1];
  const piece = { kind: 'region' as const, slot: 'panel', page: 'page.png', tint, world: [0, 0, 1, 0, 1, 1, 0, 1], uvs };
  for (const [vertices, reason] of [
    [Float32Array.of(1e39, 0), 'clipped vertex 0 has x Infinity, expected a finite Float32 coordinate'],
    [new Float32Array(65537 * 2), 'the clipper produced 65537 vertices, expected at most 65536 for its 16-bit triangle indices'],
  ] as const) {
    const output = { clippedVerticesTyped: vertices, clippedTrianglesTyped: new Uint16Array(0), clippedUVsTyped: new Float32Array(0) };
    if (clippedPiece(piece, [0, 1, 2], uvs, output, () => false) !== piece) clipping.push('an uncut piece changed');
    try {
      clippedPiece(piece, [0, 1, 2], uvs, output, () => true);
      clipping.push(`accepted ${reason}`);
    } catch (err) {
      if (!(err instanceof GeometryError) || err.message !== `slot "panel": ${reason}`) clipping.push(String(err));
    }
  }
  say('RC49_CLIPPED_GEOMETRY_MUST_FIT_ITS_TYPED_ARRAYS', clipping.length === 0,
    probeDetail(clipping.length === 0, clipping, 'uncut piece retained, coordinate overflow and excess vertex count refused'),
    'the clipper narrows coordinates and indices before the renderer can read them');
}
