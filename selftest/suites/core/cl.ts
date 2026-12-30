import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { probeDetail } from '../../support/report.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import {
  AtlasAttachmentLoader,
  ClippingAttachment,
  Physics,
  Skeleton,
  SkeletonClipping,
  SkeletonJson,
  TextureAtlas,
} from '@esotericsoftware/spine-core';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleDump,
  type OracleOptions,
  uvSourceOf,
  coreDump,
  type OracleDocument,
} from '../../../tools/pose_oracle.ts';
import { CoreInputError, readModel } from '../../../src/core/index.ts';
import {
  clipShapeOf,
  clipThrough,
  clipTriangles,
  convexPieces,
  signedArea2,
  type ClipReading,
  type ClipShape,
} from '../../../src/core/clipping.ts';
import { poseRawAnimation } from '../../../src/core/raw.ts';
import { poseLoopingWalk } from '../../../src/core/walk.ts';
import { type CoreContext } from './context.ts';

export function runCl(
  { parent, say }: CoreContext,
) {

  // ===========================================================================
  // Construct 6 (issue #964): clipping applied to the draw — the `clipped` block, src/core/clipping.ts.
  // One hand-written skeleton, written once as the Spine file and once as the model, holds every case of the walk
  // and of the triangle rule; the corpus row drawing under a clip is judged with the rest of the gate.
  type ClipSlot = { slot: string; bone: string; spine: Record<string, unknown>; model: Record<string, unknown> };
  /** Region records of a 4x4 atlas region drawn at `w` x `h`, both sides. */
  const clipRegion = (x: number, y: number, w: number, h: number, rotation = 0): { spine: Record<string, unknown>; model: Record<string, unknown> } => ({
    spine: { path: 'r', x, y, rotation, width: w, height: h },
    model: { kind: 'region', path: 'r', x, y, rotation, width: w, height: h, atlas: { width: 4, height: 4, offsetX: 0, offsetY: 0, originalWidth: 4, originalHeight: 4 } },
  });
  /** An unweighted mesh, both sides: local xy, triangles, uvs spelled with non-float32 decimals. */
  const clipMesh = (xy: number[], triangles: number[]): { spine: Record<string, unknown>; model: Record<string, unknown> } => {
    const n = xy.length / 2;
    const uvs = Array.from({ length: 2 * n }, (_v, i) => ((i * 0.37119 + 0.05) % 1));
    return {
      spine: { type: 'mesh', path: 'm', uvs, triangles, vertices: xy, hull: n, width: 10, height: 10 },
      model: { kind: 'mesh', path: 'm', uvs, triangles, vertices: { weighted: false, xy }, hull: n, edges: [], width: 10, height: 10 },
    };
  };
  const clipBones = [
    { name: 'root', x: 1.5, y: -2.25 },
    { name: 'turned', parent: 'root', x: 3.3, y: 1.1, rotation: 17.77777, scaleX: 1.2, scaleY: 0.9, shearX: 5 },
    { name: 'p', parent: 'root', x: -80 },
    { name: 'b', parent: 'p', x: 10, length: 40 },
  ];
  /** The first clip's polygon, on `turned` — a convex quad; the shared vertex is its vertex 2. */
  const polyA = [-30.11111, -20.22222, 40.33331, -25.44447, 45.55553, 30.66661, -25.77779, 35.88889];
  /** The probe's slots in draw order: every case of clipping.ts's walk and triangle rule. */
  const clipSlots: ClipSlot[] = [
    { slot: 'clipA', bone: 'turned', spine: { type: 'clipping', end: 'rEnd', vertexCount: 4, vertices: polyA }, model: { kind: 'clipping', end: 'rEnd', vertexCount: 4, vertices: { weighted: false, xy: polyA } } },
    { slot: 'rIn', bone: 'turned', ...clipRegion(5.12345, 3.3333, 12.5, 9.75) },
    { slot: 'rOut', bone: 'turned', ...clipRegion(140.1, 3.3, 10, 10) },
    { slot: 'rOne', bone: 'turned', ...clipRegion(40.77777, 5.1, 18.3, 10.7, 11.11) },
    { slot: 'mTwo', bone: 'turned', ...clipMesh([30.1, 20.2, 70.3, 25.4, 60.5, 60.6, 20.7, 50.8, 0.9, 10.1], [0, 1, 2, 0, 2, 3, 0, 3, 4]) },
    { slot: 'mShare', bone: 'turned', ...clipMesh([45.55553, 30.66661, 20.4, 60.1, 10.2, 5.3], [0, 1, 2]) },
    { slot: 'rEnd', bone: 'turned', ...clipRegion(-30.5, 30.5, 20.1, 20.3) },
    { slot: 'rAfter', bone: 'turned', ...clipRegion(-30.5, 30.5, 20.1, 20.3) },
    { slot: 'clipB', bone: 'b', spine: { type: 'clipping', vertexCount: 3, vertices: [-20.3, -15.7, 30.9, -10.1, 5.5, 25.25] }, model: { kind: 'clipping', vertexCount: 3, vertices: { weighted: false, xy: [-20.3, -15.7, 30.9, -10.1, 5.5, 25.25] } } },
    { slot: 'mB', bone: 'b', ...clipMesh([-30.1, -5.2, 20.3, -30.4, 25.5, 20.6, -10.7, 40.8], [0, 1, 2, 0, 2, 3]) },
    { slot: 'clipC', bone: 'root', spine: { type: 'clipping', vertexCount: 5, vertices: [0, 0, 100, 0, 100, 100, 50, 40, 0, 100] }, model: { kind: 'clipping', vertexCount: 5, vertices: { weighted: false, xy: [0, 0, 100, 0, 100, 100, 50, 40, 0, 100] } } },
    { slot: 'lB', bone: 'b', spine: { type: 'linkedmesh', path: 'm', source: 'a', slot: 'mTwo', width: 10, height: 10 }, model: { kind: 'linkedmesh', path: 'm', source: 'a', skin: 'default', slot: 'mTwo', timelines: true, width: 10, height: 10 } },
  ];
  const clipAtlas = 'page.png\n\tsize: 64, 64\nr\n\tbounds: 0, 0, 4, 4\nm\n\tbounds: 8, 0, 4, 4\n';
  /** The deform of clipA's polygon and of mB, keyed at 0 and 1 — both sides. */
  const deformA = [{ time: 0 }, { time: 1, vertices: [10.5, -3.25, 0, 0, -12.125, 4.5, 3.3, 3.3] }];
  const deformB = [{ time: 0 }, { time: 1, offset: 2, vertices: [-7.75, 9.5] }];
  const moveKeys = [{ time: 0, x: 0, y: 0 }, { time: 1, x: 60.5, y: 20.25 }];
  /** The probe as the Spine file and as the model, with or without its physics constraint on `b`. */
  const clipPair = (physics: boolean, slots: ClipSlot[] = clipSlots): { spine: string; model: string } => {
    const table = (side: 'spine' | 'model'): Record<string, Record<string, Record<string, unknown>>> => Object.fromEntries(slots.map((s) => [s.slot, { a: s[side] }]));
    // The deforms key the slots the probe carries; a reduced probe keys only those it has.
    const deforms = ([['clipA', deformA], ['mB', deformB]] as const).filter(([slot]) => slots.some((s) => s.slot === slot));
    const spine = JSON.stringify({
      skeleton: { spine: '4.3.13' }, bones: clipBones, slots: slots.map((s) => ({ name: s.slot, bone: s.bone, attachment: 'a' })),
      ...(physics ? { constraints: [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, rotate: 1 }] } : {}),
      skins: [{ name: 'default', attachments: table('spine') }],
      animations: { d: { bones: { p: { translate: moveKeys } }, attachments: { default: Object.fromEntries(deforms.map(([slot, keys]) => [slot, { a: { deform: keys } }])) } } },
    });
    const model = JSON.stringify({
      spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones: clipBones, slots: slots.map((s) => ({ name: s.slot, bone: s.bone, setup: 'a' })),
      skins: [{ name: 'default', bones: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: table('model') }],
      constraints: physics ? [{ kind: 'physics', name: 'k', declaredIn: 'rig', bone: 'b', x: 1, y: 1, rotate: 1 }] : [], events: [],
      animations: [{
        name: 'd', duration: 1, bones: [{ name: 'p', timelines: [{ name: 'translate', keys: moveKeys }] }], slots: [],
        constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
        attachments: [{ name: 'default', slots: deforms.map(([slot, keys]) => ({ name: slot, attachments: [{ name: 'a', deform: keys }] })) }], drawOrder: [], events: [],
      }],
      images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    });
    return { spine, model };
  };
  const CLIP_NONE: OracleOptions = { phase: 'grid', samples: 9, skin: 'all', physics: 'none', dt: null };
  const CLIP_STEP: OracleOptions = { phase: 'grid', samples: 9, skin: 'all', physics: 'step', dt: 1 / 60 };
  const clipRowsOf = (rows: ReadonlyArray<[string, string, 0 | 1, Array<number | null>, Array<number | null>, number[]]> | null): string => (rows ?? []).map((r) => `${r[0]}:${r[2]}:${r[5].length / 3}`).join(' ');

  // --- CL01: a hand-written probe clips every case as spine-core's clipper does, at tolerance 0, with and without the physics step --
  if (parent) {
    const probes: string[] = [];
    let detail = '';
    try {
      const want = 'rIn:0:2 rOut:1:0 rOne:1:3 mTwo:1:5 mShare:1:2 rEnd:1:4 mB:1:5 lB:1:1';
      const dumps: Record<string, { spine: OracleDump; core: OracleDocument }> = {};
      let vertices = 0;
      for (const [label, physics, options] of [['Physics.none', false, CLIP_NONE], ['the stepped phase', true, CLIP_STEP]] as const) {
        const pair = clipPair(physics);
        const spine = dumpSkeleton(loadOracleData(pair.spine, clipAtlas, 'the clipping probe'), options);
        const core = coreDump(readModel(pair.model, 'the clipping probe'), options, {}, uvSourceOf(clipAtlas, pair.model));
        dumps[label] = { spine, core };
        const c = compareDumps(spine, core, { xy: 0, m: 0 });
        if (!c.identical || c.skipped.length > 0) probes.push(`${label}: ${c.identical ? `IDENTICAL skipping [${c.skipped.join('; ')}]` : `DIFF — ${c.first}`}`);
        vertices += c.rows.reduce((s, r) => s + r.vertices, 0);
        const poses = [spine.setup.clipped, ...spine.animations.flatMap((a) => a.samples.map((x) => x.clipped))];
        const off = poses.map(clipRowsOf).filter((x) => x !== want);
        if (off.length > 0) probes.push(`${label}: spine-core's rows read [${off[0]}], not the probe's cases [${want}]`);
      }
      // What moved: the deform of clipA's polygon across the samples, and the step's spring on clipB's bone.
      const plain = dumps['Physics.none'].spine;
      const stepped = dumps['the stepped phase'].spine;
      const at = (d: OracleDump, i: number, slot: string): string => JSON.stringify(d.animations[0].samples[i].clipped.find((r) => r[0] === slot)?.[3] ?? null);
      if (at(plain, 0, 'rOne') === at(plain, 8, 'rOne')) probes.push('the deform of clipA did not move what rOne draws between the first and last sample, so the probe holds no clip under a deform');
      if (at(plain, 4, 'mB') === at(stepped, 4, 'mB')) probes.push('the physics step did not move what mB draws, so the probe holds no clip under a step');
      detail = `${clipSlots.length} slots on four bones, a rotated, scaled and sheared one among them, every coordinate spelled with non-float32 decimals — a region wholly inside (the clipper's 0, its own two triangles), one wholly outside (cut away), one across one edge, a mesh across two, a mesh sharing a vertex with the polygon, the end slot drawn and the slot after it not, a second clip under a physics constraint, a concave third clip ignored while it is active, a linked mesh — read [${want}] by spine-core at the setup pose and at every sample, and IDENTICAL at tolerance 0 under Physics.none and the stepped phase over ${vertices} vertex-sample(s); the first clip's polygon deformed across the samples and the second's bone stepped, each moving what it cuts`;
    } catch (err) {
      probes.push(`the probe did not load or pose: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CL01_A_HAND_WRITTEN_PROBE_CLIPS_EVERY_CASE_AS_SPINE_CORES_CLIPPER_DOES_UNDER_A_DEFORM_AND_A_PHYSICS_STEP',
      held,
      probeDetail(held, probes, detail),
      'issue #964: the public corpus draws under one three-vertex clip, so each rule of src/core/clipping.ts — when a clip starts and ends, what a triangle wholly inside, wholly outside, across one or two edges and on a polygon vertex becomes, the UVs, the return value — is held on a skeleton written here and posed by the runtime\'s own clipper',
    );
  }

  // --- CL02: the rejected readings, each in a copy, are named at exactly the slots they reach --
  if (parent) {
    const probes: string[] = [];
    let named = 0;
    try {
      const pair = clipPair(false);
      const spine = dumpSkeleton(loadOracleData(pair.spine, clipAtlas, 'the clipping probe'), CLIP_NONE);
      const model = readModel(pair.model, 'the clipping probe');
      const every = ['clipped "lB/a"', 'clipped "mB/a"', 'clipped "mShare/a"', 'clipped "mTwo/a"', 'clipped "rEnd/a"', 'clipped "rIn/a"', 'clipped "rOne/a"'];
      const readings: Array<[string, ClipReading, string[]]> = [
        ['the polygon walked in its own winding', { ownWinding: true }, every],
        ['the runtime\'s winding flipped', { flippedWinding: true }, every],
        ['a triangle wholly inside returned rotated', { insideRotated: true }, ['clipped "rIn/a"']],
      ];
      for (const [label, reading, expected] of readings) {
        const c = compareDumps(spine, coreDump(model, CLIP_NONE, { clip: (p, v, t, u) => clipTriangles(p, v, t, u, reading) }), { xy: 0, m: 0 });
        const got = [...new Set(c.rows.flatMap((r) => r.findings).map((f) => /clipped "[^"]+"/.exec(f)?.[0] ?? f))].sort();
        if (JSON.stringify(got) !== JSON.stringify(expected)) probes.push(`${label}: named [${got.join(', ')}], not [${expected.join(', ')}]`);
        else named++;
      }
    } catch (err) {
      probes.push(`the probe did not load or pose: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CL02_EACH_REJECTED_CLIPPING_READING_IN_A_COPY_IS_NAMED_AT_EXACTLY_THE_SLOTS_IT_REACHES',
      held,
      probeDetail(held, probes, `${named} readings passed as a copy, never in src/: the polygon in its own winding and the winding flipped named at every slot drawn under a clip, a triangle wholly inside returned rotated at rIn alone`),
      'issue #964\'s probe control: a probe that read IDENTICAL under a wrong reading would hold nothing. The intersection from the clip edge and the UV weights by division differ from the rule by a float32 step or less, below the oracle\'s six-decimal grid on this probe; they were rejected on the clipper\'s raw output (src/core/clipping.ts\'s table)',
    );
  }

  // --- CL03: a clip the core does not clip against leaves the block out by name, and readModel refuses what the clipper would read wrong --
  if (parent) {
    const probes: string[] = [];
    try {
      const concave = [0, 0, 100, 0, 100, 100, 50, 40, 0, 100];
      const cases: Array<[string, ClipSlot, string]> = [
        ['a concave clip', { slot: 'clipX', bone: 'root', spine: { type: 'clipping', vertexCount: 5, vertices: concave }, model: { kind: 'clipping', vertexCount: 5, vertices: { weighted: false, xy: concave } } }, 'slot "clipX" starts clip "a", and vertex 3 turns against the others (a reflex vertex)'],
        ['a clip with a collinear vertex', { slot: 'clipX', bone: 'root', spine: { type: 'clipping', vertexCount: 5, vertices: [0, 0, 50, 0, 100, 0, 100, 100, 0, 100] }, model: { kind: 'clipping', vertexCount: 5, vertices: { weighted: false, xy: [0, 0, 50, 0, 100, 0, 100, 100, 0, 100] } } }, 'slot "clipX" starts clip "a", and vertices 0, 1 and 2 are collinear or repeated'],
        ['an inverse clip', { slot: 'clipX', bone: 'root', spine: { type: 'clipping', inverse: true, vertexCount: 4, vertices: polyA }, model: { kind: 'clipping', inverse: true, vertexCount: 4, vertices: { weighted: false, xy: polyA } } }, 'slot "clipX" starts clip "a", and it is inverse'],
      ];
      for (const [label, clip, why] of cases) {
        const slots = [clip, { slot: 'rIn', bone: 'root', ...clipRegion(10.5, 10.5, 6, 6) }];
        const pair = clipPair(false, slots);
        const spine = dumpSkeleton(loadOracleData(pair.spine, clipAtlas, 'the clipping probe'), CLIP_NONE);
        const core = coreDump(readModel(pair.model, 'the clipping probe'), CLIP_NONE, {}, uvSourceOf(clipAtlas, pair.model));
        for (const block of ['setup.clipped', 'animations.clipped']) {
          const reason = core.absent?.find((x) => x[0] === block)?.[1] ?? '';
          if (!reason.includes(why)) probes.push(`${label}: ${block} ${reason === '' ? 'posed' : `absent as "${reason}"`}, not naming "${why}"`);
        }
        const other = (core.absent ?? []).filter((x) => x[0] !== 'setup.clipped' && x[0] !== 'animations.clipped');
        if (other.length > 0) probes.push(`${label}: also left out ${other.map((x) => x[0]).join(', ')}`);
        if (spine.setup.clipped.length !== 1) probes.push(`${label}: spine-core drew ${spine.setup.clipped.length} row(s) under it, so the probe clips nothing`);
      }
      // readModel: what the clipper reads is checked field by field.
      const text = clipPair(false).model;
      const edit = (slot: string, change: (r: Record<string, unknown>) => void): string => {
        const doc = JSON.parse(text) as { skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }> };
        change(doc.skins[0].attachments[slot].a);
        return JSON.stringify(doc);
      };
      const at = (slot: string): string => `skins[0] "default".attachments["${slot}"]["a"]`;
      const plants: Array<[string, string, string]> = [
        ['a mesh with one UV short', edit('mTwo', (r) => (r.uvs as number[]).pop()), `${at('mTwo')}.uvs is not 10 finite numbers, one pair per vertex`],
        ['a triangle index past the last vertex', edit('mTwo', (r) => ((r.triangles as number[])[2] = 5)), `${at('mTwo')}.triangles is not a list of whole indices below 5, in threes`],
        ['a triangle list not in threes', edit('mShare', (r) => (r.triangles as number[]).push(0)), `${at('mShare')}.triangles is not a list of whole indices below 3, in threes`],
        ['inverse spelled as a string', edit('clipA', (r) => (r.inverse = 'yes')), `${at('clipA')}: inverse is "yes", not a boolean`],
      ];
      for (const [label, planted, expected] of plants) {
        const refusal = coreRefusal(planted);
        if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming "${expected}"`);
      }
    } catch (err) {
      probes.push(`the probe did not load or pose: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CL03_A_CLIP_THE_CORE_DOES_NOT_CLIP_AGAINST_LEAVES_THE_BLOCK_OUT_BY_NAME_AND_READ_MODEL_REFUSES_EACH_PLANT',
      held,
      probeDetail(held, probes, 'a concave clip, one with a collinear vertex and an inverse one, each started over a region spine-core draws under it: setup.clipped and animations.clipped left out naming the slot and the reason, no other block; a UV short, a triangle index past the last vertex, a triangle list not in threes and a string inverse each refused naming its path'),
      'issue #964\'s STOP, stated as a gate: the runtime decomposes a polygon that is not strictly convex into pieces of its own choosing, and clips the outside of an inverse one; neither was reproduced from the dump, so the block is absent by name where one starts — never posed by a guess, never a pass',
    );
  }

  return { clipPair, clipRegion };
}

