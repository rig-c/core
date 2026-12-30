import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { probeDetail } from '../../support/report.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathChain, pathCurveLengths } from '../../../src/compile.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleOptions,
  coreDump,
  type OracleDocument,
} from '../../../tools/pose_oracle.ts';
import { readModel, type CompiledDocument, type CorePlant } from '../../../src/core/index.ts';
import {
  gateBuilt,
  PATH_CENSUS_FIELDS,
  pathCensusOf,
  pathReachLines,
  type BuiltRow,
  type PathCensusField,
} from '../../../tools/core_gate.ts';
import { ADMITTED_CONSTRAINT_KINDS, TRANSFORM_PROPERTIES, type ConstraintPlant } from '../../../src/core/constraints.ts';
import { type PathSpec, type PathAttachmentSpec, type Obj, type CoreContext } from './context.ts';
import { type runCc } from './cc.ts';
import { type runClAfterCorpus } from './cl.ts';

export function runCp(
  { ONE_SAMPLE, within, pickOf, skewed, MODES5, amplify }: ReturnType<typeof runCc>,
  { unitLists, parent, say, built, rows, unit }: CoreContext,
  { GRID9, DENSE }: ReturnType<typeof runClAfterCorpus>,
) {
  const mix32 = (seed: number): (() => number) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  /** A path's `lengths` as the compiler measures them (`pathCurveLengths` over the closed chain), float32 — the geometry's own table. */
  const pathLengthsOf = (xy: readonly number[]): number[] => {
    const points: Array<[number, number]> = [];
    for (let i = 0; i < xy.length; i += 2) points.push([Math.fround(xy[i]), Math.fround(xy[i + 1])]);
    return pathCurveLengths(pathChain(points, true)).map(Math.fround);
  };
  /** The skeleton as the Spine file and as the model: a bone's `inherit` is the model's `inheritMode`, its `skin` its `skinRequired`; a weighted path binds by bone index in the file and by name in the model. */
  const pathPair = (spec: PathSpec): { spine: string; model: string } => {
    const index = new Map(spec.bones.map((b, i) => [b.name as string, i]));
    const spineAtt = (a: PathAttachmentSpec): Obj => {
      const vertices: number[] = [];
      if (a.xy !== undefined) vertices.push(...a.xy);
      else for (const v of a.weighted ?? []) {
        vertices.push(v.length);
        for (const b of v) vertices.push(index.get(b.bone) as number, b.x, b.y, b.w);
      }
      const count = a.xy !== undefined ? a.xy.length / 2 : (a.weighted ?? []).length;
      return { type: 'path', ...(a.closed === undefined ? {} : { closed: a.closed }), ...(a.constantSpeed === undefined ? {} : { constantSpeed: a.constantSpeed }), vertexCount: count, vertices, lengths: a.lengths };
    };
    const modelAtt = (a: PathAttachmentSpec): Obj => ({
      kind: 'path', ...(a.closed === undefined ? {} : { closed: a.closed }), ...(a.constantSpeed === undefined ? {} : { constantSpeed: a.constantSpeed }),
      vertexCount: a.xy !== undefined ? a.xy.length / 2 : (a.weighted ?? []).length,
      vertices: a.xy !== undefined ? { weighted: false, xy: a.xy } : { weighted: true, bindings: (a.weighted ?? []).map((v) => v.map((b) => ({ bone: b.bone, x: b.x, y: b.y, weight: b.w }))) },
      lengths: a.lengths,
    });
    const skins = [{ name: 'default', paths: spec.paths }, ...(spec.skins ?? [])];
    const table = (paths: Record<string, Record<string, PathAttachmentSpec>>, of: (a: PathAttachmentSpec) => Obj): Obj => Object.fromEntries(Object.entries(paths).map(([slot, t]) => [slot, Object.fromEntries(Object.entries(t).map(([k, a]) => [k, of(a)]))]));
    const spine = {
      skeleton: { spine: '4.3.13' }, bones: spec.bones, slots: spec.slots.map((s) => ({ name: s.name, bone: s.bone, ...(s.attachment === undefined ? {} : { attachment: s.attachment }) })), constraints: spec.constraints,
      skins: skins.map((k) => ({ name: k.name, attachments: table(k.paths, spineAtt) })),
      animations: {
        a: {
          ...(spec.keys === undefined ? {} : { path: spec.keys }),
          ...(spec.boneKeys === undefined ? {} : { bones: spec.boneKeys }),
          ...(spec.slotKeys === undefined ? {} : { slots: Object.fromEntries(Object.entries(spec.slotKeys).map(([slot, keys]) => [slot, { attachment: keys }])) }),
          ...(spec.deform === undefined ? {} : { attachments: { default: { [spec.deform.slot]: { [spec.deform.attachment]: { deform: spec.deform.keys } } } } }),
        },
      },
    };
    const model = JSON.stringify({
      spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE,
      bones: spec.bones.map(({ inherit, skin, ...b }) => ({ ...b, ...(inherit === undefined ? {} : { inheritMode: inherit }), ...(skin === undefined ? {} : { skinRequired: skin }) })),
      slots: spec.slots.map((s) => ({ name: s.name, bone: s.bone, setup: s.attachment ?? null })),
      skins: skins.map((k) => ({ name: k.name, bones: [], constraints: {}, attachments: table(k.paths, modelAtt) })),
      constraints: spec.constraints.map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })),
      events: [],
      animations: [{
        name: 'a', duration: 0,
        bones: Object.entries(spec.boneKeys ?? {}).map(([name, tls]) => ({ name, timelines: Object.entries(tls).map(([k, ks]) => ({ name: k, keys: ks })) })),
        slots: Object.entries(spec.slotKeys ?? {}).map(([name, keys]) => ({ name, timelines: [{ name: 'attachment', keys }] })),
        constraints: { ik: [], transform: [], path: Object.entries(spec.keys ?? {}).map(([name, tls]) => ({ name, timelines: Object.entries(tls).map(([k, ks]) => ({ name: k, keys: ks })) })), physics: [], slider: [] },
        attachments: spec.deform === undefined ? [] : [{ name: 'default', slots: [{ name: spec.deform.slot, attachments: [{ name: spec.deform.attachment, deform: spec.deform.keys }] }] }],
        drawOrder: [], events: [],
      }],
      images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    });
    return { spine: JSON.stringify(spine), model };
  };
  const pathProbeModels = unitLists.pathProbeModels;
  /** The two dumps of a path pair compared at tolerance 0 — the whole document, the `paths` and `pathAttachments` blocks included. */
  const pathCompare = (pair: { spine: string; model: string }, options: OracleOptions = ONE_SAMPLE, plant: CorePlant = {}): ReturnType<typeof compareDumps> => {
    pathProbeModels.push(pair.model);
    return compareDumps(dumpSkeleton(loadOracleData(pair.spine, '', 'the path probe'), options), coreDump(readModel(pair.model, 'the path probe'), options, plant), { xy: 0, m: 0 });
  };
  const pathPopulation = (n: number, seed: number, make: (rnd: () => number) => PathSpec, options: OracleOptions = ONE_SAMPLE): { exact: number; misses: string[]; samples: number } => {
    const rnd = mix32(seed);
    let exact = 0;
    let samples = 0;
    const misses: string[] = [];
    for (let i = 0; i < n; i++) {
      const c = pathCompare(pathPair(make(rnd)), options);
      samples += c.boneSamples;
      if (c.identical) exact++;
      else if (misses.length < 3) misses.push(`probe ${i}: ${c.first}`);
    }
    return { exact, misses, samples };
  };
  /** A random path: `curves` curves, open or closed, points in a band so the curve wanders. */
  const pathPoints = (rnd: () => number, count: number): number[] => {
    const R = within(rnd);
    const xy: number[] = [];
    let x = R(-100, 0);
    let y = R(-60, 60);
    for (let i = 0; i < count; i++) {
      x += R(-10, 60);
      y += R(-50, 50);
      xy.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100);
    }
    return xy;
  };
  /** A path probe: a skewed slot bone, a path of one to four curves (open or closed, constant speed or not, weighted or not, its `lengths` the geometry's or not), one to four bones in a chain or side by side in any inherit mode, and every mode, setting and mix at random. */
  const pathProbe = (rnd: () => number): PathSpec => {
    const R = within(rnd);
    const pick = pickOf(rnd);
    const bones: Obj[] = [{ name: 'root' }];
    const sb: Obj = { name: 'sb', parent: 'root', x: R(-50, 50), y: R(-50, 50), rotation: R(-180, 180) };
    bones.push(rnd() < 0.7 ? skewed(rnd, sb) : sb);
    bones.push(skewed(rnd, { name: 'w1', parent: 'root', x: R(-50, 50), y: R(-50, 50), rotation: R(-180, 180) }));
    bones.push(skewed(rnd, { name: 'w2', parent: 'sb', x: R(-50, 50), y: R(-50, 50), rotation: R(-180, 180) }));
    const q: Obj = { name: 'q', parent: 'root', x: R(-50, 50), y: R(-50, 50), rotation: R(-180, 180) };
    bones.push(rnd() < 0.6 ? skewed(rnd, q) : q);
    const count = 1 + Math.floor(rnd() * 4);
    const chain = rnd() < 0.7;
    const names: string[] = [];
    for (let i = 0; i < count; i++) {
      const b: Obj = { name: `b${i}`, parent: i === 0 || !chain ? 'q' : `b${i - 1}`, x: i === 0 || !chain ? R(-20, 20) : R(0, 40), y: R(-5, 5), rotation: R(-180, 180), length: pick([0, R(5, 60), R(5, 60), R(5, 60)]) };
      if (rnd() < 0.15) b.inherit = pick(MODES5.slice(1));
      bones.push(rnd() < 0.4 ? skewed(rnd, b) : b);
      names.push(b.name as string);
    }
    for (const n of names) bones.push(...amplify(n));
    const closed = rnd() < 0.4;
    const curves = 1 + Math.floor(rnd() * 4);
    const points = closed ? 3 * curves : 3 * (curves + 1);
    const att: PathAttachmentSpec = { lengths: [] };
    if (closed) att.closed = true;
    else if (rnd() < 0.3) att.closed = false;
    if (rnd() < 0.5) att.constantSpeed = false;
    else if (rnd() < 0.3) att.constantSpeed = true;
    if (rnd() < 0.4) {
      const pool = ['sb', 'w1', 'w2', 'root'];
      att.weighted = [];
      const local: number[] = [];
      for (let i = 0; i < points; i++) {
        const k = 1 + Math.floor(rnd() * 3);
        let left = 1;
        const influences: Array<{ bone: string; x: number; y: number; w: number }> = [];
        for (let j = 0; j < k; j++) {
          const w = j === k - 1 ? left : Math.round(rnd() * left * 1000) / 1000;
          left = Math.round((left - w) * 1000) / 1000;
          influences.push({ bone: pool[(i + j) % pool.length], x: R(-80, 80), y: R(-80, 80), w });
        }
        att.weighted.push(influences);
        local.push(influences[0].x, influences[0].y);
      }
      att.lengths = pathLengthsOf(local);
    } else {
      att.xy = pathPoints(rnd, points);
      att.lengths = pathLengthsOf(att.xy);
    }
    if (rnd() < 0.3) {
      let total = 0;
      att.lengths = att.lengths.map(() => (total += R(5, 120)));
    }
    const c: Obj = { type: 'path', name: 'k', bones: names, slot: 's' };
    const positionMode = pick(['percent', 'fixed', undefined]);
    if (positionMode !== undefined) c.positionMode = positionMode;
    const spacingMode = pick(['length', 'fixed', 'percent', 'proportional', undefined]);
    if (spacingMode !== undefined) c.spacingMode = spacingMode;
    const rotateMode = pick(['tangent', 'chain', 'chainScale', undefined]);
    if (rotateMode !== undefined) c.rotateMode = rotateMode;
    if (rnd() < 0.4) c.rotation = R(-180, 180);
    if (rnd() < 0.9) c.position = (positionMode ?? 'percent') === 'percent' ? pick([R(0, 1), R(-0.3, 1.3), 0, 1]) : pick([R(-50, 400), 0]);
    if (rnd() < 0.8) c.spacing = spacingMode === 'percent' || spacingMode === 'proportional' ? R(-0.2, 0.5) : R(-20, 60);
    for (const m of ['mixRotate', 'mixX', 'mixY']) if (rnd() < 0.4) c[m] = pick([0, 1, R(0, 1), R(-0.5, 1.5)]);
    return { bones, slots: [{ name: 's', bone: 'sb', attachment: 'p' }], paths: { s: { p: att } }, constraints: [c] };
  };
  /** The walk's fixture: two and three curves (three and four knots) through a bend. */
  const WALK_POINTS: Record<number, number[]> = {
    3: [-30, -10, 0, 0, 25, 45, 60, 50, 95, 40, 120, -25, 150, -5, 185, 10, 215, 30],
    4: [-30, -10, 0, 0, 25, 45, 60, 50, 95, 40, 120, -25, 150, -5, 185, 10, 215, 30, 240, 80, 270, 60, 300, 20],
  };
  /** One bone on a path under a skewed, reflecting slot bone, amplified. */
  const walkPair = (xy: number[], att: Partial<PathAttachmentSpec>, c: Obj, extra: Obj[] = []): { spine: string; model: string } =>
    pathPair({
      bones: [{ name: 'root' }, { name: 'sb', parent: 'root', x: 3, y: -4, rotation: 17, scaleX: 1.3, scaleY: -0.8, shearX: 7 }, { name: 'b', parent: 'root', length: 15 }, ...amplify('b'), ...extra],
      slots: [{ name: 's', bone: 'sb', attachment: 'p' }],
      paths: { s: { p: { xy, lengths: pathLengthsOf(xy), ...att } } },
      constraints: [{ type: 'path', name: 'k', bones: ['b'], slot: 's', ...c }],
    });

  // --- CP01: readModel reads each path record, attachment and timeline, and refuses each plant by name --
  if (parent) {
    const probes: string[] = [];
    const xy = WALK_POINTS[3];
    const base = pathPair({
      bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 10 }, { name: 'c', parent: 'b', x: 10, length: 10 }],
      slots: [{ name: 's', bone: 'root', attachment: 'p' }, { name: 'o', bone: 'root' }],
      paths: { s: { p: { xy, lengths: pathLengthsOf(xy) } } },
      constraints: [{ type: 'path', name: 'k', bones: ['b', 'c'], slot: 's', positionMode: 'Fixed', rotateMode: 'chainScale', mixX: 0.25, rotation: 12 }],
      keys: { k: { position: [{ time: 0 }, { time: 1, value: 40, curve: [1.2, 40, 1.5, 10] }, { time: 2, value: 5 }], mix: [{ time: 0.5, mixX: 0.4 }, { time: 1 }] } },
    });
    let read: CompiledDocument | null = null;
    try {
      read = readModel(base.model, 'the path probe');
    } catch (err) {
      probes.push(`the base document was refused: ${(err as Error).message}`);
    }
    if (read !== null) {
      const k = read.constraints[0].record;
      if (k?.kind !== 'path' || k.positionMode !== 'fixed' || k.spacingMode !== 'length' || k.rotateMode !== 'chainScale' || k.mixX !== 0.25 || k.mixY !== 0.25 || k.mixRotate !== 1 || k.offsetRotation !== 12 || k.slotBone !== 'root') probes.push(`the path record read ${JSON.stringify(k)} — the mode folded, an absent spacingMode length, an absent mixY the mixX, mixRotate 1`);
      if (k?.kind === 'path' && (k.path === null || k.path.closed || !k.path.constantSpeed || k.path.lengths.length !== 3)) probes.push(`the slot's path read ${JSON.stringify(k.path)} — closed absent false, constantSpeed absent true, three lengths`);
      const keys = read.animations[0].constraints.path[0];
      if (keys?.position?.[0].values[0] !== 0 || keys.mix?.[0].values.join() !== [1, Math.fround(0.4), Math.fround(0.4)].join() || keys.mix[1].values.join() !== '1,1,1') probes.push(`the path keys read ${JSON.stringify(keys)} — an absent value 0, an absent mix 1, an absent mixY the key's mixX`);
    }
    type Doc = { constraints: Obj[]; skins: Array<{ attachments: Record<string, Record<string, Obj>> }>; animations: Array<{ constraints: { path: Array<{ timelines: Array<{ name: string; keys: Obj[] }> }> } }> };
    const plant = (edit: (d: Doc) => void): string => {
      const copy = JSON.parse(base.model) as Doc;
      edit(copy);
      return JSON.stringify(copy);
    };
    const att = (d: Doc): Obj => d.skins[0].attachments.s.p;
    const pathTimelines = (d: Doc) => d.animations[0].constraints.path[0].timelines;
    const roundingEdge = 3.4028235e38;
    const maxFloat32 = 3.4028234663852886e38;
    try {
      const edge = readModel(plant((d) => {
        pathTimelines(d)[0].keys[2] = { time: roundingEdge, value: -roundingEdge };
      }), 'the path range probe');
      const key = edge.animations[0].constraints.path[0].position?.[2];
      if (key?.time !== maxFloat32 || key.values[0] !== -maxFloat32 || key.stated?.time !== roundingEdge || key.stated.values[0] !== -roundingEdge) {
        probes.push(`the path key at the rounding boundary read ${JSON.stringify(key)} — expected the finite Float32 bounds and the stated doubles`);
      }
    } catch (err) {
      probes.push(`the path key rounding to the finite Float32 bounds was refused: ${(err as Error).message}`);
    }
    const plants: Array<[string, string, string]> = [
      ['a field the writer does not write', plant((d) => (d.constraints[0].order = 1)), 'field "order" is not one this reader knows'],
      ['a slot that is not one', plant((d) => (d.constraints[0].slot = 'nowhere')), 'slot is "nowhere", not a slot of this document'],
      ['a bone that is not one', plant((d) => (d.constraints[0].bones = ['b', 'x'])), 'bones[1] "x" is not a bone of this document'],
      ['a mode the runtime reads as none', plant((d) => (d.constraints[0].positionMode = 'PERCENT')), 'positionMode is "PERCENT", none of fixed, percent'],
      ['a spacing mode that is not one', plant((d) => (d.constraints[0].spacingMode = 'even')), 'spacingMode is "even", none of length, fixed, percent, proportional'],
      ['a mix spelled as a string', plant((d) => (d.constraints[0].mixRotate = '1')), 'mixRotate is "1", not a finite number'],
      ['a vertex count the vertices do not hold', plant((d) => (att(d).vertexCount = 12)), 'vertexCount is 12, and the vertices hold 9 point(s)'],
      ['a vertex count not a multiple of 3', plant((d) => Object.assign(att(d), { vertexCount: 8, vertices: { weighted: false, xy: xy.slice(0, 16) } })), 'vertexCount is 8, not a multiple of 3'],
      ['lengths of the wrong count', plant((d) => (att(d).lengths = [1, 2])), 'lengths has 2 entry(ies) where the vertices make 3'],
      ['a flag spelled as a number', plant((d) => (att(d).closed = 1)), 'closed is 1, not a boolean'],
      ['a timeline that is not a path timeline', plant((d) => (pathTimelines(d)[0].name = 'offset')), '"offset" is not a path timeline'],
      ['an inherited constructor as a timeline name', plant((d) => (pathTimelines(d)[0].name = 'constructor')), 'timelines[0]: "constructor" is not a path timeline'],
      ['an inherited prototype accessor as a timeline name', plant((d) => (pathTimelines(d)[0].name = '__proto__')), 'timelines[0]: "__proto__" is not a path timeline'],
      ['a key field its timeline does not read', plant((d) => (pathTimelines(d)[0].keys[0].mixX = 1)), 'field "mixX" is not one this reader knows'],
      ['a mix curve of the wrong length', plant((d) => (pathTimelines(d)[1].keys[0].curve = [0.6, 0, 0.8, 1])), 'not "stepped" nor 12 finite numbers'],
      ['a path key time overflowing Float32', plant((d) => (pathTimelines(d)[0].keys[2].time = 1e50)), 'timelines[0].keys[2]: time 1e+50 exceeds the finite Float32 range'],
      ['a negative path position overflowing Float32', plant((d) => (pathTimelines(d)[0].keys[0].value = -1e50)), 'timelines[0].keys[0]: value -1e+50 exceeds the finite Float32 range'],
      ['a path spacing overflowing Float32', plant((d) => {
        pathTimelines(d)[0] = { name: 'spacing', keys: [{ time: 0, value: 1e50 }] };
      }), 'timelines[0].keys[0]: value 1e+50 exceeds the finite Float32 range'],
      ['an overflowing mixX inherited by mixY', plant((d) => (pathTimelines(d)[1].keys[0].mixX = 1e50)), 'timelines[1].keys[0]: mixX 1e+50 exceeds the finite Float32 range'],
      ['an overflowing mixY with finite mixX', plant((d) => (pathTimelines(d)[1].keys[0].mixY = 1e50)), 'timelines[1].keys[0]: mixY 1e+50 exceeds the finite Float32 range'],
    ];
    for (const [label, text, expected] of plants) {
      const refusal = coreRefusal(text);
      if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal.slice(0, 200)}"`}, not naming ${JSON.stringify(expected)}`);
    }
    const ok = probes.length === 0;
    say(
      'CP01_READ_MODEL_READS_EACH_PATH_RECORD_ATTACHMENT_AND_TIMELINE_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `a two-bone path constraint, its path and its position and mix timelines read — the mode folded, an absent mode the parser's, an absent mixY the mixX, closed and constantSpeed absent false and true, an absent key value 0 and mix 1, a key's absent mixY its mixX; the finite Float32 rounding boundary read and ${plants.length} plants each refused naming its path`),
      'issue #938: the core reads the path records the writer writes (`buildRigConstraint`, `buildRigPath`) and nothing else; every absent field reads what the runtime was measured to read (the `paths` and `pathAttachments` blocks of a dump of a record stating none), never a guess',
    );
  }

  // --- CP02: the walk — one bone over a grid of positions on three and four knots, open and closed, at constant speed and off the stated lengths, percent and fixed --
  if (parent) {
    const probes: string[] = [];
    let exact = 0;
    let total = 0;
    for (const knots of [3, 4]) for (const closed of [false, true]) for (const constantSpeed of [true, false]) for (const positionMode of ['percent', 'fixed']) {
      const xy = closed ? WALK_POINTS[knots].slice(0, knots * 6) : WALK_POINTS[knots];
      for (let i = 0; i <= 20; i++) {
        const position = positionMode === 'percent' ? Math.round((-0.25 + i * 0.075) * 1000) / 1000 : -80 + i * 30;
        const c = pathCompare(walkPair(xy, { closed, constantSpeed, lengths: pathLengthsOf(xy) }, { positionMode, position }));
        total++;
        if (c.identical) exact++;
        else if (probes.length < 3) probes.push(`${knots} knots ${closed ? 'closed' : 'open'} constantSpeed ${constantSpeed} ${positionMode} ${position}: ${c.first}`);
      }
    }
    const ok = exact === total;
    say(
      'CP02_THE_WALK_OVER_A_GRID_OF_POSITIONS_POSES_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${exact} of ${total} positions exact at tolerance 0 at the ten-thousand-unit amplifier: one bone on two and three curves, open and closed, constant speed and off the stated lengths, percent and fixed, before the start, along, and past the end`),
      'issue #938: where the runtime puts a bone at a length along a Bézier is its approximation, not the arc — a curve table of four forward-difference steps, a ten-step segment table inside the curve, the cubic evaluated at the parameter the table gives (the header of src/core/constraints_path.ts, with the readings that missed)',
    );
  }

  // --- CP03: a random population over every mode, setting, mix and curve poses as spine-core does --
  if (parent) {
    const r = pathPopulation(600, 93803, pathProbe);
    const ok = r.exact === 600;
    say(
      'CP03_A_PATH_CONSTRAINT_OVER_EVERY_MODE_SETTING_MIX_AND_CURVE_POSES_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, r.misses, `${r.exact} of 600 probes exact at tolerance 0 at the ten-thousand-unit amplifier (${r.samples} bone-samples): one to four bones in a chain or apart in all five inherit modes, the three rotate modes, the four spacing modes (negative spacing included), both position modes, offsets under reflecting slot bones, mixes of 0, between, and outside [0, 1], open and closed paths weighted or not, at constant speed or off stated lengths the geometry agrees with or not`),
      'issue #938: every rule of the path solver is a reading the dump fixed, each stated beside the readings that missed in the header of src/core/constraints_path.ts',
    );
  }

  // --- CP04: the walk's edge cases read as measured --
  if (parent) {
    const probes: string[] = [];
    const xy = [-30, 0, 0, 0, 30, 0, 60, 0, 90, 0, 100, 0, 110, 0, 180, 0, 210, 0, 240, 0, 270, 0, 300, 0];
    const chain = (c: Obj, att: Partial<PathAttachmentSpec> = {}): { spine: string; model: string } =>
      pathPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 20 }, { name: 'c', parent: 'b', x: 20, length: 20 }, ...amplify('b'), ...amplify('c')],
        slots: [{ name: 's', bone: 'root', attachment: 'p' }],
        paths: { s: { p: { xy, lengths: pathLengthsOf(xy), ...att } } },
        constraints: [{ type: 'path', name: 'k', bones: ['b', 'c'], slot: 's', positionMode: 'fixed', ...c }],
      });
    const collapsed = [0, 0, 10, 5, 10, 5, 10, 5, 10, 5, 40, 30, 70, 30, 100, 0, 130, 0];
    const cases: Array<[string, { spine: string; model: string }]> = [
      ['a next space of exactly 0 under chain: the next point\'s tangent', chain({ spacingMode: 'fixed', rotateMode: 'chain', position: 120, spacing: 0 })],
      ['a next space of 1e-7 under chain: the direction to it', chain({ spacingMode: 'fixed', rotateMode: 'chain', position: 120, spacing: 1e-7 })],
      ['a next space of −1e-7 under chain', chain({ spacingMode: 'fixed', rotateMode: 'chain', position: 120, spacing: -1e-7 })],
      ['length spacing below the bone\'s length, clamped to 0', chain({ spacingMode: 'length', rotateMode: 'chain', position: 200, spacing: -30 })],
      ['negative spacing back across a curve at constant speed', chain({ spacingMode: 'fixed', rotateMode: 'tangent', position: 100, spacing: -40 })],
      ['negative spacing back across a curve off the stated lengths', chain({ spacingMode: 'fixed', rotateMode: 'tangent', position: 100, spacing: -40 }, { constantSpeed: false })],
      ['the next point on the chain\'s tip, to rounding', chain({ spacingMode: 'fixed', rotateMode: 'chain', position: 200, spacing: -10 })],
      ['before the start', chain({ spacingMode: 'fixed', position: -35, spacing: 10 })],
      ['past the end', chain({ spacingMode: 'fixed', position: 290, spacing: 20 })],
      ['a closed path wrapped past 1 and below 0', pathPair({ bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 20 }, ...amplify('b')], slots: [{ name: 's', bone: 'root', attachment: 'p' }], paths: { s: { p: { xy: WALK_POINTS[3], closed: true, lengths: pathLengthsOf(WALK_POINTS[3]) } } }, constraints: [{ type: 'path', name: 'k', bones: ['b'], slot: 's', position: 1.37, rotateMode: 'chain' }] })],
      ['a negative mixRotate turns nothing', chain({ rotateMode: 'chain', position: 60, spacing: 5, mixRotate: -0.5 })],
      ['a mixRotate above 1', chain({ rotateMode: 'chainScale', position: 60, spacing: 5, mixRotate: 1.5, rotation: 20 })],
      ['a bone of length 0', pathPair({ bones: [{ name: 'root' }, { name: 'b', parent: 'root' }, { name: 'c', parent: 'b', x: 20, length: 20 }, ...amplify('b'), ...amplify('c')], slots: [{ name: 's', bone: 'root', attachment: 'p' }], paths: { s: { p: { xy, lengths: pathLengthsOf(xy) } } }, constraints: [{ type: 'path', name: 'k', bones: ['b', 'c'], slot: 's', rotateMode: 'chainScale', spacingMode: 'proportional', spacing: 0.1, position: 0.2 }] })],
      ['a slot showing no path at setup: nothing moves', pathPair({ bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 20 }, ...amplify('b')], slots: [{ name: 's', bone: 'root' }], paths: { s: { p: { xy, lengths: pathLengthsOf(xy) } } }, constraints: [{ type: 'path', name: 'k', bones: ['b'], slot: 's', position: 0.5 }] })],
      ['a collapsed curve at its start: the parameter NaN', walkPair(collapsed, { lengths: pathLengthsOf(collapsed) }, { position: 0, rotateMode: 'chain' })],
    ];
    for (const [label, pair] of cases) {
      const c = pathCompare(pair);
      if (!c.identical) probes.push(`${label}: ${c.first}`);
    }
    const ok = probes.length === 0;
    say(
      'CP04_THE_WALKS_EDGE_CASES_READ_AS_MEASURED',
      ok,
      probeDetail(ok, probes, `${cases.length} cases exact at tolerance 0: a zero next space takes the tangent and a space of ±1e-7 the direction, length spacing clamped at 0, a negative space walking back across a curve extrapolating its cubic, the next point on the chain's tip, before the start and past the end, a closed path wrapped, a negative and an over-1 mixRotate, a bone of length 0, a slot showing no path, a NaN parameter`),
      'issue #938: each case is the reading that separated the runtime\'s rule from the obvious one — an ε test for the zero space missed 157 of 2,000 probes, a start-of-curve clamp for a negative parameter 11, an unclamped length spacing 16 (the header of src/core/constraints_path.ts)',
    );
  }

  // --- CP05: a stated lengths is read off the stated table, and constant speed reads none (issue #804) --
  if (parent) {
    const probes: string[] = [];
    let held = 0;
    const rnd = mix32(80405);
    const R = within(rnd);
    for (let i = 0; i < 120; i++) {
      const closed = rnd() < 0.4;
      // Two curves at least: over one, the stated total only scales a fraction it then divides out again.
      const curves = 2 + Math.floor(rnd() * 3);
      const xy = pathPoints(rnd, closed ? 3 * curves : 3 * (curves + 1));
      let total = 0;
      // Five non-float32 decimals: the runtime reads the stated numbers as the doubles the text spells.
      const stated = pathLengthsOf(xy).map(() => Math.round((total += R(5, 120)) * 100000) / 100000);
      const c: Obj = { position: R(0, 1), spacingMode: 'percent', spacing: R(0, 0.3), rotateMode: 'chain' };
      for (const constantSpeed of [true, false]) {
        const off = pathCompare(walkPair(xy, { closed, constantSpeed, lengths: stated }, c));
        if (!off.identical) {
          probes.push(`probe ${i} constantSpeed ${constantSpeed}, stated lengths off the geometry: ${off.first}`);
          continue;
        }
        const on = coreDump(readModel(walkPair(xy, { closed, constantSpeed, lengths: pathLengthsOf(xy) }, c).model), ONE_SAMPLE);
        const same = JSON.stringify(on.setup.bones) === JSON.stringify(coreDump(readModel(walkPair(xy, { closed, constantSpeed, lengths: stated }, c).model), ONE_SAMPLE).setup.bones);
        if (same !== constantSpeed) probes.push(`probe ${i} constantSpeed ${constantSpeed}: the stated table ${same ? 'moved nothing' : 'moved the bones'}`);
        else held++;
      }
    }
    const ok = probes.length === 0;
    say(
      'CP05_STATED_LENGTHS_ARE_WALKED_OFF_THE_TABLE_AND_CONSTANT_SPEED_READS_NONE',
      ok,
      probeDetail(ok, probes, `${held} of 240 probes exact at tolerance 0 with a stated \`lengths\` that disagrees with the geometry, spelled with five non-float32 decimals: at constant speed the bones stand where the geometry's own table puts them, and off it they stand where the stated table does`),
      'issue #804: the runtime measures a constant-speed path itself every pose and reads the stated `lengths` only when constantSpeed is false, as doubles — read as float32 they missed 697 of 1,000, measured off the geometry instead 711 of 1,000',
    );
  }

  // --- CP06: which slot bone the offset reads — the runtime's update order, and the previous pose's --
  if (parent) {
    const probes: string[] = [];
    const local = [-30, 0, 0, 0, 30, 40, 60, 40, 90, 40, 120, -20, 150, 0, 180, 0, 210, 0];
    const weighted = (bone: string): Array<Array<{ bone: string; x: number; y: number; w: number }>> => {
      const out: Array<Array<{ bone: string; x: number; y: number; w: number }>> = [];
      for (let i = 0; i < local.length; i += 2) out.push([{ bone, x: local[i], y: local[i + 1], w: 1 }]);
      return out;
    };
    const bones: Obj[] = [{ name: 'root' }, { name: 'y', parent: 'root', rotation: 10, x: 3 }, { name: 'x', parent: 'y', rotation: 20, x: 5, length: 10 }, { name: 'u', parent: 'root', x: 40, y: 7 }, { name: 't', parent: 'root', x: 30, y: 30 }, { name: 'b', parent: 'root', length: 20 }, ...amplify('b'), { name: 'z', parent: 'root', scaleX: -1, x: 2 }];
    const path = { type: 'path', name: 'k', bones: ['b'], slot: 's', position: 0.3, rotation: 30 };
    const flip = { type: 'transform', name: 'flip', bones: ['y'], source: 'z', properties: { scaleX: { to: { scaleX: { scale: -1 } } } } };
    const sourceX = { type: 'transform', name: 'tr', bones: ['u'], source: 'x', properties: { x: { to: { x: {} } } }, mixX: 0.5 };
    const cases: Array<[string, Obj[], Obj[], boolean]> = [
      ['weighted off u, the slot bone x ordered by nothing: the previous pose\'s (all zeros at setup)', bones, [path], true],
      ['an unweighted path: its slot bone ordered by the constraint', bones, [path], false],
      ['an earlier ik whose target is x', bones, [{ type: 'ik', name: 'i', bones: ['u'], target: 'x' }, path], true],
      ['an earlier ik on y, x its child: reset, not ordered', bones, [{ type: 'ik', name: 'i', bones: ['y'], target: 't' }, path], true],
      ['an earlier transform whose source is x', bones, [sourceX, path], true],
      ['x the parent of the constrained bone', bones.map((b) => (b.name === 'b' ? { ...b, parent: 'x' } : b)), [path], true],
      ['x ordered, then its parent reflected: the world it was ordered with', bones, [sourceX, flip, path], true],
      ['x moved in place by an earlier transform: as it left it', bones, [{ type: 'transform', name: 'mv', bones: ['x'], source: 'z', properties: { scaleX: { to: { scaleX: { scale: -1 } } } } }, path], true],
    ];
    for (const [label, bs, constraints, isWeighted] of cases) {
      const pair = pathPair({ bones: bs, slots: [{ name: 's', bone: 'x', attachment: 'p' }], paths: { s: { p: isWeighted ? { weighted: weighted('u'), lengths: pathLengthsOf(local) } : { xy: local, lengths: pathLengthsOf(local) } } }, constraints, keys: { k: { position: [{ time: 0, value: 0.3 }, { time: 1, value: 0.6 }] } } });
      const c = pathCompare(pair, GRID9);
      if (!c.identical) probes.push(`${label}: ${c.first}`);
    }
    // The previous pose read at a sample is the sample before, in the oracle's order: the core poses it with the setup's reading, and leaves the samples out by name when the slot bone's reflection changes.
    const flipping = pathPair({ bones, slots: [{ name: 's', bone: 'x', attachment: 'p' }], paths: { s: { p: { weighted: weighted('u'), lengths: pathLengthsOf(local) } } }, constraints: [path], boneKeys: { y: { scale: [{ time: 0, x: 1, y: 1 }, { time: 1, x: -1, y: 1 }] } } });
    const flipped = coreDump(readModel(flipping.model, 'the flipping probe'), GRID9);
    const why = flipped.absent?.find((x) => x[0] === 'animations.bones')?.[1] ?? '';
    if (!why.includes('reads slot bone "x" from the previous pose')) probes.push(`a slot bone read from the previous pose whose reflection flips across the samples: ${why === '' ? 'posed' : `left out as "${why}"`}`);
    const setupOnly = pathCompare(flipping, { ...GRID9, samples: 1 });
    if (setupOnly.rows.find((r) => r.name === '(setup)')?.findings.length !== 0) probes.push(`the flipping probe's setup pose: ${setupOnly.first}`);
    const r = pathPopulation(300, 60606, (rnd) => {
      const spec = pathProbe(rnd);
      const att = spec.paths.s.p;
      if (att.weighted === undefined) att.weighted = (att.xy ?? []).reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i, xy) => (i % 2 === 0 ? [...acc, [{ bone: 'w1', x: v, y: xy[i + 1], w: 1 }]] : acc), []);
      delete att.xy;
      return spec;
    });
    if (r.exact !== 300) probes.push(`weighted population: ${r.exact} of 300 — ${r.misses.join('; ')}`);
    const ok = probes.length === 0;
    say(
      'CP06_A_WEIGHTED_PATH_AND_THE_SLOT_BONE_ITS_OFFSET_READS_POSE_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${cases.length} cases of which slot bone the offset reads, exact at the setup pose and nine samples; a slot bone whose reflection flips across the samples left out by name, its setup pose exact; ${r.exact} of 300 weighted probes exact (${r.samples} bone-samples)`),
      'issue #938: a weighted path orders only its bound bones, so the runtime may read its slot bone before this pose has set it — as the constraint that last ordered or moved it left it, or as the previous pose did (all zeros on a new skeleton). Reading it fresh missed 3 of these cases and 9 of 783 random update orders (the header of src/core/constraints_path.ts)',
    );
  }

  // --- CP07: the update order with path, ik and transform constraints on random rigs poses as spine-core does --
  if (parent) {
    const rnd = mix32(70707);
    const R = within(rnd);
    const pick = pickOf(rnd);
    let exact = 0;
    let n = 0;
    let samples = 0;
    const misses: string[] = [];
    while (n < 200) {
      const bones: Obj[] = [{ name: 'root' }];
      for (let k = 1; k <= 9; k++) {
        const b: Obj = { name: `b${k}`, parent: k === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
        if (rnd() < 0.2) b.inherit = pick(MODES5.slice(1));
        bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
      }
      const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
      const below = (top: string, x: string): boolean => {
        for (let at = parentOf.get(x); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
        return false;
      };
      const names = bones.slice(1).map((b) => b.name as string);
      const closed = rnd() < 0.4;
      const curves = 1 + Math.floor(rnd() * 3);
      const points = closed ? 3 * curves : 3 * (curves + 1);
      const local: number[] = [];
      for (let i = 0; i < points; i++) local.push(R(-80, 80), R(-80, 80));
      const att: PathAttachmentSpec = { lengths: pathLengthsOf(local), ...(closed ? { closed: true } : {}), ...(rnd() < 0.5 ? { constantSpeed: false } : {}) };
      if (rnd() < 0.5) att.weighted = local.reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i) => (i % 2 === 0 ? [...acc, [{ bone: pick(names), x: v, y: local[i + 1], w: 0.5 }, { bone: pick(names), x: R(-80, 80), y: R(-80, 80), w: 0.5 }]] : acc), []);
      else att.xy = local;
      const constraints: Obj[] = [];
      for (let k = 0, count = 2 + Math.floor(rnd() * 4); k < count; k++) {
        const kind = pick(['path', 'path', 'ik1', 'ik2', 'transform']);
        if (kind === 'path') {
          const bs = [pick(names)];
          for (let j = 0; j < 3 && rnd() < 0.6; j++) {
            const kids = names.filter((x) => parentOf.get(x) === bs[bs.length - 1]);
            if (kids.length === 0) break;
            bs.push(pick(kids));
          }
          const c: Obj = { type: 'path', name: `k${k}`, bones: bs, slot: 's', rotateMode: pick(['tangent', 'chain', 'chainScale']), spacingMode: pick(['length', 'fixed', 'percent', 'proportional']), positionMode: pick(['percent', 'fixed']) };
          c.position = c.positionMode === 'percent' ? R(-0.2, 1.2) : R(-30, 300);
          c.spacing = c.spacingMode === 'percent' || c.spacingMode === 'proportional' ? R(-0.1, 0.4) : R(-10, 40);
          if (rnd() < 0.3) c.rotation = R(-90, 90);
          for (const m of ['mixRotate', 'mixX', 'mixY']) if (rnd() < 0.3) c[m] = pick([0, R(0, 1)]);
          constraints.push(c);
        } else if (kind === 'ik2') {
          const child = pick(names.filter((x) => parentOf.get(x) !== 'root'));
          if (child === undefined) continue;
          const parent = parentOf.get(child) as string;
          const targets = names.filter((x) => x !== parent && x !== child && !below(parent, x));
          if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [parent, child], target: pick(targets), mix: pick([1, R(0, 1)]), bendPositive: rnd() < 0.5 });
        } else if (kind === 'ik1') {
          const b = pick(names);
          const targets = names.filter((x) => x !== b && !below(b, x));
          if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
        } else {
          const b = pick(names);
          const sources = names.filter((x) => x !== b && !below(b, x));
          const props = [...TRANSFORM_PROPERTIES];
          if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { [pick(props)]: { to: { [pick(props)]: {} } } }, ...(rnd() < 0.3 ? { localTarget: true } : {}) });
        }
      }
      if (!constraints.some((c) => c.type === 'path')) continue;
      n++;
      const c = pathCompare(pathPair({ bones: [...bones, ...names.flatMap((x) => amplify(x))], slots: [{ name: 's', bone: pick(names), attachment: 'p' }], paths: { s: { p: att } }, constraints }));
      samples += c.boneSamples;
      if (c.identical) exact++;
      else if (misses.length < 3) misses.push(`rig ${n}: ${c.first}`);
    }
    const ok = exact === 200;
    say(
      'CP07_THE_UPDATE_ORDER_WITH_PATH_IK_AND_TRANSFORM_ON_RANDOM_RIGS_POSES_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, misses, `${exact} of 200 random nine-bone rigs exact at tolerance 0 (${samples} bone-samples), each with two to five path, ik and transform constraints in random order — paths walking curves bound to bones earlier constraints move, slot bones below constrained bones, constrained bones read by later constraints`),
      'issue #938: a path constraint runs in the list\'s order like the others and moves its bones in world space, read back into local values at once (2e-i\'s rule); what it reads is the bones as the earlier constraints left them, but for its slot bone, which CP06 holds',
    );
  }

  // --- CP08: the path timelines at a sample time pose as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const xy = [-30, 0, 0, 0, 30, 40, 60, 40, 90, 40, 120, -20, 150, 0, 180, 0, 210, 0];
    const timelines: Array<[string, Record<string, Obj[]>]> = [
      ['position, linear', { position: [{ time: 0, value: 0 }, { time: 1, value: 1 }] }],
      ['position, Bézier from 0.2', { position: [{ time: 0.2, value: 0.1, curve: [0.4, 0.9, 0.7, 0.2] }, { time: 1.3, value: 0.8 }] }],
      ['position, stepped', { position: [{ time: 0, value: 0.2, curve: 'stepped' }, { time: 0.5, value: 0.6 }, { time: 1, value: 0.9 }] }],
      ['position, a key stating no value', { position: [{ time: 0.1 }, { time: 0.9, value: 0.7 }] }],
      ['spacing', { spacing: [{ time: 0, value: 0 }, { time: 1, value: 15, curve: [1.2, 3, 1.6, 12] }, { time: 2, value: -5 }] }],
      ['mix, three channels with a Bézier', { mix: [{ time: 0, mixRotate: 0, mixX: 0, mixY: 0 }, { time: 1, mixRotate: 1, mixX: 0.5, mixY: 0.2, curve: [1.2, 1, 1.5, 0, 1.1, 0.5, 1.3, 1, 1.4, 0.2, 1.6, 0.9] }, { time: 2, mixRotate: 0.3, mixX: 1, mixY: 1 }] }],
      ['mix, keys stating some channels', { mix: [{ time: 0.2, mixX: 0.4 }, { time: 1, mixRotate: 0.2 }, { time: 1.5 }] }],
      ['all three', { position: [{ time: 0, value: 0.9 }, { time: 2, value: 0.05 }], spacing: [{ time: 0.5, value: 4 }, { time: 1.5, value: 30 }], mix: [{ time: 0, mixRotate: 1, mixX: 1, mixY: 1 }, { time: 2, mixRotate: 0.5, mixX: 0.7, mixY: 0.1 }] }],
    ];
    let samples = 0;
    let moved = 0;
    for (const rotateMode of ['tangent', 'chain', 'chainScale']) for (const [label, keys] of timelines) {
      const spec: PathSpec = {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 20 }, { name: 'c', parent: 'b', x: 20, length: 20 }, ...amplify('b'), ...amplify('c')],
        slots: [{ name: 's', bone: 'root', attachment: 'p' }],
        paths: { s: { p: { xy, lengths: pathLengthsOf(xy) } } },
        constraints: [{ type: 'path', name: 'k', bones: ['b', 'c'], slot: 's', position: 0.3, spacing: 2, rotateMode, mixX: 0.8 }],
        keys: { k: keys },
      };
      const c = pathCompare(pathPair(spec), DENSE);
      samples += c.boneSamples;
      if (!c.identical) probes.push(`${rotateMode}, ${label}: ${c.first}`);
      // The keys are what moves the bones: the same skeleton without them poses otherwise.
      const still = coreDump(readModel(pathPair({ ...spec, keys: undefined }).model), DENSE);
      const keyed = coreDump(readModel(pathPair(spec).model), DENSE);
      if (JSON.stringify(still.animations) !== JSON.stringify(keyed.animations)) moved++;
    }
    if (moved !== timelines.length * 3) probes.push(`${moved} of ${timelines.length * 3} keyed probes pose otherwise than their skeleton unkeyed, so a probe held nothing`);
    const ok = probes.length === 0;
    say(
      'CP08_THE_PATH_TIMELINES_AT_A_SAMPLE_TIME_POSE_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${timelines.length * 3} keyed skeletons — position, spacing and mix, linear, stepped and Bézier, keys stating some channels, the three rotate modes — exact at 200 dense samples at tolerance 0 (${samples} bone-samples), each posing otherwise than unkeyed`),
      'issue #938: construct 4\'s key search and curves (`keyIndexAt`, `channelAt`) evaluate the three path timelines; before the first key the constraint\'s own values; an absent key value reads 0, an absent mix 1 and an absent mixY the key\'s mixX — the parser\'s, measured here',
    );
  }

  // --- CP09: every row declaring path constraints (and nothing not admitted) poses its bones, vertices and samples as spine-core does --
  if (parent) {
    const probes: string[] = [];
    let judged = 0;
    let denseSamples = 0;
    for (const b of built) {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (!existsSync(path)) continue;
      const model = readModel(readFileSync(path, 'utf8'), path);
      if (!model.constraints.some((c) => c.kind === 'path') || !model.constraints.every((c) => ADMITTED_CONSTRAINT_KINDS.includes(c.kind))) continue;
      const row = rows.find((r) => r.name === b.name);
      if (row === undefined || row.blocks === null) continue;
      judged++;
      if (row.verdict !== 'IDENTICAL') probes.push(`${b.name}: ${row.verdict} — ${row.why}`);
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), DENSE);
      const core = coreDump(model, DENSE);
      const c = compareDumps(spine, core, { xy: 0, m: 0 });
      if (!c.identical) probes.push(`${b.name} at 200 dense samples: ${c.first}`);
      if (c.skipped.some((x) => x.startsWith('paths') || x.startsWith('pathAttachments'))) probes.push(`${b.name}: the path blocks were not compared — ${c.skipped.join('; ')}`);
      denseSamples += c.boneSamples;
    }
    if (judged === 0) probes.push('no row declares a path constraint and nothing not admitted, so the corpus held nothing');
    const ok = probes.length === 0;
    say(
      'CP09_EVERY_ROW_DECLARING_PATH_CONSTRAINTS_POSES_ITS_BONES_VERTICES_AND_SAMPLES_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${judged} row(s) declaring path constraints IDENTICAL on every block the core poses and on the paths and pathAttachments blocks, and again at 200 dense samples at tolerance 0 (${denseSamples} bone-samples)`),
      'issue #938, construct 5\'s second cut admitted: the rows whose constraints are all admitted and include a path are judged on every block (#380 §5 — admitted when the gate reads identical on every row using it and a plant turns it red, CP10)',
    );
  }

  // --- CP10: a position moved, a mix scaled and a mode swapped in a copy each turn exactly the rows using a path red --
  unit('CP10', () => {
    const probes: string[] = [];
    const targets = built.filter((b) => {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (!existsSync(path)) return false;
      const m = readModel(readFileSync(path, 'utf8'), path);
      return m.constraints.length > 0 && m.constraints.every((c) => ADMITTED_CONSTRAINT_KINDS.includes(c.kind));
    });
    const declaresPath = (b: BuiltRow): boolean => readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).constraints.some((c) => c.kind === 'path');
    const PLANTS: Array<[string, ConstraintPlant]> = [
      ['every path position moved by 1%', (rs) => rs.map((r) => (r.kind === 'path' ? { ...r, position: r.positionMode === 'percent' ? r.position + 0.01 : r.position + 1 } : r))],
      ['every path mix × 0.9', (rs) => rs.map((r) => (r.kind === 'path' ? { ...r, mixRotate: r.mixRotate * 0.9, mixX: r.mixX * 0.9, mixY: r.mixY * 0.9 } : r))],
      // The position mode, not the rotate mode: on one bone at a spacing of 0 — gallery/ride's — tangent and chain pose alike (the chain turns to the next point's tangent, which is its own), so that swap is no difference to plant.
      ['every position mode swapped', (rs) => rs.map((r) => (r.kind === 'path' ? { ...r, positionMode: r.positionMode === 'percent' ? 'fixed' : 'percent' } : r))],
    ];
    const lines: string[] = [];
    const using = targets.filter(declaresPath).map((b) => b.name);
    if (using.length === 0) probes.push('no compared row declares a path constraint, so no plant had a row to turn red');
    for (const [label, plant] of PLANTS) {
      const planted = gateBuilt(targets, { constraints: plant });
      const red = planted.filter((r) => r.blocks !== null && (r.blocks['setup.bones'].verdict === 'DIFF' || r.blocks['animations.bones'].verdict === 'DIFF')).map((r) => r.name);
      if (JSON.stringify(red) !== JSON.stringify(using)) probes.push(`${label}: red on [${red.join(', ')}], the rows declaring a path are [${using.join(', ')}]`);
      if (planted.some((r) => r.blocks !== null && r.blocks['setup.slots'].verdict === 'DIFF')) probes.push(`${label}: turned a slot row red`);
      lines.push(`${label} ${red.length} of ${targets.length} red`);
    }
    const ok = probes.length === 0;
    say(
      'CP10_A_POSITION_MOVED_A_MIX_SCALED_AND_A_MODE_SWAPPED_IN_A_COPY_EACH_TURN_EXACTLY_THE_ROWS_USING_A_PATH_RED',
      ok,
      probeDetail(ok, probes, `over the ${targets.length} rows declaring only admitted kinds, ${using.length} of them a path: ${lines.join('; ')}; no slot row moved`),
      'issue #380 §5: a construct is admitted when its planted difference turns the gate red on the rows using it — a gate nobody has seen fail is not a gate. The plant is a copy passed through the core\'s `constraints` hook, never a change in src/',
    );
  });

  // --- CP11: every path field no compared row reaches is a HOLE by name, and a probe reaches it --
  if (parent) {
    const probes: string[] = [];
    const holes = pathReachLines(rows).filter((l) => l.startsWith('  HOLE')).map((l) => l.slice('  HOLE  paths '.length).split(':')[0]);
    const reached = Object.fromEntries(PATH_CENSUS_FIELDS.map((f) => [f, 0])) as Record<PathCensusField, number>;
    for (const text of pathProbeModels) {
      const c = pathCensusOf(text);
      for (const f of PATH_CENSUS_FIELDS) reached[f] += c[f];
    }
    const unreached = holes.filter((h) => reached[h as PathCensusField] === 0);
    if (unreached.length > 0) probes.push(`HOLE(s) no probe reaches: ${unreached.join(', ')}`);
    const ok = probes.length === 0;
    say(
      'CP11_EVERY_PATH_FIELD_NO_COMPARED_ROW_REACHES_IS_A_HOLE_BY_NAME_AND_A_PROBE_REACHES_IT',
      ok,
      probeDetail(ok, probes, `${holes.length} HOLE(s) over the compared rows — ${holes.join(', ')} — each reached by the CP02–CP08 probes at tolerance 0; the probes' census over ${pathProbeModels.length} probe document(s): ${PATH_CENSUS_FIELDS.map((f) => `${f} ${reached[f]}`).join(', ')}`),
      'issue #380 §4: a construct no row uses is a HOLE, never a pass, and a HOLE is covered by a probe or it is not covered at all',
    );
    for (const line of pathReachLines(rows)) if (line.startsWith('  HOLE')) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  }

  // --- CP12: the paths' census counts a hand-made document as computed by hand, and each path the core cannot pose is left out by name --
  if (parent) {
    const probes: string[] = [];
    const xy = WALK_POINTS[3];
    const local = WALK_POINTS[3];
    const bones: Obj[] = [{ name: 'root' }, { name: 'b', parent: 'root', length: 10 }, { name: 'c', parent: 'b', x: 10, length: 10 }, { name: 'x', parent: 'root' }, { name: 't', parent: 'root', x: 5 }];
    const weighted = local.reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i) => (i % 2 === 0 ? [...acc, [{ bone: 't', x: v, y: local[i + 1], w: 1 }]] : acc), []);
    const spec: PathSpec = {
      bones,
      slots: [{ name: 's', bone: 'x', attachment: 'p' }, { name: 'o', bone: 'c', attachment: 'q' }, { name: 'n', bone: 'root' }],
      paths: { s: { p: { weighted, lengths: pathLengthsOf(local) } }, o: { q: { xy, closed: true, constantSpeed: false, lengths: pathLengthsOf(xy) } }, n: {} },
      constraints: [
        { type: 'ik', name: 'i', bones: ['c'], target: 't' },
        { type: 'path', name: 'one', bones: ['b'], slot: 's', rotation: 10, spacing: -2, positionMode: 'percent', position: 1.2 },
        { type: 'path', name: 'two', bones: ['b', 'c'], slot: 'o', rotateMode: 'chainScale', spacingMode: 'proportional', positionMode: 'fixed', mixX: 0.5, mixY: 0 },
        { type: 'path', name: 'none', bones: ['c'], slot: 'n', rotateMode: 'chain', spacingMode: 'fixed' },
      ],
      keys: { one: { position: [{ time: 0, value: 0, curve: [0.3, 0.2, 0.6, 0.9] }, { time: 1, value: 1 }] }, two: { mix: [{ time: 0, mixRotate: 1, mixX: 1, mixY: 1 }], spacing: [{ time: 0, value: 1 }] } },
    };
    const text = pathPair(spec).model;
    const c = pathCensusOf(text);
    // By hand: three path constraints — one on a weighted open path at constant speed (percent 1.2 past its end, a negative spacing, an offset whose
    // slot bone x nothing orders), one on a closed path off its stated lengths (two bones, chainScale, proportional, fixed, mixes 0.5 and 0), one
    // on a slot that shows no path (chain, fixed); the second walks a curve on c, which the ik before it moves; three path timelines, one a Bézier.
    const expected: Partial<Record<PathCensusField, number>> = {
      path: 3, 'path.oneBone': 2, 'path.severalBones': 1, 'path.positionFixed': 1, 'path.positionPercent': 2,
      'path.spacingLength': 1, 'path.spacingFixed': 1, 'path.spacingProportional': 1, 'path.spacingPercent': 0, 'path.spacingNegative': 1,
      'path.tangent': 1, 'path.chain': 1, 'path.chainScale': 1, 'path.offsetRotation': 1, 'path.mixPartial': 1, 'path.mixZero': 1,
      'path.open': 1, 'path.closed': 1, 'path.constantSpeed': 1, 'path.statedLengths': 1, 'path.weighted': 1, 'path.beyondEnds': 1,
      'path.slotBoneEarlier': 0, 'path.slotBonePrevious': 1, 'path.noPathShown': 1, 'path.afterConstraint': 1,
      'path.timelinePosition': 1, 'path.timelineSpacing': 1, 'path.timelineMix': 1, 'path.timelineBezier': 1,
    };
    for (const [f, n] of Object.entries(expected)) if (c[f as PathCensusField] !== n) probes.push(`${f}: counted ${c[f as PathCensusField]}, by hand ${n}`);
    // The same document through the gate's instrument, whole: the paths and pathAttachments blocks among what is compared.
    const whole = pathCompare(pathPair(spec), GRID9);
    if (!whole.identical) probes.push(`the hand-made document: ${whole.first}`);
    // A deformed path is posed since issue #955 (src/core/deform.ts): the walk reads the deformed curve, exact, and a different pose from the undeformed one.
    const deformedSpec: PathSpec = { ...spec, deform: { slot: 'o', attachment: 'q', keys: [{ time: 0, offset: 2, vertices: [3, -4, 5, 6] }, { time: 1 }] } };
    const deformedPath = pathCompare(pathPair(deformedSpec), GRID9);
    if (!deformedPath.identical || deformedPath.skipped.some((x) => x.startsWith('animations.bones'))) probes.push(`a deformed path: ${deformedPath.skipped.find((x) => x.startsWith('animations.bones')) ?? deformedPath.first}`);
    if (JSON.stringify(coreDump(readModel(pathPair(deformedSpec).model), GRID9).animations) === JSON.stringify(coreDump(readModel(text), GRID9).animations)) probes.push('a deformed path posed as the undeformed one, so the probe held nothing about the deform');
    // Left out by name: an attachment keyed on a path's slot, a deformed path whose placeholder two skins fill, skins disagreeing over the slot's placeholder.
    const absences: Array<[string, PathSpec, string, string]> = [
      ['an attachment timeline on the slot a path walks', { ...spec, slotKeys: { o: [{ time: 0.5, name: null }] } }, 'animations.bones', 'keys the attachment of slot "o", which path constraint "two" walks'],
      ['a deformed path whose placeholder two skins fill alike', { ...deformedSpec, skins: [{ name: 'other', paths: { o: { q: { xy, closed: true, constantSpeed: false, lengths: pathLengthsOf(xy) } } } }] }, 'animations.bones', 'deforms path attachment "q" (skin "default", slot "o"), a placeholder skins "default", "other" fill'],
      ['skins disagreeing over the slot a path walks', { ...spec, skins: [{ name: 'other', paths: { o: { q: { xy: xy.map((v) => v * 2), closed: true, lengths: pathLengthsOf(xy.map((v) => v * 2)) } } } }] }, 'setup.bones', 'path constraint "two" walks slot "o", whose placeholder "q" skins "default", "other" fill differently'],
    ];
    for (const [label, s, block, expectedWhy] of absences) {
      const core = coreDump(readModel(pathPair(s).model, label), GRID9);
      const why = core.absent?.find((x) => x[0] === block)?.[1] ?? '';
      if (!why.includes(expectedWhy)) probes.push(`${label}: ${block} ${why === '' ? 'posed' : `left out as "${why.slice(0, 160)}"`}, not naming ${JSON.stringify(expectedWhy)}`);
    }
    const ok = probes.length === 0;
    say(
      'CP12_THE_PATHS_CENSUS_COUNTS_A_HAND_MADE_DOCUMENT_AS_COMPUTED_BY_HAND_AND_WHAT_THE_CORE_CANNOT_POSE_IS_LEFT_OUT_BY_NAME',
      ok,
      probeDetail(ok, probes, `${Object.keys(expected).length} census fields of a three-path document counted as by hand, the document exact at nine samples with its paths and pathAttachments blocks, and exact again with its closed path deformed (issue #955); ${absences.length} documents the core cannot pose each left out naming why — an attachment timeline on a path's slot, a deformed path whose placeholder two skins fill, skins disagreeing over a path's placeholder`),
      'issue #938: a census that miscounts turns a HOLE into a REACH in silence; and a path the core cannot pose exactly is SKIP by name, never a guess',
    );
  }

  // --- CP13: a physics constraint and a slider before a weighted path set its slot bone in the update order as spine-core does --
  if (parent) {
    const probes: string[] = [];
    // One weighted path (bound to w1, not to its slot bone sb) with an offset: its sign reads sb as the update order last set it —
    // fresh, the offset turns one way ('turned'); from the previous pass (zeros at setup) or reflected, the other ('negated').
    const bones: Obj[] = [
      { name: 'root' }, { name: 'sp', parent: 'root', x: 5, rotation: 10 }, { name: 'sb', parent: 'sp', x: 3, y: 4, rotation: 20 },
      { name: 'sc', parent: 'sb', x: 7, rotation: 5 }, { name: 'w1', parent: 'root', x: 1, y: 2 }, { name: 'o', parent: 'root', x: -4 },
      { name: 'b', parent: 'root', length: 10 }, ...amplify('b'),
    ];
    const points = [[-10, 0], [0, 0], [10, 20], [60, 30], [90, 0], [100, -5]];
    const w1 = bones.findIndex((b) => b.name === 'w1');
    const spineAtt = { type: 'path', vertexCount: 6, vertices: points.flatMap(([x, y]) => [1, w1, x, y, 1]), lengths: [100, 200] };
    const modelAtt = { kind: 'path', vertexCount: 6, vertices: { weighted: true, bindings: points.map(([x, y]) => [{ bone: 'w1', x, y, weight: 1 }]) }, lengths: [100, 200] };
    type Keys = Record<string, Record<string, Obj[]>>;
    const orderPair = (before: Obj[], anims: Record<string, Keys>, after: Obj[] = []): { spine: string; model: string } => {
      const constraints = [...before, { type: 'path', name: 'k', bones: ['b'], slot: 's', rotation: 30 }, ...after];
      const all: Record<string, Keys> = { a: { o: { rotate: [{ time: 0, value: 1 }, { time: 1, value: 2 }] } }, ...anims };
      const spine = { skeleton: { spine: '4.3.13' }, bones, slots: [{ name: 's', bone: 'sb', attachment: 'p' }], constraints, skins: [{ name: 'default', attachments: { s: { p: spineAtt } } }], animations: Object.fromEntries(Object.entries(all).map(([n, k]) => [n, { bones: k }])) };
      const model = {
        spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [{ name: 's', bone: 'sb', setup: 'p' }],
        skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: { p: modelAtt } } }],
        constraints: constraints.map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })), events: [],
        animations: Object.entries(all).map(([name, k]) => ({ name, duration: 0, bones: Object.entries(k).map(([n, tls]) => ({ name: n, timelines: Object.entries(tls).map(([t, keys]) => ({ name: t, keys })) })), slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] })),
        images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
      };
      return { spine: JSON.stringify(spine), model: JSON.stringify(model) };
    };
    const phys = (bone: string): Obj => ({ type: 'physics', name: `ph_${bone}`, bone, rotate: 1, x: 1 });
    const slide = (dial: string | null): Obj => (dial === null ? { type: 'slider', name: 'sl', animation: 'x', time: 0.5 } : { type: 'slider', name: 'sl', animation: 'x', bone: dial, property: 'rotate', scale: 0.01, local: true });
    const keys = (bone: string, flip: boolean): Record<string, Keys> => ({ x: { [bone]: flip ? { scale: [{ time: 0, x: -1, y: 1 }] } : { rotate: [{ time: 0, value: 40 }] } } });
    const readsSc = { type: 'transform', name: 't2', bones: ['o'], source: 'sc', mixRotate: 0.5 };
    // Each case with the reading spine-core gave; the rejected rule each one separates is named beside it.
    const cases: Array<[string, { spine: string; model: string }, 'turned' | 'negated']> = [
      ['the path alone', orderPair([], {}), 'negated'],
      ['a transform on sb', orderPair([{ type: 'transform', name: 't', bones: ['sb'], source: 'o', mixRotate: 0.5 }], {}), 'turned'],
      ['physics on sb (physics ordering nothing misses)', orderPair([phys('sb')], {}), 'turned'],
      ['physics on sb\'s parent', orderPair([phys('sp')], {}), 'negated'],
      ['physics on sb\'s child (its parents ordered first)', orderPair([phys('sc')], {}), 'turned'],
      ['physics on another bone', orderPair([phys('o')], {}), 'negated'],
      ['physics on sb after the path', orderPair([], {}, [phys('sb')]), 'negated'],
      ['a slider keying sb (a slider ordering its keyed bones misses)', orderPair([slide(null)], keys('sb', false)), 'negated'],
      ['a slider keying sb\'s child', orderPair([slide(null)], keys('sc', false)), 'negated'],
      ['a slider on dial sb (a slider ordering its dial misses)', orderPair([slide('sb')], keys('o', false)), 'negated'],
      ['a slider on dial sc', orderPair([slide('sc')], keys('o', false)), 'negated'],
      ['physics on sb, then a slider reflecting sp', orderPair([phys('sb'), slide(null)], keys('sp', true)), 'turned'],
      ['physics on sb, a slider reflecting sp, a transform reading sc (a slider resetting nothing misses)', orderPair([phys('sb'), slide(null), readsSc], keys('sp', true)), 'negated'],
      ['physics on sb, a slider reflecting sb, a transform reading sc (a slider resetting only below its bones misses)', orderPair([phys('sb'), slide(null), readsSc], keys('sb', true)), 'negated'],
      ['physics on sb, a slider reflecting sb, physics on sc', orderPair([phys('sb'), slide(null), phys('sc')], keys('sb', true)), 'negated'],
      ['physics on sb, a slider on dial sp, a transform reading sc (a dial is not reset)', orderPair([phys('sb'), slide('sp'), readsSc], keys('o', false)), 'turned'],
      ['physics on sc, a slider keying sc, a transform reading sb', orderPair([phys('sc'), slide(null), { type: 'transform', name: 't2', bones: ['o'], source: 'sb', mixRotate: 0.5 }], keys('sc', false)), 'turned'],
      ['an ik on sp, then physics on sc', orderPair([{ type: 'ik', name: 'i', bones: ['sp'], target: 'o', mix: 0.5 }, phys('sc')], {}), 'turned'],
    ];
    const OPTIONS: OracleOptions = { phase: 'grid', samples: 3, skin: 'all', physics: 'none', dt: null };
    const reading = (d: OracleDocument, of: OracleDocument): string => JSON.stringify(d.setup.bones?.find((r) => r[0] === 'b')) === JSON.stringify(of.setup.bones?.find((r) => r[0] === 'b')) ? 'same' : 'other';
    const turned = dumpSkeleton(loadOracleData(cases[1][1].spine, '', 'the order probe'), OPTIONS);
    let samples = 0;
    for (const [label, pair, expected] of cases) {
      const spine = dumpSkeleton(loadOracleData(pair.spine, '', 'the order probe'), OPTIONS);
      const read = reading(spine, turned) === 'same' ? 'turned' : 'negated';
      if (read !== expected) probes.push(`${label}: spine-core's offset ${read}, not ${expected} as measured`);
      const c = compareDumps(spine, coreDump(readModel(pair.model, 'the order probe'), OPTIONS), { xy: 0, m: 0 });
      const skipped = c.skipped.filter((x) => /^(setup|animations)\.bones:/.test(x));
      samples += c.boneSamples;
      if (!c.identical || skipped.length > 0) probes.push(`${label}: the core ${skipped.join('; ') || c.first}`);
    }
    const ok = probes.length === 0;
    say(
      'CP13_A_PHYSICS_CONSTRAINT_AND_A_SLIDER_BEFORE_A_WEIGHTED_PATH_SET_ITS_SLOT_BONE_IN_THE_UPDATE_ORDER_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written orders of physics, slider, ik and transform around a weighted path with an offset, ${cases.filter((x) => x[2] === 'turned').length} reading the slot bone fresh and ${cases.filter((x) => x[2] === 'negated').length} not, each spine-core's reading as measured and the core exact at tolerance 0 over ${samples} bone-samples: a physics constraint orders its bone as a one-bone constraint does; a slider orders nothing and resets each bone its animation keys and what hangs below it`),
      'issue #938: the path cut measured the update order on ik, transform and path, and the physics and slider cut landed beside it; where the two meet — a physics constraint or a slider before a weighted path whose offset reads its slot bone — the order was measured again, and each rejected reading is a case here that it misses',
    );
  }

  return { WALK_POINTS, pathLengthsOf, pathPair, pathCompare, walkPair, mix32, pathProbe, pathProbeModels, pathPoints };
}