export function runClAfterCorpus(
  { parent, say }: CoreContext,
  { clipPair, clipRegion }: ReturnType<typeof runCl>,
) {

  // --- CL05: the core's own decomposition of a concave or inverse clip covers what spine-core's clipper covers (issue #964's STOP) --
  //
  // The runtime's triangle list under such a clip is its own decomposition and is not reproduced (CL03); what the core DRAWS there is a
  // decomposition of its own (`clipThrough`), and the claim it makes is the area: every piece strictly convex, over the polygon's own
  // vertices, none added and every one used, and the triangles it returns covering what spine-core's clipper returns for the same
  // triangles, polygon and flags. Random simple polygons, both windings, `inverse` and `convex` drawn at random; a plant dropping one
  // region of the plan turns the area short.
  if (parent) {
    const probes: string[] = [];
    let figures = '';
    try {
      const rnd = seededRandom(964);
      const areaOf = (v: readonly number[], t: readonly number[]): number => {
        let a = 0;
        for (let k = 0; k + 2 < t.length; k += 3) {
          const [i, j, l] = [t[k], t[k + 1], t[k + 2]];
          a += Math.abs((v[2 * j] - v[2 * i]) * (v[2 * l + 1] - v[2 * i + 1]) - (v[2 * j + 1] - v[2 * i + 1]) * (v[2 * l] - v[2 * i])) / 2;
        }
        return a;
      };
      // spine-core's clipper over a one-slot skeleton whose clip is `shape` at the root — the calls src/render.ts makes.
      const runtimeClip = (shape: ClipShape, v: number[], t: number[], uv: number[]): { area: number; clipped: boolean } => {
        const clip = { type: 'clipping', vertexCount: shape.polygon.length / 2, vertices: [...shape.polygon], ...(shape.inverse ? { inverse: true } : {}), ...(shape.convex ? { convex: true } : {}) };
        const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData({ skeleton: { spine: '4.3.13' }, bones: [{ name: 'root' }], slots: [{ name: 'c', bone: 'root', attachment: 'c' }], skins: [{ name: 'default', attachments: { c: { c: clip } } }] });
        const skeleton = new Skeleton(data);
        skeleton.setupPose();
        skeleton.updateWorldTransform(Physics.none);
        const slot = skeleton.slots[0];
        const attachment = slot.appliedPose.attachment;
        if (!(attachment instanceof ClippingAttachment)) throw new Error('the probe skeleton carries no clipping attachment');
        const clipper = new SkeletonClipping();
        clipper.clipStart(skeleton, slot, attachment);
        const clipped = clipper.clipTrianglesUnpacked(v, 0, t, t.length, Float32Array.from(uv), 2);
        return { area: areaOf(Array.from(clipper.clippedVerticesTyped), Array.from(clipper.clippedTrianglesTyped)), clipped };
      };
      const star = (n: number): number[] => {
        const p: number[] = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rnd() * 0.3;
          const r = 1 + rnd() * 4;
          p.push(Math.fround(r * Math.cos(a)), Math.fround(r * Math.sin(a)));
        }
        return rnd() < 0.5 ? p : p.flatMap((_, i) => (i % 2 === 0 ? [p[p.length - 2 - i], p[p.length - 1 - i]] : []));
      };
      const tally = { pieces: 0, inverse: 0, convex: 0, hull: 0 };
      let worst = 0;
      let dropped = 0;
      let droppable = 0;
      const belowResolution: string[] = [];
      const CASES = 600;
      for (let i = 0; i < CASES; i++) {
        const polygon = star(3 + Math.floor(rnd() * 10));
        const shape: ClipShape = { polygon, inverse: rnd() < 0.3, convex: rnd() < 0.2 };
        const v = [-6 + rnd() * 4, -6 + rnd() * 4, 6 - rnd() * 4, -6 + rnd() * 4, 6 - rnd() * 4, 6 - rnd() * 4, -6 + rnd() * 4, 6 - rnd() * 4];
        const t = [0, 1, 2, 2, 3, 0];
        const uv = [0, 1, 1, 1, 1, 0, 0, 0];
        const plan = clipShapeOf(shape);
        if (plan.kind === 'refused') {
          probes.push(`case ${i}: a star polygon refused — ${plan.why}`);
          continue;
        }
        if (plan.kind === 'pieces') {
          tally.pieces++;
          const pieces = convexPieces(polygon);
          const own = new Set<string>();
          for (let k = 0; k < polygon.length; k += 2) own.add(`${polygon[k]},${polygon[k + 1]}`);
          const used = new Set(pieces.flatMap((piece) => piece.flatMap((_, k) => (k % 2 === 0 ? [`${piece[k]},${piece[k + 1]}`] : []))));
          const notConvex = pieces.findIndex((piece) => clipShapeOf({ polygon: piece, inverse: false, convex: false }).kind !== 'convex' || signedArea2(piece) <= 0);
          const areaSum = pieces.reduce((a, piece) => a + signedArea2(piece) / 2, 0);
          if (notConvex >= 0) probes.push(`case ${i}: piece ${notConvex} of ${pieces.length} is not strictly convex`);
          if ([...used].some((key) => !own.has(key))) probes.push(`case ${i}: a piece carries a vertex the polygon does not`);
          if ([...own].some((key) => !used.has(key))) probes.push(`case ${i}: a vertex of the polygon is in no piece`);
          if (Math.abs(areaSum - Math.abs(signedArea2(polygon)) / 2) > 1e-9 * Math.abs(signedArea2(polygon))) probes.push(`case ${i}: the pieces' area ${areaSum} is not the polygon's ${Math.abs(signedArea2(polygon)) / 2}`);
        } else if (plan.kind === 'inverse') tally.inverse++;
        else if (shape.convex) tally.hull++;
        else tally.convex++;
        const core = clipThrough(shape, v, t, uv);
        const read = runtimeClip(shape, v, t, uv);
        const runtime = read.area;
        if (core === null) {
          probes.push(`case ${i}: clipThrough refused a plan it made`);
          continue;
        }
        const delta = Math.abs(areaOf(core.vertices, core.triangles) - runtime);
        worst = Math.max(worst, delta / Math.max(runtime, 1));
        if (delta > 1e-5 * Math.max(runtime, 1)) probes.push(`case ${i} (${plan.kind}): the core covers ${areaOf(core.vertices, core.triangles)}, spine-core ${runtime}`);
        if (core.clipped !== read.clipped) probes.push(`case ${i} (${plan.kind}): the core's clipper returned ${core.clipped}, spine-core's ${read.clipped}`);
        if (plan.kind !== 'convex') {
          const planted = clipThrough(shape, v, t, uv, clipTriangles, { dropRegion: 0 });
          const short = planted === null ? runtime : runtime - areaOf(planted.vertices, planted.triangles);
          // Region 0 of the plan can lie outside every triangle; the plant has to be red wherever it covered anything.
          // Issue #952: a region whose covered area is at or below the resolution the areas are held equal at
          // (1e-5 of the runtime's area) cannot show when dropped — the comparison above would call that much
          // area agreement — so it is its own class, counted and named, never a pass for the plant.
          const covered = areaOf(core.vertices, core.triangles) - areaOf(planted?.vertices ?? [], planted?.triangles ?? []);
          const resolution = 1e-5 * Math.max(runtime, 1);
          if (covered > resolution) {
            droppable++;
            if (short > resolution) dropped++;
          } else if (covered > 1e-9) belowResolution.push(`case ${i} (${plan.kind}): region 0 covers ${covered.toExponential(2)}, the resolution ${resolution.toExponential(2)}`);
        }
      }
      if (droppable === 0) probes.push('the dropped-region plant never covered anything, so it held nothing');
      else if (dropped !== droppable) probes.push(`the dropped-region plant read short on ${dropped} of the ${droppable} cases where the region covered something`);
      // What the core does not draw, each refused by name; and a repeated vertex of an otherwise convex polygon drawn as the measured rule draws it: nothing.
      const named: Array<[string, ClipShape, string]> = [
        ['a bowtie', { polygon: [-2, -2, 2, 2, 2, -2, -2, 2], inverse: false, convex: false }, 'cross or touch'],
        ['a self-overlapping fan', { polygon: [0, 0, 4, 0, 0, 4, -4, 0, 0, -4, 4, 4], inverse: true, convex: false }, 'cross or touch'],
        ['a repeated vertex of a concave polygon', { polygon: [-2, -2, 2, -2, 2, -2, 2, 2, 0, 0, -2, 2], inverse: false, convex: false }, 'vertices 1 and 2 are the same point'],
        ['a repeated vertex under inverse', { polygon: [-2, -2, 2, -2, 2, -2, 2, 2, -2, 2], inverse: true, convex: false }, 'vertices 1 and 2 are the same point'],
      ];
      for (const [label, shape, why] of named) {
        const plan = clipShapeOf(shape);
        if (plan.kind !== 'refused' || !plan.why.includes(why)) probes.push(`${label}: ${plan.kind === 'refused' ? `refused as "${plan.why}"` : `drawn as ${plan.kind}`}, not refused naming "${why}"`);
      }
      const repeated: ClipShape = { polygon: [-2, -2, 2, -2, 2, -2, 2, 2, -2, 2], inverse: false, convex: false };
      const square = [-10, -10, 10, -10, 10, 10, -10, 10];
      const drawnRepeat = clipThrough(repeated, square, [0, 1, 2, 2, 3, 0], [0, 1, 1, 1, 1, 0, 0, 0]);
      const runtimeRepeat = runtimeClip(repeated, square, [0, 1, 2, 2, 3, 0], [0, 1, 1, 1, 1, 0, 0, 0]);
      if (drawnRepeat === null || drawnRepeat.triangles.length !== 0 || runtimeRepeat.area !== 0) probes.push(`a repeated vertex of a convex polygon: the core drew ${drawnRepeat === null ? 'nothing (refused)' : `${drawnRepeat.triangles.length / 3} triangle(s)`}, spine-core an area of ${runtimeRepeat.area}`);
      figures =
        `${CASES} random star polygons of 3–12 vertices, both windings, over a quad: ${tally.pieces} cut into convex pieces (each strictly convex, over the polygon's own vertices, every one used, the areas summing to the polygon's), ` +
        `${tally.inverse} inverse, ${tally.hull} read as their hull under convex, ${tally.convex} strictly convex — the area the core draws, and the clipper's return value, equal to spine-core's on every one (worst relative area ${worst.toExponential(1)}); ` +
        `one region dropped reads short on ${dropped} of the ${droppable} cases where the region covers more than the resolution the areas are held equal at, ` +
        `and ${belowResolution.length} case(s) whose region covers less are not measured by the plant${belowResolution.length > 0 ? ` (${belowResolution.join('; ')})` : ''}; a bowtie, a self-overlapping fan and a repeated vertex of a concave or inverse clip refused by name; a repeated vertex of a convex clip draws nothing, as spine-core's does`;
    } catch (err) {
      probes.push(`the probe did not run: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CL05_THE_CORES_OWN_DECOMPOSITION_OF_A_CONCAVE_OR_INVERSE_CLIP_COVERS_WHAT_SPINE_CORES_CLIPPER_COVERS_AND_A_DROPPED_PIECE_IS_RED',
      held,
      probeDetail(held, probes, figures),
      'issue #964: the runtime\'s triangle list under a concave or inverse clip is its own decomposition and is not reproduced; the area is the claim a decomposition of the core\'s own can make, and it is held here against the runtime\'s clipper on every case — the pixels are the render\'s (RC08)',
    );
  }

  // --- CL06: the looping walk (A10's) plans every clip it starts and cuts no drawn row through it (issue #1179) --
  if (parent) {
    const probes: string[] = [];
    let compared = 0;
    let rows = 0;
    try {
      // Eight steps of 0.1 s inside the probe's one-second animation: the looping walk and the raw entry (reset at the setup pose) apply it at the same times.
      const steps = new Array<number>(8).fill(0.1);
      const model = readModel(clipPair(false).model, 'the clipping probe');
      const loop = poseLoopingWalk(model, 'd', steps);
      const raw = poseRawAnimation(model, 'd', steps, {}, 'setup');
      if (loop.length !== raw.length) probes.push(`the looping walk took ${loop.length} pose(s), the raw entry ${raw.length}`);
      raw.forEach((r, i) => {
        rows += r.clipped.length;
        const l = loop[i];
        if (l === undefined) return;
        const a = JSON.stringify(r.drawn.map((d) => [d.slot, d.attachment, d.vertices]));
        const b = JSON.stringify(l.drawn.map((d) => [d.slot, d.attachment, d.vertices]));
        if (a !== b) probes.push(`pose ${i}: the looping walk drew ${b.slice(0, 120)}…, the raw entry ${a.slice(0, 120)}…`);
        else compared++;
      });
      if (rows === 0) probes.push('the raw entry cut no row through a clip, so the probe holds nothing about the clipper');
      // A clip whose edges cross is one the core does not draw: the looping walk still plans it, and refuses by name.
      const bowtie = readModel(clipPair(false, [
        { slot: 'clipX', bone: 'root', spine: { type: 'clipping', vertexCount: 4, vertices: [-2, -2, 2, 2, 2, -2, -2, 2] }, model: { kind: 'clipping', vertexCount: 4, vertices: { weighted: false, xy: [-2, -2, 2, 2, 2, -2, -2, 2] } } },
        { slot: 'rIn', bone: 'root', ...clipRegion(0.5, 0.5, 1, 1) },
      ]).model, 'the clipping probe');
      let refusal = '';
      try {
        poseLoopingWalk(bowtie, 'd', steps);
      } catch (err) {
        if (!(err instanceof CoreInputError)) throw err;
        refusal = err.message;
      }
      if (!refusal.includes('slot "clipX" starts clip "a"') || !refusal.includes('cross or touch')) probes.push(`a clip whose edges cross: ${refusal === '' ? 'walked' : `refused as "${refusal}"`}, not naming the clip and its crossing edges`);
      // A clipper a plant passes is still the one the looping walk cuts through: the walk stands its own in only where none is given.
      let reached = false;
      try {
        poseLoopingWalk(model, 'd', steps, { through: () => { reached = true; return null; } });
      } catch (err) {
        probes.push(`a planted clipper: the walk threw ${(err as Error).message}`);
      }
      if (!reached) probes.push('a planted clipper was never called by the looping walk');
    } catch (err) {
      probes.push(`the probe did not run: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CL06_THE_LOOPING_WALK_PLANS_EVERY_CLIP_IT_STARTS_AND_DRAWS_WHAT_THE_RAW_ENTRY_DRAWS_WITHOUT_CUTTING_A_ROW',
      held,
      probeDetail(held, probes, `${compared} pose(s) of the clipping probe drawn by the looping walk as the raw entry draws them, where the raw entry cut ${rows} row(s) through a clip; a clip whose edges cross refused by name; a planted clipper reached`),
      'issue #1179: A10 reads no clipped row, so its walk cuts none — what it keeps is the planning of each clip it starts, which is where the core refuses one it does not draw',
    );
  }

  // ===========================================================================
  // Construct 4 (issue #936): the bone and slot timelines at a sample time.
  // Every measurement below is taken by posing a skeleton written here through
  // spine-core (`dumpSkeleton`), and the core is held to it at tolerance 0.
  // ===========================================================================
  const DENSE: OracleOptions = { phase: 'dense', samples: 200, skin: 'all', physics: 'none', dt: null };
  const GRID9: OracleOptions = { phase: 'grid', samples: 9, skin: 'all', physics: 'none', dt: null };
  const EMPTY_GROUPS = { constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] };

  return { EMPTY_GROUPS, DENSE, GRID9 };
}
