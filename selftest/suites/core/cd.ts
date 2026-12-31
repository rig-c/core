import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { probeDetail } from '../../support/report.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE, type ModelVertices } from '../../../src/model.ts';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleDump,
  type OracleOptions,
  uvSourceOf,
  coreDump,
} from '../../../tools/pose_oracle.ts';
import { poseSetup, readModel, shownAttachment, type CompiledDocument, underSkin, underNoSkin } from '../../../src/core/index.ts';
import {
  animationCensusOf,
  animationReachLines,
  GATE_BLOCKS,
  REMAINDER_CENSUS_BLOCKS,
  type GateBlock,
  gateBuilt,
  type AnimationCensusField,
  type BuiltRow,
} from '../../../tools/core_gate.ts';
import { bezierPolyline, keyIndexAt, type TimelinePlant } from '../../../src/core/animation.ts';
import {
  attachmentStates,
  deformAt,
  deformPercent,
  heldArray,
  SEQUENCE_MODES as CORE_SEQUENCE_MODES,
  sequenceFrameAt,
  type CoreDeformKey,
} from '../../../src/core/deform.ts';
import { drawOrderAt } from '../../../src/core/draw_order.ts';
import { eventsFired, type CoreEventRow } from '../../../src/core/events.ts';
import { openTrack } from '../../../src/core/track.ts';
import { type RAtt, type RBinding, type Obj, type Keyed, type RKeyed, type RAnim, type RSpec, type CoreContext } from './context.ts';
import { type runCc } from './cc.ts';
import { type runClAfterCorpus } from './cl.ts';

export function runCd(
  { pickOf }: ReturnType<typeof runCc>,
  { unitLists, parent, say }: CoreContext,
  { DENSE }: ReturnType<typeof runClAfterCorpus>,
) {
  /** A frame's rectangle: frame `i` of a series is `i + 1` wide in an 8 by 8 original, so a region's corners tell which frame it draws. */
  const frameRect = (i: number): Obj => ({ width: i + 1, height: 8, offsetX: 0, offsetY: 0, originalWidth: 8, originalHeight: 8 });
  /** The skeleton of `spec` as the Spine file, its atlas, and as the model — one table, two spellings. */
  const remainderPair = (spec: RSpec): { spine: string; model: string; atlas: string } => {
    const index = new Map(spec.bones.map((b, i) => [b.name as string, i]));
    const regions: string[] = [];
    const series: Array<[string, number]> = [];
    const vertexCount = (a: { xy?: number[]; weighted?: RBinding[][] }): number => (a.xy !== undefined ? a.xy.length / 2 : (a.weighted ?? []).length);
    const spineVertices = (a: { xy?: number[]; weighted?: RBinding[][] }): number[] => a.xy ?? (a.weighted ?? []).flatMap((v) => [v.length, ...v.flatMap((b) => [index.get(b.bone) as number, b.x, b.y, b.w])]);
    const modelVertices = (a: { xy?: number[]; weighted?: RBinding[][] }): Obj => (a.xy !== undefined ? { weighted: false, xy: a.xy } : { weighted: true, bindings: (a.weighted ?? []).map((v) => v.map((b) => ({ bone: b.bone, x: b.x, y: b.y, weight: b.w }))) });
    const spineAtt = (name: string, a: RAtt): Obj => {
      if (a.kind === 'region') {
        if (a.frames === undefined) {
          regions.push(a.path ?? name);
          return { width: 8, height: 8, ...(a.path === undefined ? {} : { path: a.path }) };
        }
        series.push([a.path ?? name, a.frames]);
        return { width: 8, height: 8, ...(a.path === undefined ? {} : { path: a.path }), sequence: { count: a.frames, start: 0, digits: 1, ...(a.setup === undefined ? {} : { setup: a.setup }) } };
      }
      if (a.kind === 'linkedmesh') {
        regions.push(name);
        return { type: 'linkedmesh', source: a.source, ...(a.slot === undefined ? {} : { slot: a.slot }), ...(a.skin === undefined ? {} : { skin: a.skin }), ...(a.timelines === undefined ? {} : { timelines: a.timelines }), width: 4, height: 4 };
      }
      if (a.kind === 'path') return { type: 'path', ...(a.closed === undefined ? {} : { closed: a.closed }), vertexCount: a.xy.length / 2, vertices: a.xy, lengths: a.lengths };
      const n = vertexCount(a);
      if (a.kind === 'mesh') {
        regions.push(name);
        return { type: 'mesh', uvs: new Array<number>(2 * n).fill(0), triangles: [0, 1, 2], vertices: spineVertices(a), hull: n, width: 4, height: 4 };
      }
      return { type: a.kind, ...(a.end === undefined ? {} : { end: a.end }), vertexCount: n, vertices: spineVertices(a) };
    };
    const modelAtt = (a: RAtt, slot: string): Obj => {
      if (a.kind === 'region') {
        return a.frames === undefined
          ? { kind: 'region', ...(a.path === undefined ? {} : { path: a.path }), width: 8, height: 8, atlas: { width: 4, height: 4, offsetX: 0, offsetY: 0, originalWidth: 4, originalHeight: 4 } }
          : { kind: 'region', ...(a.path === undefined ? {} : { path: a.path }), width: 8, height: 8, sequence: { count: a.frames, start: 0, digits: 1, ...(a.setup === undefined ? {} : { setup: a.setup }), atlas: Array.from({ length: a.frames }, (_v, i) => frameRect(i)) } };
      }
      if (a.kind === 'linkedmesh') return { kind: 'linkedmesh', source: a.source, skin: a.skin ?? 'default', slot: a.slot ?? slot, timelines: a.timelines ?? true, width: 4, height: 4 };
      if (a.kind === 'path') return { kind: 'path', ...(a.closed === undefined ? {} : { closed: a.closed }), vertexCount: a.xy.length / 2, vertices: { weighted: false, xy: a.xy }, lengths: a.lengths };
      const n = vertexCount(a);
      if (a.kind === 'mesh') return { kind: 'mesh', uvs: new Array<number>(2 * n).fill(0), triangles: [0, 1, 2], vertices: modelVertices(a), hull: n, edges: [], width: 4, height: 4 };
      return { kind: a.kind, ...(a.end === undefined ? {} : { end: a.end }), vertexCount: n, vertices: modelVertices(a) };
    };
    const table = (t: Record<string, Record<string, RAtt>>, model: boolean): Obj => Object.fromEntries(Object.entries(t).map(([slot, e]) => [slot, Object.fromEntries(Object.entries(e).map(([k, a]) => [k, model ? modelAtt(a, slot) : spineAtt(k, a)]))]));
    const slotIndex = new Map(spec.slots.map((s, i) => [s.name, i]));
    const byAttachment = (a: RAnim): Map<string, Map<string, Map<string, { deform?: Obj[]; sequence?: Obj[] }>>> => {
      const out = new Map<string, Map<string, Map<string, { deform?: Obj[]; sequence?: Obj[] }>>>();
      for (const [kind, list] of [['deform', a.deform ?? []], ['sequence', a.sequence ?? []]] as const) {
        for (const k of list) {
          const skin = k.skin ?? 'default';
          if (!out.has(skin)) out.set(skin, new Map());
          const slots = out.get(skin) as Map<string, Map<string, { deform?: Obj[]; sequence?: Obj[] }>>;
          if (!slots.has(k.slot)) slots.set(k.slot, new Map());
          const atts = slots.get(k.slot) as Map<string, { deform?: Obj[]; sequence?: Obj[] }>;
          atts.set(k.attachment, { ...(atts.get(k.attachment) ?? {}), [kind]: k.keys });
        }
      }
      return out;
    };
    const skinNames = Object.keys(spec.skins);
    const spine = {
      skeleton: { spine: '4.3.13' }, bones: spec.bones,
      slots: spec.slots.map((s) => ({ name: s.name, bone: s.bone, ...(s.attachment === undefined || s.attachment === null ? {} : { attachment: s.attachment }) })),
      ...(spec.constraints === undefined ? {} : { constraints: spec.constraints }),
      skins: skinNames.map((k) => ({ name: k, attachments: table(spec.skins[k], false) })),
      ...(spec.events === undefined ? {} : { events: spec.events }),
      animations: Object.fromEntries(Object.entries(spec.anims).map(([n, a]) => {
        const atts = byAttachment(a);
        return [n, {
          ...(a.bones === undefined ? {} : { bones: a.bones }), ...(a.slots === undefined ? {} : { slots: a.slots }),
          ...(atts.size === 0 ? {} : { attachments: Object.fromEntries([...atts].map(([skin, slots]) => [skin, Object.fromEntries([...slots].map(([slot, m]) => [slot, Object.fromEntries(m)]))])) }),
          // The Spine file lists a key's moves in slot order (the emitter sorts them); the model holds them as stated, reversed here.
          ...(a.drawOrder === undefined ? {} : { drawOrder: a.drawOrder.map((k) => (k.offsets === undefined ? { time: k.time } : { time: k.time, offsets: [...k.offsets].sort((x, y) => (slotIndex.get(x.slot) ?? 0) - (slotIndex.get(y.slot) ?? 0)) })) }),
          ...(a.events === undefined ? {} : { events: a.events }),
        }];
      })),
    };
    const named = (group: Keyed | undefined): Obj[] => Object.entries(group ?? {}).map(([name, tls]) => ({ name, timelines: Object.entries(tls).map(([k, keys]) => ({ name: k, keys })) }));
    const model = JSON.stringify({
      spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE,
      bones: spec.bones.map(({ inherit, skin, ...b }) => ({ ...b, ...(inherit === undefined ? {} : { inheritMode: inherit }), ...(skin === undefined ? {} : { skinRequired: skin }) })),
      slots: spec.slots.map((s) => ({ name: s.name, bone: s.bone, setup: s.attachment ?? null })),
      skins: skinNames.map((k) => ({ name: k, bones: [], constraints: {}, attachments: table(spec.skins[k], true) })),
      constraints: (spec.constraints ?? []).map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })),
      events: Object.entries(spec.events ?? {}).map(([name, e]) => ({ name, ...e })),
      animations: Object.entries(spec.anims).map(([name, a]) => ({
        name, duration: 0, bones: named(a.bones), slots: named(a.slots),
        constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
        attachments: [...byAttachment(a)].map(([skin, slots]) => ({ name: skin, slots: [...slots].map(([slot, m]) => ({ name: slot, attachments: [...m].map(([att, t]) => ({ name: att, ...t })) })) })),
        drawOrder: (a.drawOrder ?? []).map((k) => (k.offsets === undefined ? { time: k.time } : { time: k.time, offsets: [...k.offsets].reverse() })),
        events: a.events ?? [],
      })),
      images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    });
    const lines = [...new Set(regions)].map((n) => `${n}\n\tbounds: 0, 0, 4, 4\n`);
    for (const [path, count] of series) for (let i = 0; i < count; i++) lines.push(`${path}${i}\n\tbounds: 0, 0, ${i + 1}, 8\n\toffsets: 0, 0, 8, 8\n`);
    return { spine: JSON.stringify(spine), model, atlas: `page.png\n\tsize: 64, 64\n${lines.join('')}` };
  };
  const remainderSpine = (pair: { spine: string; atlas: string }, options: OracleOptions): OracleDump => dumpSkeleton(loadOracleData(pair.spine, pair.atlas, 'the remainder probe'), options);
  const remainderCompare = (pair: { spine: string; model: string; atlas: string }, options: OracleOptions, plant: TimelinePlant = {}): ReturnType<typeof compareDumps> =>
    compareDumps(remainderSpine(pair, options), coreDump(readModel(pair.model, 'the remainder probe'), options, plant, uvSourceOf(pair.atlas, pair.model)), { xy: 0, m: 0 });
  /** Every block a comparison skipped but the physics parameters' — a probe is exact only when none is. */
  const blocksSkipped = (c: ReturnType<typeof compareDumps>): string[] => c.skipped.filter((x) => !x.startsWith('physics:'));
  const cdModels = unitLists.cdModels;
  /** Five decimals, not float32: the stored float32 of a key and the double the document states differ. */
  const dec5 = (rnd: () => number) => (lo: number, hi: number): number => Math.round((lo + rnd() * (hi - lo)) * 1e5) / 1e5;
  const FORTY_IRR: OracleOptions = { phase: 'irr', samples: 40, skin: 'all', physics: 'none', dt: null };
  /** A random mesh — unweighted, or weighted over one to three of `bones` — of `n` vertices. */
  const randomMesh = (rnd: () => number, n: number, weighted: boolean, bones: readonly string[]): RAtt => {
    const D = dec5(rnd);
    if (!weighted) return { kind: 'mesh', xy: Array.from({ length: 2 * n }, () => D(-50, 50)) };
    return {
      kind: 'mesh',
      weighted: Array.from({ length: n }, () => {
        const pick = [...bones].sort(() => rnd() - 0.5).slice(0, 1 + Math.floor(rnd() * Math.min(3, bones.length)));
        const ws = pick.map(() => 0.1 + rnd());
        const sum = ws.reduce((a, b) => a + b, 0);
        return pick.map((bone, i) => ({ bone, x: D(-40, 40), y: D(-40, 40), w: Math.round((ws[i] / sum) * 1e5) / 1e5 }));
      }),
    };
  };
  /** A random deform timeline over an array `length` long: two to four keys, runs whole, short or offset, keys with no run, linear, stepped and Bézier segments. */
  const randomDeformKeys = (rnd: () => number, length: number): Obj[] => {
    const D = dec5(rnd);
    const keys: Obj[] = [];
    let t = D(0, 0.4);
    const count = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < count; k++) {
      const key: Obj = { time: t };
      const shape = rnd();
      if (shape < 0.45) key.vertices = Array.from({ length }, () => D(-30, 30));
      else if (shape < 0.8) {
        const offset = Math.floor(rnd() * (length - 1));
        if (offset > 0) key.offset = offset;
        key.vertices = Array.from({ length: 1 + Math.floor(rnd() * (length - offset - 1)) }, () => D(-30, 30));
      }
      const next = t + D(0.1, 0.7);
      if (k < count - 1) {
        const c = rnd();
        if (c < 0.2) key.curve = 'stepped';
        else if (c < 0.65) {
          const u = [rnd(), rnd()].sort((a, b) => a - b);
          key.curve = [Math.round((t + (next - t) * u[0]) * 1e5) / 1e5, D(-0.5, 1.5), Math.round((t + (next - t) * u[1]) * 1e5) / 1e5, D(-0.5, 1.5)];
        }
      }
      keys.push(key);
      t = next;
    }
    return keys;
  };
  const deformLengthOf = (a: RAtt): number => (a.kind === 'path' ? a.xy.length : a.kind === 'mesh' || a.kind === 'clipping' || a.kind === 'boundingbox' ? (a.xy !== undefined ? a.xy.length : 2 * (a.weighted ?? []).reduce((n, v) => n + v.length, 0)) : 0);
  /** The deform evaluator with its Bézier recurrence run to the far end 1 — the reading `DEFORM_CURVE_END` replaced. */
  const deformEndOne = (vertices: ModelVertices, keys: readonly CoreDeformKey[], t: number): number[] | null => {
    const i = keyIndexAt(keys, t);
    if (i < 0) return null;
    const a = keys[i];
    const b = keys[i + 1];
    if (b === undefined || !Array.isArray(a.curve)) return deformAt(vertices, keys, t);
    const c = a.curve;
    const points = [a.time, 0, ...bezierPolyline(a.stated, 0, c[0], c[1], c[2], c[3], b.stated, 1), b.time, 1];
    let k = 2;
    while (k < points.length - 2 && points[k] < t) k += 2;
    const p = points[k - 1] + ((t - points[k - 2]) / (points[k] - points[k - 2])) * (points[k + 1] - points[k - 1]);
    const held = heldArray(vertices, a);
    const next = heldArray(vertices, b);
    return held.map((v, j) => v + (next[j] - v) * p);
  };
  /** The deform evaluator holding an unweighted key as the double sum `fround(setup) + fround(offset)` rather than its float32 — a rejected reading. */
  const deformDoubleSum = (vertices: ModelVertices, keys: readonly CoreDeformKey[], t: number): number[] | null => {
    if (vertices.weighted) return deformAt(vertices, keys, t);
    const setup = vertices.xy;
    const held = (k: CoreDeformKey): number[] => {
      const out = setup.map((v) => Math.fround(v));
      k.vertices.forEach((v, j) => (out[k.offset + j] = out[k.offset + j] + Math.fround(v)));
      return out;
    };
    const i = keyIndexAt(keys, t);
    if (i < 0) return null;
    const a = held(keys[i]);
    const b = keys[i + 1];
    if (b === undefined || keys[i].curve === 'stepped') return a;
    const next = held(b);
    const p = deformPercent(keys[i], b, t);
    return a.map((v, j) => v + (next[j] - v) * p);
  };
  /** The deform evaluator with each weighted key held as a float32 position (bind plus offset), the unweighted rule applied to a weighted array — a rejected reading. */
  const deformWeightedAsPositions = (vertices: ModelVertices, keys: readonly CoreDeformKey[], t: number): number[] | null => {
    const d = deformAt(vertices, keys, t);
    if (d === null || !vertices.weighted) return d;
    const binds = vertices.bindings.flatMap((v) => v.flatMap((b) => [Math.fround(b.x), Math.fround(b.y)]));
    const i = keyIndexAt(keys, t);
    const held = (k: CoreDeformKey): number[] => heldArray(vertices, k).map((o, j) => Math.fround(binds[j] + o) - binds[j]);
    const a = held(keys[i]);
    const b = keys[i + 1];
    if (b === undefined || keys[i].curve === 'stepped') return a;
    const next = held(b);
    const p = deformPercent(keys[i], b, t);
    return a.map((v, j) => v + (next[j] - v) * p);
  };

  // --- CD01: readModel reads the attachment, draw-order and event timelines and refuses each plant by name --
  if (parent) {
    const probes: string[] = [];
    const base: RSpec = {
      bones: [{ name: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'r', bone: 'root', attachment: 'q' }, { name: 'o', bone: 'root' }],
      skins: { default: { s: { m: { kind: 'mesh', xy: [0, 0, 4, 0, 4, 4] } }, r: { q: { kind: 'region', path: 'seq', frames: 3 } } } },
      events: { e: { int: 1 } },
      anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, offset: 2, vertices: [1, 2] }, { time: 1 }] }], sequence: [{ slot: 'r', attachment: 'q', keys: [{ time: 0, mode: 'loop', index: 2, delay: 0.1 }] }], drawOrder: [{ time: 0, offsets: [{ slot: 's', offset: 2 }] }, { time: 1 }], events: [{ time: 0, name: 'e' }, { time: 0, name: 'e', string: 'x' }] } },
    };
    const pair = remainderPair(base);
    const read = coreRefusal(pair.model);
    if (read !== '') probes.push(`the base document was refused: ${read}`);
    type Doc = { animations: Array<{ attachments: Array<{ name: string; slots: Array<{ name: string; attachments: Array<Obj> }> }>; drawOrder: Obj[]; events: Obj[] }>; skins: Array<{ attachments: Record<string, Record<string, Obj>> }>; events: Obj[] };
    const plant = (edit: (d: Doc) => void): string => {
      const d = JSON.parse(pair.model) as Doc;
      edit(d);
      return JSON.stringify(d);
    };
    const att = (d: Doc, slot: string): Obj => d.animations[0].attachments[0].slots.find((s) => s.name === slot)?.attachments[0] as Obj;
    const plants: Array<[string, string, string]> = [
      ['a deform on a region', plant((d) => (att(d, 'r').deform = [{ time: 0 }])), 'a deform keys the vertices of a mesh, bounding box, clipping or path attachment, and this one is a region'],
      ['a run past the end', plant((d) => (att(d, 's').deform = [{ time: 0, offset: 5, vertices: [1, 2] }])), 'the run starts at 5 and is 2 long, past the 6 numbers'],
      ['an offset with no run', plant((d) => (att(d, 's').deform = [{ time: 0, offset: 1 }])), 'offset 1 with no vertices'],
      ['a deform curve of two channels', plant((d) => (att(d, 's').deform = [{ time: 0, curve: [0, 0, 1, 1, 0, 0, 1, 1] }, { time: 1 }])), 'not "stepped" nor 4 finite numbers'],
      ['an attachment no skin files', plant((d) => (att(d, 's').name = 'nothing')), 'skin "default" files no attachment "nothing" under slot "s"'],
      ['a sequence on a mesh with no series', plant((d) => (att(d, 's').sequence = [{ time: 0 }])), 'this mesh carries no sequence'],
      ['an index past the series', plant((d) => (att(d, 'r').sequence = [{ time: 0, index: 3 }])), 'index is 3, not a frame of the series\' 3'],
      ['a mode no runtime names', plant((d) => (att(d, 'r').sequence = [{ time: 0, mode: 'bounce' }])), 'mode is "bounce", none of hold, once, loop'],
      ['a negative delay', plant((d) => (att(d, 'r').sequence = [{ time: 0, delay: -0.1 }])), 'delay is -0.1, not a finite number of seconds at or above 0'],
      ['a draw-order slot unknown', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 'x', offset: 1 }] }])), '"x" is not a slot of this document'],
      ['a slot moved twice', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 's', offset: 1 }, { slot: 's', offset: 2 }] }])), 'slot "s" is moved twice in one key'],
      ['a move outside the slots', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 's', offset: 3 }] }])), 'lands at 3, outside the 3 slots'],
      ['two moves on one place', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 's', offset: 1 }, { slot: 'r', offset: 0 }] }])), 'where slot "s" lands too'],
      ['draw-order times that do not increase', plant((d) => (d.animations[0].drawOrder = [{ time: 1 }, { time: 1 }])), 'is not after the key before it'],
      ['an undeclared event', plant((d) => (d.animations[0].events = [{ time: 0, name: 'nope' }])), 'event "nope" is not declared in the document\'s events'],
      ['event times going backwards', plant((d) => (d.animations[0].events = [{ time: 1, name: 'e' }, { time: 0.5, name: 'e' }])), 'is before the key before it'],
      ['an event int that is not whole', plant((d) => (d.events = [{ name: 'e', int: 1.5 }])), 'int is 1.5, not a whole number'],
      ['a linked mesh stating no timelines flag', plant((d) => (d.skins[0].attachments.o = { l: { kind: 'linkedmesh', source: 'm', skin: 'default', slot: 'o', width: 4, height: 4 } })), 'timelines is absent, not a boolean'],
    ];
    for (const [label, text, expected] of plants) {
      const refusal = coreRefusal(text);
      if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal.slice(0, 200)}"`}, not naming ${JSON.stringify(expected)}`);
    }
    const ok = probes.length === 0;
    say(
      'CD01_READ_MODEL_READS_THE_ATTACHMENT_DRAW_ORDER_AND_EVENT_TIMELINES_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `a document keying a partial deform run, a looping sequence, a draw-order move and a restore, two events at one time read; ${plants.length} plants each refused naming its path — a deform on a region, a run past the array, an offset with no run, a two-channel deform curve, an attachment no skin files, a sequence on a record with no series, an index past it, an unknown mode, a negative delay, a draw-order slot unknown, moved twice, moved outside, two moves on one place, times not increasing, an undeclared event, event times going backwards, a fractional int, a linked mesh with no timelines flag`),
      'issue #955: the core reads construct 4\'s remainder field by field and refuses by name what the writer does not write or the runtime reads only by accident, rather than posing a guess',
    );
  }

  // --- CD02: the deform Bézier runs its recurrence to 0.99999999, a bone channel's to its key — each on a population, each rejected reading missing --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9551);
    const D = dec5(rnd);
    // One slot per curve, a 10⁵-unit run, so a percent a float32 step off is a vertex a grid step off.
    const curves = Array.from({ length: 60 }, () => {
      const t0 = D(0, 0.4);
      const t1 = t0 + D(0.3, 1);
      const u = [rnd(), rnd()].sort((a, b) => a - b);
      return { t0, t1, c: [Math.round((t0 + (t1 - t0) * u[0]) * 1e5) / 1e5, D(-0.5, 1.5), Math.round((t0 + (t1 - t0) * u[1]) * 1e5) / 1e5, D(-0.5, 1.5)] };
    });
    // The u³ curve: its point at u = 0.6 is 0.216 exactly, whose float32 neighbours lie 9.3e-9 below and 5.6e-9 above — the far end decides which.
    curves.push({ t0: 0, t1: 1, c: [1 / 3, 0, 2 / 3, 0] });
    const pair = remainderPair({
      bones: [{ name: 'root' }],
      slots: curves.map((_c, i) => ({ name: `s${i}`, bone: 'root', attachment: 'm' })),
      skins: { default: Object.fromEntries(curves.map((_c, i) => [`s${i}`, { m: { kind: 'mesh', xy: [0, 0, 0, 0, 0, 0] } as RAtt }])) },
      anims: { a: { deform: curves.map((c, i) => ({ slot: `s${i}`, attachment: 'm', keys: [{ time: c.t0, vertices: [0, 0], curve: c.c }, { time: c.t1, vertices: [100000, 0] }] })) } },
    });
    cdModels.push(pair.model);
    const exact = remainderCompare(pair, DENSE);
    if (!exact.identical || blocksSkipped(exact).length > 0) probes.push(`${curves.length} curves at 200 dense samples: ${blocksSkipped(exact).join('; ') || exact.first}`);
    const endOne = remainderCompare(pair, DENSE, { deform: deformEndOne });
    const endOneOver = endOne.rows.reduce((n, r) => n + r.verticesOver, 0);
    if (endOne.identical) probes.push('the recurrence run to 1 read IDENTICAL too, so the population held nothing about the far end');
    // The same u³ handles on a bone channel (scalex 0 → 1, a child 10⁵ out): the bone reads the far end 1 — construct 4's rule, unchanged.
    const bonePair = remainderPair({
      bones: [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'amp', parent: 'p', x: 100000 }], slots: [], skins: { default: {} },
      anims: { a: { bones: { p: { scalex: [{ time: 0, value: 0, curve: [1 / 3, 0, 2 / 3, 0] }, { time: 1, value: 1 }] } } } },
    });
    const bone = remainderCompare(bonePair, DENSE);
    if (!bone.identical) probes.push(`the u³ curve on a bone channel: ${bone.first}`);
    const ok = probes.length === 0;
    say(
      'CD02_THE_DEFORM_BEZIER_RUNS_ITS_RECURRENCE_TO_0_99999999_AND_THE_READING_OF_1_MISSES',
      ok,
      probeDetail(ok, probes, `${curves.length} deform curves (${curves.length - 1} random and the u³ curve) exact at 200 dense samples, tolerance 0, a 10⁵-unit run each; run to 1 instead, ${endOneOver} attachment-sample(s) over; the u³ handles on a bone's scalex exact with construct 4's far end, the key`),
      'issue #955: a deform key\'s curve is one channel from 0 to 1, shaped as a bone channel\'s with one measured difference — its recurrence runs to 0.99999999 (src/core/deform.ts, 126 curves read point by point: 1 of 1,134 points missed, one whose piece held too few samples to fit; the far end 1 missed 64). The corpus holds it too: with the far end 1, spineboy-pro\'s hoverboard and gallery/flex read DIFF at 200 dense samples (CD06)',
    );
  }

  // --- CD03: an unweighted deform population poses as spine-core does, and the double sum misses --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9553);
    const D = dec5(rnd);
    let exact = 0;
    let doubleMissed = 0;
    let vertexSamples = 0;
    const N = 40;
    for (let i = 0; i < N; i++) {
      const mesh = randomMesh(rnd, 4 + Math.floor(rnd() * 3), false, []);
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20), y: D(-20, 20) }],
        slots: [{ name: 's', bone: 'b', attachment: 'm' }],
        skins: { default: { s: { m: mesh } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }] } },
      });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, FORTY_IRR);
      vertexSamples += c.rows.reduce((n, r) => n + r.vertices, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
      if (!remainderCompare(pair, FORTY_IRR, { deform: deformDoubleSum }).identical) doubleMissed++;
    }
    if (doubleMissed === 0) probes.push('the double sum read IDENTICAL on every probe, so the population held nothing about the float32 sum');
    const ok = exact === N && probes.length === 0;
    say(
      'CD03_AN_UNWEIGHTED_DEFORM_POPULATION_POSES_AS_SPINE_CORE_DOES_AND_THE_DOUBLE_SUM_MISSES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random unweighted meshes exact at tolerance 0 over 40 samples (${vertexSamples} vertex-samples) — runs whole, short and offset, keys with no run, linear, stepped and Bézier segments, on a rotated, scaled, sheared bone; the key held as the double sum rather than its float32 missed on ${doubleMissed} of ${N}`),
      'issue #955: an unweighted key is held as positions, each fround(fround(setup) + fround(offset)), lerped in double (src/core/deform.ts: 0 of 800 samples missed; the double sum 788)',
    );
  }

  // --- CD04: a weighted deform population poses as spine-core does, and a key held as positions misses --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9554);
    const D = dec5(rnd);
    let exact = 0;
    let positionsMissed = 0;
    let vertexSamples = 0;
    const N = 40;
    for (let i = 0; i < N; i++) {
      const bones: Obj[] = [
        { name: 'root' }, { name: 'b0', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20), y: D(-20, 20) },
        { name: 'b1', parent: 'b0', rotation: D(-180, 180), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20) }, { name: 'b2', parent: 'root', rotation: D(-180, 180), x: D(-20, 20) },
      ];
      const mesh = randomMesh(rnd, 3 + Math.floor(rnd() * 3), true, ['b0', 'b1', 'b2']);
      const pair = remainderPair({
        bones, slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: mesh } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }], bones: { b1: { rotate: [{ time: 0, value: 0 }, { time: 2, value: D(-90, 90) }] } } } },
      });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, FORTY_IRR);
      vertexSamples += c.rows.reduce((n, r) => n + r.vertices, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
      if (!remainderCompare(pair, FORTY_IRR, { deform: deformWeightedAsPositions }).identical) positionsMissed++;
    }
    if (positionsMissed === 0) probes.push('holding a weighted key as float32 positions read IDENTICAL on every probe, so the population held nothing about the offsets');
    const ok = exact === N && probes.length === 0;
    say(
      'CD04_A_WEIGHTED_DEFORM_POPULATION_POSES_AS_SPINE_CORE_DOES_AND_A_KEY_HELD_AS_POSITIONS_MISSES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random meshes weighted over one to three of three bones (one of them animated) exact at tolerance 0 over 40 samples (${vertexSamples} vertex-samples); each weighted key held as float32 positions instead of offsets missed on ${positionsMissed} of ${N}`),
      'issue #955: a weighted key is held as offsets, fround(offset), added to each binding\'s float32 coordinate when the world vertices are computed (src/core/deform.ts: 0 of 1,600 samples missed; the float32 sum held as a position 1,555)',
    );
  }

  // --- CD05: a slider's deform blends from the current deform, additive and not, at setup and at a sample, as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9555);
    const D = dec5(rnd);
    const pick = pickOf(rnd);
    let exact = 0;
    let setupFromSetup = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const weighted = rnd() < 0.5;
      const mesh = randomMesh(rnd, 4, weighted, ['b']);
      const length = deformLengthOf(mesh);
      const own = rnd() < 0.6;
      const slider: Obj = { type: 'slider', name: 'sl', animation: 'sa', time: D(0, 1.5), mix: pick([1, 0.5, D(-1, 2)]), additive: rnd() < 0.5 };
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20) }],
        slots: [{ name: 's', bone: weighted ? 'root' : 'b', attachment: 'm' }],
        skins: { default: { s: { m: mesh } } },
        constraints: [slider],
        anims: {
          sa: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0.2, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1.2, vertices: Array.from({ length }, () => D(-30, 30)) }] }] },
          a: own ? { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1, vertices: Array.from({ length }, () => D(-30, 30)) }] }] } : { bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 0 }] } } },
        },
      });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, { phase: 'irr', samples: 5, skin: 'all', physics: 'none', dt: null });
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i} (${weighted ? 'weighted' : 'unweighted'}, ${JSON.stringify(slider)}): ${blocksSkipped(c).join('; ') || c.first}`);
      // The rejected reading: a non-additive slider blending from the setup geometry rather than from the sample's deform.
      if (own && slider.additive === false) {
        const fromSetup = remainderCompare(pair, { phase: 'irr', samples: 5, skin: 'all', physics: 'none', dt: null }, {
          deform: (v, keys, t) => (keys.length === 2 && keys[0].time === Math.fround(0.2) ? deformAt(v, keys, t) : null),
        });
        if (!fromSetup.identical) setupFromSetup++;
      }
    }
    if (setupFromSetup === 0) probes.push('dropping the sample\'s own deform read IDENTICAL on every probe keying one, so the population held nothing about the current deform');
    const ok = exact === N && probes.length === 0;
    say(
      'CD05_A_SLIDERS_DEFORM_BLENDS_FROM_THE_CURRENT_DEFORM_ADDITIVE_AND_NOT_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random rigs exact at tolerance 0 at setup and five samples — weighted and not, additive and not, mix 1, 0.5 and in [−1, 2], a slider time before, between and past its keys, with and without a deform in the sample's own animation; the sample's deform dropped under a non-additive slider missed on ${setupFromSetup}`),
      'issue #955: a slider applies its animation\'s deforms after the sample\'s own, from the current deform — current + (target − current)·mix, additive current + (target − setup)·mix, nothing before its first key (src/core/deform.ts: 0 of 300 samples missed)',
    );
  }

  // Hand-written model inputs reach the reader and setup poser without the author's float32 checks.
  if (parent) {
    const large = Math.fround(3e38);
    const model = (anims: RSpec['anims'], constraints?: RSpec['constraints']): string => remainderPair({
      bones: [{ name: 'root', x: 2 }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'r', bone: 'root', attachment: 'r' }],
      skins: { default: { s: { m: { kind: 'mesh', xy: [large, 10, 1, 0, 0, 1] } }, r: { r: { kind: 'region', frames: 3 } } } },
      anims, constraints,
    }).model;
    const deform = (...keys: Obj[]): RAnim => ({ deform: [{ slot: 's', attachment: 'm', keys }] });
    const sequence = (...keys: Obj[]): RAnim => ({ sequence: [{ slot: 'r', attachment: 'r', keys }] });
    const late = 1 + 2 ** -23;
    const tiny = 2 ** -149;
    const cases: Array<[string, RAnim, string, string]> = [
      ['time overflow', deform({ time: 1e39 }), '"default/s/m".deform[0]', 'time 1e+39 stores as Infinity'],
      ['collapsed key times', deform({ time: 1, vertices: [1] }, { time: 1 + 2 ** -26 }), '"default/s/m".deform[1]', "expected a float32 time after the previous key's 1"],
      ['offset overflow', deform({ time: 0, offset: 1, vertices: [1e39] }), '"default/s/m".deform[0].vertices[0]', 'offset 1e+39 stores as Infinity'],
      ['position overflow', deform({ time: 0, vertices: [large] }), '"default/s/m".deform[0].vertices[0]', 'stores as Infinity, expected a finite float32 position'],
      ['nonfinite curve sample', deform({ time: 0, curve: [0.25, 1e100, 0.75, 1e100] }, { time: 1 }), '"default/s/m".deform[0].curve', 'Bézier sample 1 value stores as Infinity'],
      ['zero-width first curve piece', deform({ time: 1, curve: [1, 0, 1, 1] }, { time: late }), '"default/s/m".deform[0].curve', 'first Bézier sample and key both store at 1'],
      ['sequence delay overflow', sequence({ time: 0, mode: 'loop', delay: 1e39 }), '"default/r/r".sequence[0]', 'delay 1e+39 stores as Infinity'],
      ['sequence delay underflow', sequence({ time: 0, mode: 'loop', delay: Number.MIN_VALUE }), '"default/r/r".sequence[0]', 'delay 5e-324 stores as 0 for "loop"'],
      ['inherited sequence delay underflow', sequence({ time: 0, delay: Number.MIN_VALUE }, { time: 1, mode: 'loop' }), '"default/r/r".sequence[1]', 'inherited delay 5e-324 stores as 0 for "loop"'],
    ];
    const probes: string[] = [];
    for (const [label, a, where, expected] of cases) {
      const read = coreRefusal(model({ a }));
      if (!read.includes(where) || !read.includes(expected)) probes.push(`${label}: ${read || 'read'}`);
    }
    const valid = model({
      a: deform({ time: 1, offset: 1, vertices: [0.25] }, { time: late }),
      b: sequence({ time: 0, mode: 'hold', delay: 0, index: 2 }, { time: 1, mode: 'loop', delay: tiny, index: 1 }),
    });
    const validRefusal = coreRefusal(valid);
    if (validRefusal !== '') probes.push(`valid document: ${validRefusal}`);
    else {
      const doc = readModel(valid);
      const a = doc.animations[0].timelines.attachments[0].deform;
      const b = doc.animations[1].timelines.attachments[0].sequence;
      const g = doc.skins[0].attachments.s.m.geometry;
      if (g?.kind !== 'mesh' || a === null || deformAt(g.vertices, a, 1)?.[1] !== 10.25 || deformAt(g.vertices, a, late)?.[1] !== 10) probes.push('the valid odd run and setup key did not pose');
      if (b === null || sequenceFrameAt(b, 3, 0) !== 2 || sequenceFrameAt(b, 3, 1) !== 1 || b[1].delay !== tiny) probes.push('the valid hold and subnormal delay did not read');
    }
    const poseCases: Array<[RAnim, Obj, string, string]> = [
      [deform({ time: 0, offset: 1, vertices: [2] }), { time: 0, mix: Number.MAX_VALUE }, 'slider deform coordinate 1', 'produce Infinity, expected a finite coordinate'],
      [sequence({ time: 0, mode: 'loop', delay: 0.25 }), { time: Number.MAX_VALUE }, 'sequence key 0 at 0', 'produce frame NaN, expected a finite frame index'],
      [deform({ time: 0, offset: 1, vertices: [1] }, { time: 1 }), { bone: 'root', property: 'x', local: true, loop: true, scale: Number.MAX_VALUE }, 'slider "drive" at slot "s"', 'application time is NaN'],
    ];
    for (const [a, slider, where, expected] of poseCases) {
      const doc = readModel(model({ a }, [{ type: 'slider', name: 'drive', animation: 'a', ...slider }]));
      let refusal = '';
      try {
        poseSetup(doc);
      } catch (err) {
        refusal = err instanceof Error ? err.message : String(err);
      }
      if (!refusal.includes(where) || !refusal.includes(expected)) probes.push(`${where}: ${refusal || 'posed'}`);
    }
    const ok = probes.length === 0;
    say(
      'CD16_ATTACHMENT_TIMELINES_REFUSE_UNREPRESENTABLE_NUMBERS_BY_NAME',
      ok,
      probeDetail(ok, probes, `${cases.length} model plants and ${poseCases.length} setup pose plants refused naming their values; an odd run, setup key, zero-delay hold and positive subnormal delay posed`),
      'issue #1972: finite stated numbers can collapse or overflow on storage or evaluation; the model reader and attachment poser name the failed key or coordinate',
    );
  }

  return { blocksSkipped, remainderPair, cdModels, remainderCompare, remainderSpine, dec5, FORTY_IRR, randomMesh, randomDeformKeys, deformLengthOf };
}

export function runCdAfterCorpus(
  { parent, say, unit, built, rows, sameLeaves }: CoreContext,
  { remainderPair, cdModels, remainderCompare, blocksSkipped, remainderSpine }: ReturnType<typeof runCd>,
  { DENSE, GRID9 }: ReturnType<typeof runClAfterCorpus>,
  { pickOf, ONE_SAMPLE }: ReturnType<typeof runCc>,
): void {

  // --- CD07: a deformed clipping polygon, a linked mesh playing its source's deform or not, and a deform keyed on an attachment not shown pose as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const tri = [0, 0, 30, 0, 0, 30];
    const keys = [{ time: 0, vertices: [1, 2, 3, 4] }, { time: 1, offset: 2, vertices: [-5, 6, 7] }];
    const cases: Array<[string, RSpec]> = [
      ['a deformed clipping polygon ending at a slot', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 30, scaleX: -1.5 }], slots: [{ name: 'c', bone: 'b', attachment: 'k' }, { name: 's', bone: 'root', attachment: 'm' }],
        skins: { default: { c: { k: { kind: 'clipping', xy: tri, end: 's' } }, s: { m: { kind: 'mesh', xy: tri } } } },
        anims: { a: { deform: [{ slot: 'c', attachment: 'k', keys }] } },
      }],
      ['a linked mesh playing its source\'s deform, and one that does not', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: -20 }], slots: [{ name: 's', bone: 'b', attachment: 'l' }, { name: 't', bone: 'root', attachment: 'n' }],
        skins: { default: { s: { m: { kind: 'mesh', xy: tri }, l: { kind: 'linkedmesh', source: 'm' } }, t: { m2: { kind: 'mesh', xy: tri }, n: { kind: 'linkedmesh', source: 'm2', timelines: false } } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys }, { slot: 't', attachment: 'm2', keys }] } },
      }],
      ['linked meshes sourced from another slot, moved with their source', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 15 }], slots: [{ name: 'y', bone: 'root', attachment: 'm' }, { name: 'x', bone: 'b', attachment: 'l' }, { name: 'z', bone: 'root', attachment: 'k' }],
        skins: { default: { y: { m: { kind: 'mesh', xy: tri } }, x: { l: { kind: 'linkedmesh', source: 'm', slot: 'y' } }, z: { k: { kind: 'linkedmesh', source: 'm', slot: 'y' } } } },
        anims: { a: { deform: [{ slot: 'y', attachment: 'm', keys }] } },
      }],
      ['a linked mesh moved while the slot the timeline names shows another mesh, then nothing', {
        bones: [{ name: 'root' }], slots: [{ name: 'y', bone: 'root', attachment: 'o' }, { name: 'x', bone: 'root', attachment: 'l' }],
        skins: { default: { y: { m: { kind: 'mesh', xy: tri }, o: { kind: 'mesh', xy: [5, 5, 6, 5, 5, 6] } }, x: { l: { kind: 'linkedmesh', source: 'm', slot: 'y' } } } },
        anims: { a: { slots: { y: { attachment: [{ time: 0.5, name: null }] } }, deform: [{ slot: 'y', attachment: 'm', keys }] } },
      }],
      ['a weighted linked mesh', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 40, x: 3 }], slots: [{ name: 's', bone: 'root', attachment: 'l' }],
        skins: { default: { s: { m: { kind: 'mesh', weighted: [[{ bone: 'b', x: 1, y: 2, w: 1 }], [{ bone: 'b', x: 5, y: 2, w: 0.5 }, { bone: 'root', x: 4, y: 4, w: 0.5 }], [{ bone: 'root', x: 0, y: 9, w: 1 }]] }, l: { kind: 'linkedmesh', source: 'm' } } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1, 2, 3, 4, 5, 6, 7, 8] }, { time: 1 }] }] } },
      }],
      ['a deform keyed on an attachment the slot switches to and away from', {
        bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }],
        skins: { default: { s: { m: { kind: 'mesh', xy: tri }, m2: { kind: 'mesh', xy: [1, 1, 20, 1, 1, 20] } } } },
        anims: { a: { slots: { s: { attachment: [{ time: 0.3, name: 'm2' }, { time: 0.7, name: 'm' }] } }, deform: [{ slot: 's', attachment: 'm2', keys }] } },
      }],
    ];
    let samples = 0;
    for (const [label, spec] of cases) {
      const pair = remainderPair(spec);
      cdModels.push(pair.model);
      const c = remainderCompare(pair, DENSE);
      samples += c.rows.reduce((n, r) => n + r.vertices, 0);
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: ${blocksSkipped(c).join('; ') || c.first}`);
      const bare = remainderPair({ ...spec, anims: { a: { ...spec.anims.a, deform: [] } } });
      if (JSON.stringify(coreDump(readModel(bare.model), DENSE).animations) === JSON.stringify(coreDump(readModel(pair.model), DENSE).animations)) probes.push(`${label}: the same skeleton without its deform posed alike, so the probe held nothing`);
    }
    const ok = probes.length === 0;
    say(
      'CD07_A_DEFORMED_CLIP_A_LINKED_MESH_AND_A_DEFORM_ON_AN_ATTACHMENT_NOT_SHOWN_POSE_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written skeletons exact at 200 dense samples, tolerance 0 (${samples} vertex-samples): a deformed clipping polygon on a reflected bone (the clips), a linked mesh with timelines true moved by its source's deform beside one with timelines false left alone, two sourced from another slot moved with it, one moved while the slot the timeline names shows another mesh and then nothing, a weighted linked mesh, and a deform on an attachment the slot shows only between two attachment keys; each without its deform poses otherwise`),
      'issue #955: a deform timeline moves every slot showing the keyed record, or a linked mesh playing that record\'s timelines, whichever slot the timeline is filed under — measured here, where "the slot it names" was the first reading and missed; the rows no corpus reaches are read here (the census\'s deformClipping and deformLinked)',
    );
  }

  // --- CD08: a sequence steps its frames by mode, index and delay as spine-core does, and the step without its epsilon misses --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9558);
    const pick = pickOf(rnd);
    let exact = 0;
    let noEpsilon = 0;
    let shifted = 0;
    const N = 40;
    let samples = 0;
    for (let i = 0; i < N; i++) {
      const count = 1 + Math.floor(rnd() * 6);
      // Delays built to put the quotient within a few millionths of a whole step on the grid's times.
      const delay = pick([0.1, 0.05, 0.02, 0.04]) * (1 + pick([0, 1e-6, -1e-6, 3e-6, -3e-6, 8e-6, -8e-6, 1.5e-5, -1.5e-5]));
      const keys: Obj[] = [{ time: Math.round(rnd() * 30) / 100, mode: pick(CORE_SEQUENCE_MODES), index: Math.floor(rnd() * count), delay }];
      if (rnd() < 0.5) keys.push({ time: 1 + Math.round(rnd() * 30) / 100, ...(rnd() < 0.5 ? { mode: pick(CORE_SEQUENCE_MODES) } : {}), ...(rnd() < 0.5 ? { index: Math.floor(rnd() * count) } : {}), ...(rnd() < 0.5 ? { delay: pick([0.1, 0.05]) } : {}) });
      const setup = rnd() < 0.5 ? Math.floor(rnd() * count) : undefined;
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 25 }],
        slots: [{ name: 's', bone: 'b', attachment: 'r' }],
        skins: { default: { s: { r: { kind: 'region', path: 'seq', frames: count, ...(setup === undefined ? {} : { setup }) } } } },
        anims: { a: { sequence: [{ slot: 's', attachment: 'r', keys }], bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2, value: 0 }] } } } },
      });
      if (i < 3) cdModels.push(pair.model);
      const grid: OracleOptions = { phase: 'grid', samples: 201, skin: 'all', physics: 'none', dt: null };
      const c = remainderCompare(pair, grid);
      samples += c.rows.reduce((n, r) => n + r.samples, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i} (count ${count}, ${JSON.stringify(keys)}): ${blocksSkipped(c).join('; ') || c.first}`);
      const floorOnly = remainderCompare(pair, grid, { sequence: (k, n, t) => {
        const f = sequenceFrameAt(k, n, t);
        const j = keyIndexAt(k, t);
        if (f === null || k[j].mode === 'hold' || k[j].delay <= 0) return f;
        return sequenceFrameAt([{ ...k[j], delay: 0, index: k[j].index + Math.floor((t - k[j].time) / k[j].delay) }], n, t);
      } });
      if (!floorOnly.identical) noEpsilon++;
      if (count > 1 && !remainderCompare(pair, grid, { sequence: (k, n, t) => { const f = sequenceFrameAt(k, n, t); return f === null ? null : (f + 1) % n; } }).identical) shifted++;
    }
    // A slider steps the series at setup, at any mix but 0.
    const slid = remainderPair({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'r' }, { name: 't', bone: 'root', attachment: 'q' }],
      skins: { default: { s: { r: { kind: 'region', path: 'seq', frames: 5 } }, t: { q: { kind: 'region', path: 'two', frames: 3, setup: 2 } } } },
      constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5, mix: -1 }],
      anims: { sa: { sequence: [{ slot: 's', attachment: 'r', keys: [{ time: 0.3, mode: 'hold', index: 3 }] }, { slot: 't', attachment: 'q', keys: [{ time: 0.6, index: 0 }] }] }, a: { sequence: [{ slot: 's', attachment: 'r', keys: [{ time: 0, mode: 'loop', delay: 0.1 }] }] } },
    });
    cdModels.push(slid.model);
    const slidC = remainderCompare(slid, GRID9);
    if (!slidC.identical || blocksSkipped(slidC).length > 0) probes.push(`a slider stepping a series at setup: ${blocksSkipped(slidC).join('; ') || slidC.first}`);
    if (noEpsilon === 0) probes.push('the step without its epsilon read IDENTICAL on every probe, so the population held nothing about it');
    if (shifted === 0) probes.push('a frame index shifted one read IDENTICAL on every probe');
    const ok = exact === N && probes.length === 0;
    say(
      'CD08_A_SEQUENCE_STEPS_ITS_FRAMES_BY_MODE_INDEX_AND_DELAY_AS_SPINE_CORE_DOES_AND_THE_STEP_WITHOUT_ITS_EPSILON_MISSES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random series of one to six frames exact at tolerance 0 over 201 grid samples each (${samples} samples) — every mode, keys stating and omitting mode, index and delay, a setup frame stated and not, delays within 1.5e-5 of a whole step; the floor without its 0.00001 missed on ${noEpsilon}, a frame index shifted one on ${shifted}; a slider stepping two series at setup at mix −1, one of them before its key, exact`),
      'issue #955: a region\'s series shows its setup frame until a key, then index + floor((t − time)/delay + 0.00001) through the mode (src/core/deform.ts: 0 of 74,041 samples missed; no epsilon 440). No public row keys a sequence, so this probe is the construct\'s reading',
    );
  }

  // --- CD09: the draw order at a sample — a key's moves over the setup order, a restore, a slider's key — as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9559);
    let exact = 0;
    const N = 40;
    let samples = 0;
    for (let i = 0; i < N; i++) {
      const n = 3 + Math.floor(rnd() * 6);
      const slots = Array.from({ length: n }, (_v, k) => ({ name: `s${k}`, bone: 'root', attachment: 'm' }));
      const keys: Array<{ time: number; offsets?: Array<{ slot: string; offset: number }> }> = [];
      let t = Math.round(rnd() * 30) / 100;
      for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) {
        if (rnd() < 0.2) keys.push({ time: t });
        else {
          // One to three moves landing on distinct places inside the slots.
          const moved = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, 1 + Math.floor(rnd() * Math.min(3, n)));
          const landing = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, moved.length);
          keys.push({ time: t, offsets: moved.map((q, j) => ({ slot: `s${q}`, offset: landing[j] - q })) });
        }
        t += Math.round((0.1 + rnd() * 0.5) * 100) / 100;
      }
      const pair = remainderPair({ bones: [{ name: 'root' }], slots, skins: { default: Object.fromEntries(slots.map((s) => [s.name, { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } as RAtt }])) }, anims: { a: { drawOrder: keys, bones: { root: { rotate: [{ time: 0, value: 0 }, { time: t, value: 0 }] } } } } });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, { phase: 'irr', samples: 30, skin: 'all', physics: 'none', dt: null });
      samples += c.rows.reduce((q, r) => q + r.samples, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    // A slider's key after the sample's, at setup and at a sample; before its key it writes nothing.
    const slotsS = ['a', 'b', 'c', 'd'].map((name) => ({ name, bone: 'root' }));
    for (const [label, time] of [['a slider past its key', 0.5], ['a slider before its key', 0.1]] as const) {
      const pair = remainderPair({
        bones: [{ name: 'root' }], slots: slotsS, skins: { default: {} },
        constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time, mix: 0.25 }],
        anims: { sa: { drawOrder: [{ time: 0.3, offsets: [{ slot: 'a', offset: 3 }] }] }, a: { drawOrder: [{ time: 0, offsets: [{ slot: 'd', offset: -2 }] }, { time: 0.5 }, { time: 1, offsets: [{ slot: 'b', offset: 1 }] }] } },
      });
      cdModels.push(pair.model);
      const c = remainderCompare(pair, GRID9);
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    const swapped = remainderCompare(remainderPair({ bones: [{ name: 'root' }], slots: slotsS, skins: { default: {} }, anims: { a: { drawOrder: [{ time: 0, offsets: [{ slot: 'd', offset: -3 }] }] } } }), GRID9, { drawOrder: (count, k, t) => {
      const o = drawOrderAt(count, k, t);
      return o === null ? null : [o[1], o[0], ...o.slice(2)];
    } });
    if (swapped.identical) probes.push('two slots swapped in a draw-order key read IDENTICAL');
    const ok = exact === N && probes.length === 0;
    say(
      'CD09_THE_DRAW_ORDER_AT_A_SAMPLE_IS_A_KEYS_MOVES_OVER_THE_SETUP_ORDER_AND_A_SLIDERS_KEY_AFTER_IT_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random draw-order timelines exact at tolerance 0 over 30 samples (${samples} samples) — three to eight slots, one to four keys, one to three moves each held by the model in reverse of the file's slot order, restores among them; a slider at mix 0.25 past and before its key, over a sample's own keys, exact; two slots swapped in a key read DIFF`),
      'issue #955: a key\'s moves permute the SETUP order, the rest filling in setup order, a key with no moves restoring it (src/core/draw_order.ts: 0 of 3,600 samples missed); a slider applies its key after the sample\'s at any mix but 0',
    );
  }

  // --- CD10: the events a sample lists are the keys in (previous t, t], each field the key's, else the definition's, else the parser's --
  if (parent) {
    const probes: string[] = [];
    const events: Record<string, Obj> = { e: { int: 7, float: 1.5, string: 'hi' }, g: {}, au: { audio: 'x.ogg', volume: 0.5, balance: -0.2, int: 3, float: 0.1000065 } };
    const cases: Array<[string, Obj[], OracleOptions]> = [
      ['payloads defaulted and overridden, a string of "" and none', [{ time: 0, name: 'e' }, { time: 0.5, name: 'g' }, { time: 0.5, name: 'e', int: -2, string: '' }, { time: 1, name: 'au', float: 0.25 }], GRID9],
      ['keys on sample times and between them, a float32 time', [{ time: 0.1, name: 'g' }, { time: 0.25, name: 'e' }, { time: 0.3, name: 'au' }, { time: 0.75, name: 'g', string: 'x' }], { phase: 'grid', samples: 5, skin: 'all', physics: 'none', dt: null }],
      ['an animation of duration 0', [{ time: 0, name: 'e' }, { time: 0, name: 'g' }], GRID9],
      ['a double float not float32', [{ time: 0.5, name: 'au' }, { time: 0.6, name: 'g', float: 0.1000065 }], { phase: 'irr', samples: 7, skin: 'all', physics: 'none', dt: null }],
    ];
    let rowsFired = 0;
    for (const [label, keys, options] of cases) {
      const pair = remainderPair({ bones: [{ name: 'root' }], slots: [], skins: { default: {} }, events, anims: { a: { events: keys } } });
      cdModels.push(pair.model);
      const spine = remainderSpine(pair, options);
      rowsFired += spine.animations[0].samples.reduce((n, x) => n + x.events.length, 0);
      const c = compareDumps(spine, coreDump(readModel(pair.model), options, {}, uvSourceOf(pair.atlas, pair.model)), { xy: 0, m: 0 });
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    // The measured facts the header states, read off spine-core directly.
    const fired = remainderSpine(remainderPair({ bones: [{ name: 'root' }], slots: [], skins: { default: {} }, events, anims: { a: { events: [{ time: 0.1, name: 'g' }, { time: 1, name: 'au' }] } } }), { phase: 'grid', samples: 11, skin: 'all', physics: 'none', dt: null });
    const at = (t: number): string => JSON.stringify(fired.animations[0].samples.find((x) => x.t === t)?.events ?? null);
    if (at(0.1) !== '[]' || at(0.2) !== '[["g",0.1,0,0,""]]') probes.push(`an event keyed at 0.1 fired ${at(0.1)} at 0.1 and ${at(0.2)} at 0.2, not at the sample after its float32 time with a string of ""`);
    if (at(1) !== '[["au",1,3,0.100007,""]]') probes.push(`the audio event fired ${at(1)}, not its definition's int 3 and double float 0.100007`);
    const ok = probes.length === 0;
    say(
      'CD10_A_SAMPLE_LISTS_THE_EVENTS_KEYED_IN_THE_PREVIOUS_TO_ITS_TIME_EACH_FIELD_THE_KEYS_OR_THE_DEFINITIONS',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written animations exact at tolerance 0, ${rowsFired} event rows fired by spine-core — payloads defaulted and overridden, two keys at one time in key order, keys on and between sample times, an animation of duration 0, a double float; an event keyed at 0.1 fired at the sample after 0.1 with string "", the definition's float read as a double`),
      'issue #955: the rows are [name, time, int, float, string] for the keys in (previous t, t], the first interval opening at −1, key times float32, each field the key\'s, else the definition\'s, else 0, 0, "" (src/core/events.ts)',
    );
  }

  // --- CD11: a vertex offset scaled, a frame index shifted, two slots swapped and an event's int moved, each in a copy of the core, turn exactly the rows using them red --
  unit('CD11', () => {
    const probes: string[] = [];
    const judged = built.filter((b) => rows.some((r) => r.name === b.name && r.blocks !== null));
    const uses = (b: BuiltRow, field: AnimationCensusField): boolean => {
      if ((rows.find((r) => r.name === b.name)?.animationCensus?.[field] ?? 0) === 0) return false;
      if (field !== 'deform') return true;
      // A scaled offset moves only a row whose deform keys carry a number other than 0 (sack-pro keys one empty key: the setup geometry).
      const doc = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'));
      return doc.animations.some((a) => a.timelines.attachments.some((t) => (t.deform ?? []).some((k) => k.vertices.some((v) => v !== 0))));
    };
    const plants: Array<[string, TimelinePlant, AnimationCensusField, GateBlock]> = [
      ['a vertex offset scaled by 1.5', { deform: (v, keys, t) => deformAt(v, keys.map((k) => ({ ...k, vertices: k.vertices.map((x) => x * 1.5) })), t) }, 'deform', 'animations.attachments'],
      ['a frame index shifted one', { sequence: (keys, n, t) => { const f = sequenceFrameAt(keys, n, t); return f === null ? null : (f + 1) % n; } }, 'sequenceRegion', 'animations.attachments'],
      ['two slots swapped in a draw-order key', { drawOrder: (count, keys, t) => { const o = drawOrderAt(count, keys, t); return o === null ? null : [o[1], o[0], ...o.slice(2)]; } }, 'drawOrder', 'animations.drawOrder'],
      ['every fired event\'s int moved by one', { events: (keys, last, t) => eventsFired(keys, last, t).map((e): CoreEventRow => [e[0], e[1], e[2] + 1, e[3], e[4]]) }, 'events', 'animations.events'],
    ];
    const reached: string[] = [];
    for (const [label, plant, field, block] of plants) {
      const using = judged.filter((b) => uses(b, field)).map((b) => b.name);
      const red = gateBuilt(judged, plant);
      const turned = red.filter((r) => r.blocks?.[block].verdict === 'DIFF').map((r) => r.name);
      const others = red.filter((r) => GATE_BLOCKS.some((x) => x !== block && r.blocks?.[x].verdict === 'DIFF' && !(field === 'deform' && x === 'setup.attachments'))).map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`${label} turned [${turned.join(', ')}] red on ${block}; the rows using it are [${using.join(', ')}]`);
      if (others.length > 0) probes.push(`${label} turned another block red on [${others.join(', ')}]`);
      reached.push(using.length === 0 ? `${label}: no row uses it (a HOLE, CD08's probe reads it red)` : `${label} ${turned.length}/${judged.length}`);
    }
    const ok = probes.length === 0;
    say(
      'CD11_A_SCALED_OFFSET_A_SHIFTED_FRAME_A_SWAP_AND_A_MOVED_INT_IN_A_COPY_OF_THE_CORE_TURN_EXACTLY_THE_ROWS_USING_THEM_RED',
      ok,
      probeDetail(ok, probes, `each plant passed as a copy, never in src/: ${reached.join('; ')} — exactly the rows keying the kind, on the block it changes and no other`),
      'issue #955\'s positive control, one plant per kind: a gate nobody has seen fail is not a gate. A plant reddening a row that does not key the kind would be reading something else, and one reddening none would show the gate reads nothing',
    );
  });

  // --- CD12: the remainder's census counts a hand-made document as computed by hand, and each field no row reaches is a HOLE a probe reaches --
  if (parent) {
    const probes: string[] = [];
    const pair = remainderPair({
      bones: [{ name: 'root' }, { name: 'b', parent: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'w', bone: 'root', attachment: 'x' }, { name: 'c', bone: 'root', attachment: 'k' }, { name: 'r', bone: 'root', attachment: 'q' }, { name: 'l', bone: 'root', attachment: 'lm' }],
      skins: { default: { s: { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } }, w: { x: { kind: 'mesh', weighted: [[{ bone: 'b', x: 0, y: 0, w: 1 }], [{ bone: 'b', x: 1, y: 0, w: 1 }], [{ bone: 'b', x: 0, y: 1, w: 1 }]] } }, c: { k: { kind: 'clipping', xy: [0, 0, 1, 0, 0, 1] } }, r: { q: { kind: 'region', path: 'seq', frames: 3 } }, l: { src: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] }, lm: { kind: 'linkedmesh', source: 'src' } } } },
      events: { e: { int: 1 }, g: {} },
      constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }],
      anims: {
        a: {
          deform: [
            { slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1, 1, 1, 1, 1, 1], curve: [0.2, 0.1, 0.4, 0.9] }, { time: 1, offset: 2, vertices: [2] }, { time: 2 }] },
            { slot: 'w', attachment: 'x', keys: [{ time: 0, vertices: [1, 1], curve: 'stepped' }, { time: 1, vertices: [1, 1, 1, 1, 1, 1] }] },
            { slot: 'c', attachment: 'k', keys: [{ time: 0 }] },
            { slot: 'l', attachment: 'src', keys: [{ time: 0, vertices: [3, 3] }] },
          ],
          sequence: [{ slot: 'r', attachment: 'q', keys: [{ time: 0, mode: 'loop', delay: 0.1 }] }],
          drawOrder: [{ time: 0, offsets: [{ slot: 's', offset: 1 }] }, { time: 1 }],
          events: [{ time: 0, name: 'e' }, { time: 1, name: 'g', string: 'x' }],
        },
        sa: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1] }] }], sequence: [{ slot: 'r', attachment: 'q', keys: [{ time: 0, index: 1 }] }], drawOrder: [{ time: 0 }] },
      },
    });
    // Not pushed onto cdModels: this document is counted, not compared, and the HOLE coverage below reads the compared probes alone.
    const census = animationCensusOf(pair.model, GRID9);
    // By hand: five deform timelines (four in "a", one in the slider's "sa"), one weighted, one on a clipping polygon, one on a linked mesh's source;
    // one Bézier and one stepped segment; partial runs: the offset one of "a"'s s, the short one of w, the short one of l's source, "sa"'s one number — four;
    // keys with no run: s's last and the clip's — two; "sa" is a slider's animation: its deform, its sequence and its draw order.
    const want: Partial<Record<AnimationCensusField, number>> = {
      deform: 5, deformWeighted: 1, deformPath: 0, deformClipping: 1, deformLinked: 1, deformBezier: 1, deformStepped: 1, deformPartialRun: 4, deformEmptyKey: 2, deformSlider: 1,
      sequence: 2, sequenceRegion: 2, sequenceSlider: 1, drawOrder: 2, drawOrderEmpty: 2, drawOrderSlider: 1, events: 1, eventPayload: 2,
    };
    for (const [field, n] of Object.entries(want)) if (census[field as AnimationCensusField] !== n) probes.push(`${field} counted ${census[field as AnimationCensusField]}, not ${n}`);
    // The fields no compared row reaches are HOLEs; every one is reached by this suite's CD probes.
    const holes = animationReachLines(rows).filter((l) => l.startsWith('  HOLE')).map((l) => /animations (\S+):/.exec(l)?.[1] ?? l).filter((f) => f in REMAINDER_CENSUS_BLOCKS);
    const reachedByProbes = new Set(cdModels.flatMap((m) => Object.keys(REMAINDER_CENSUS_BLOCKS).filter((f) => (animationCensusOf(m, GRID9)[f as AnimationCensusField] ?? 0) > 0)));
    // deformPath is CP12's: its deformed path is read there.
    const uncovered = holes.filter((f) => f !== 'deformPath' && !reachedByProbes.has(f));
    if (uncovered.length > 0) probes.push(`no compared row and no CD probe reaches ${uncovered.join(', ')}`);
    const ok = probes.length === 0;
    say(
      'CD12_THE_REMAINDERS_CENSUS_COUNTS_A_HAND_MADE_DOCUMENT_AS_COMPUTED_BY_HAND_AND_EVERY_HOLE_IS_A_PROBES',
      ok,
      probeDetail(ok, probes, `${Object.keys(want).length} fields of a document keying every kind counted as by hand; ${holes.length} HOLE(s) over the compared rows — ${holes.join(', ')} — each reached by a CD probe at tolerance 0 (deformPath by CP12's deformed path)`),
      'issue #955: the laterTimelines HOLE is replaced by a census per kind, and a census that miscounts turns a HOLE into a REACH in silence — held on a document whose every count is computed by hand',
    );
    for (const line of animationReachLines(rows)) if (line.startsWith('  HOLE') && holes.some((h) => line.includes(`animations ${h}:`))) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  }

  // --- CD13: what the core cannot pose exactly is left out by name --
  if (parent) {
    const probes: string[] = [];
    const tri: RAtt = { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] };
    const absences: Array<[string, RSpec, string, string]> = [
      ['a deform on a placeholder two skins fill', {
        bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: tri } }, other: { s: { m: tri } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1, 1] }] }] } },
      }, 'animations.attachments', 'slot "s" shows placeholder "m", which skins "default", "other" fill'],
    ];
    for (const [label, spec, block, expected] of absences) {
      const pair = remainderPair(spec);
      const core = coreDump(readModel(pair.model, label), GRID9);
      const why = core.absent?.find((x) => x[0] === block)?.[1] ?? '';
      if (!why.includes(expected)) probes.push(`${label}: ${block} ${why === '' ? 'posed' : `left out as "${why.slice(0, 200)}"`}, not naming ${JSON.stringify(expected)}`);
      const c = remainderCompare(pair, GRID9);
      if (!c.skipped.some((x) => x.startsWith(`${block}:`))) probes.push(`${label}: compare did not SKIP ${block}`);
    }
    // A slider deforming a curve a path constraint walks leaves the bones out (src/core/constraints_slider.ts).
    const walked = coreDump(readModel(remainderPair({
      bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 5 }], slots: [{ name: 'p', bone: 'root', attachment: 'k' }],
      skins: { default: { p: { k: { kind: 'path', xy: [0, 0, 10, 0, 20, 0, 30, 0, 40, 0, 50, 0], lengths: [50, 100] } } } },
      constraints: [{ type: 'path', name: 'pc', bones: ['b'], slot: 'p' }, { type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }],
      anims: { sa: { deform: [{ slot: 'p', attachment: 'k', keys: [{ time: 0, vertices: [1, 2] }] }] } },
    }).model, 'the walked-path probe'), GRID9);
    const walkedWhy = walked.absent?.find((x) => x[0] === 'setup.bones')?.[1] ?? '';
    if (!walkedWhy.includes('which deforms walked path attachment(s) "default/p/k"')) probes.push(`a slider deforming a walked path: setup.bones ${walkedWhy === '' ? 'posed' : `left out as "${walkedWhy.slice(0, 200)}"`}`);
    const ok = probes.length === 0;
    say(
      'CD13_WHAT_THE_CORE_CANNOT_POSE_EXACTLY_IS_LEFT_OUT_BY_NAME',
      ok,
      probeDetail(ok, probes, `${absences.length + 1} documents each left out naming why — a deform on a placeholder two skins fill (which record --skin all shows is the file's skin order), a slider deforming a curve a path walks (unmeasured) — and compare SKIPs the block by name`),
      'issue #955: where the model does not hold what decides the pose, or the case was not measured, the block is SKIP by name, never a guess',
    );
  }

  // --- CD14: a slider switching a slot to another attachment clears the deform and the frame the sample set, and naming the one shown keeps them --
  if (parent) {
    const probes: string[] = [];
    const m: RAtt = { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] };
    const n: RAtt = { kind: 'mesh', xy: [10, 10, 11, 10, 10, 11] };
    const deformOf = (att: string, v: number[]): RKeyed[] => [{ slot: 's', attachment: att, keys: [{ time: 0, vertices: v }] }];
    const toN = { s: { attachment: [{ time: 0, name: 'n' }] } };
    const meshCase = (sa: RAnim, a: RAnim): RSpec => ({ bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m, n } } }, constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }], anims: { sa, a } });
    const seriesCase = (sa: RAnim, a: RAnim): RSpec => ({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'r' }], skins: { default: { s: { r: { kind: 'region', path: 'a', frames: 4, setup: 1 }, q: { kind: 'region', path: 'b', frames: 4, setup: 2 } } } },
      constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }], anims: { sa, a },
    });
    const stepOf = (att: string, index: number): RKeyed[] => [{ slot: 's', attachment: att, keys: [{ time: 0, index }] }];
    const toQ = { s: { attachment: [{ time: 0, name: 'q' }] } };
    // Each case with the sample's row spine-core gave: the attachment shown and its first vertex (a mesh) or its frame (a series).
    const cases: Array<[string, RSpec, string]> = [
      ['m to n over a sample deforming m', meshCase({ slots: toN }, { deform: deformOf('m', [100, 100]) }), 'n 10,10'],
      ['m to n over a sample deforming n (it found m shown)', meshCase({ slots: toN }, { deform: deformOf('n', [100, 100]) }), 'n 10,10'],
      ['naming m over a sample deforming m keeps it', meshCase({ slots: { s: { attachment: [{ time: 0, name: 'm' }] } } }, { deform: deformOf('m', [100, 100]) }), 'm 99.999998,100'],
      ['m to n, then the slider\'s own deform of n', meshCase({ slots: toN, deform: deformOf('n', [7, 7]) }, { deform: deformOf('m', [100, 100]) }), 'n 17,17'],
      ['r to q over a sample stepping r', seriesCase({ slots: toQ }, { sequence: stepOf('r', 3) }), 'q frame 2'],
      ['naming r over a sample stepping r keeps it', seriesCase({ slots: { s: { attachment: [{ time: 0, name: 'r' }] } } }, { sequence: stepOf('r', 3) }), 'r frame 3'],
      ['r to q, then the slider\'s own step of q', seriesCase({ slots: toQ, sequence: stepOf('q', 0) }, { sequence: stepOf('r', 3) }), 'q frame 0'],
    ];
    for (const [label, spec, expected] of cases) {
      const pair = remainderPair(spec);
      cdModels.push(pair.model);
      const d = remainderSpine(pair, ONE_SAMPLE);
      const row = d.animations.find((x) => x.name === 'a')?.samples[0].attachments[0];
      const v = (row?.[3] ?? []) as number[];
      const read = row === undefined ? 'none' : spec.skins.default.s[row[1]]?.kind === 'region' ? `${row[1]} frame ${Math.round(v[4] - v[0]) - 1}` : `${row[1]} ${v[0]},${v[1]}`;
      if (read !== expected) probes.push(`${label}: spine-core's sample read ${read}, not the measured ${expected}`);
      const c = remainderCompare(pair, ONE_SAMPLE);
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: the core ${blocksSkipped(c).join('; ') || c.first}`);
    }
    const ok = probes.length === 0;
    say(
      'CD14_A_SLIDER_SWITCHING_A_SLOT_CLEARS_THE_DEFORM_AND_THE_FRAME_THE_SAMPLE_SET_AND_NAMING_THE_ONE_SHOWN_KEEPS_THEM',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written switches, each spine-core's row as measured and the core exact at tolerance 0 at setup and at the sample: a switch to another mesh or series drew it undeformed at its setup frame — even over a sample keying the one switched to — naming the one shown kept the sample's deform and frame, and the slider's own keys after its switch applied`),
      'issue #955: the sample\'s deform and sequence timelines are matched against what the slot shows after the sample\'s own switches, and a slider switching the slot to another attachment clears them (src/core/deform.ts, *A switch*). The first reading — every timeline matched against the slot\'s final attachment — posed the second case deformed, which spine-core does not',
    );
  }


  // --- CD15: only immutable identity is shared; the next pose reads its own skin, switches, time and mix (issue #1531) --
  if (parent) {
    const spec: RSpec = {
      bones: [{ name: 'root' }, { name: 'dial', parent: 'root' }, { name: 'inactive', parent: 'root', skin: true }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'link', bone: 'root', attachment: 'on' }, { name: 'r', bone: 'root', attachment: 'r' }, { name: 'idle', bone: 'root', attachment: 'idle' }, { name: 'hidden', bone: 'inactive', attachment: 'm' }],
      skins: {
        default: {
          s: { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] }, n: { kind: 'mesh', xy: [10, 10, 11, 10, 10, 11] } },
          link: { on: { kind: 'linkedmesh', source: 'm', slot: 's', timelines: true }, off: { kind: 'linkedmesh', source: 'm', slot: 's', timelines: false } },
          r: { r: { kind: 'region', path: 'series', frames: 4, setup: 1 } },
          idle: { idle: { kind: 'region' } }, hidden: { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } },
        },
        alt: { s: { m: { kind: 'mesh', xy: [20, 20, 21, 20, 20, 21] } }, r: { r: { kind: 'region', path: 'other', frames: 3, setup: 2 } } },
      },
      constraints: [{ type: 'slider', name: 'drive', animation: 'slider', bone: 'dial', property: 'x', scale: 1, local: true }],
      anims: {
        sample: {
          bones: { dial: { translatex: [{ time: 0, value: 0 }, { time: 1, value: 1 }] } },
          deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [0, 0] }, { time: 1, vertices: [8, 4] }] }, { slot: 'hidden', attachment: 'm', keys: [{ time: 0, vertices: [9, 9] }] }],
          sequence: [{ slot: 'r', attachment: 'r', keys: [{ time: 0, mode: 'loop', delay: 0.25 }] }],
        },
        slider: {
          slots: { s: { attachment: [{ time: 0, name: 'm' }, { time: 0.5, name: 'n' }, { time: 0.75, name: null }, { time: 0.9, name: 'm' }] } },
          deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [2, 0] }, { time: 1, vertices: [6, 0] }] }, { slot: 's', attachment: 'n', keys: [{ time: 0, vertices: [7, 0] }] }],
          sequence: [{ slot: 'r', attachment: 'r', keys: [{ time: 0, index: 3 }] }],
        },
      },
    };
    const pair = remainderPair(spec);
    const doc = readModel(pair.model, 'the attachment identity probe');
    const view = underSkin(doc, 'default');
    const alt = underSkin(doc, 'alt');
    const placeholders = new Map(view.slots.map((s) => [s.name, s.setup]));
    const sample = view.animations.find((a) => a.name === 'sample')!.timelines;
    const slider = view.animations.find((a) => a.name === 'slider')!.timelines;
    const app = (at: number, alpha = 1, additive = false) => ({ name: 'slider', timelines: slider, at, alpha, additive });
    type StateArgs = Parameters<typeof attachmentStates>;
    const args = (v: CompiledDocument, t: number | null, apps: StateArgs[4] = [], p: StateArgs[2] = placeholders, mixed?: StateArgs[6]): StateArgs => [v, shownAttachment, p, t === null ? null : { timelines: sample, t }, apps, {}, mixed];
    const requests: Array<[string, StateArgs]> = [
      ['deform: first', args(view, 0)], ['deform: next', args(view, 0.5)],
      ['sequence: next', args(view, 0.75)],
      ['slider: first', args(view, 0.5, [app(0.2)])], ['slider: same placeholder next time', args(view, 0.5, [app(0.4)])],
      ['slider: next mix', args(view, 0.5, [app(0.4, 0.25)])], ['slider: additive', args(view, 0.5, [app(0.4, 0.25, true)])],
      ['slider: switch', args(view, 0.5, [app(0.6)])], ['slider: hide', args(view, 0.5, [app(0.8)])], ['slider: restore', args(view, 0.5, [app(1)])],
      ['slider: order', args(view, 0.5, [app(0.6), app(0.2)])], ['slider: reverse order', args(view, 0.5, [app(0.2), app(0.6)])],
      ['placeholder: next', args(view, 0.5, [], new Map([...placeholders, ['s', 'n'], ['link', 'off']]))],
      ['placeholder: absent', args(view, 0.5, [], new Map([...placeholders, ['s', 'missing']]))],
      ['skin: next view', args(alt, 0.5)], ['skin: no skin', args(underNoSkin(doc), 0.5)],
      ['skin: ambiguity', args(doc, 0.5)], ['skin: back', args(view, 0.5)],
      ['mixed: first', args(view, null, [], placeholders, new Map([['s', { deform: [1, 0, 1, 0, 0, 1], seen: ['default/s/m'] }]]))],
      ['mixed: next', args(view, null, [], placeholders, new Map([['s', { deform: [5, 0, 1, 0, 0, 1], seen: ['default/s/m'] }]]))],
      ['mixed: reset on switch', args(view, null, [app(0.6)], placeholders, new Map([['s', { deform: [5, 0, 1, 0, 0, 1], seen: ['default/s/m'] }]]))],
    ];
    const fresh = requests.map(([, a]) => {
      const d = a[0].skin === 'all' ? readModel(pair.model) : a[0].skin === null ? underNoSkin(readModel(pair.model)) : underSkin(readModel(pair.model), a[0].skin);
      return attachmentStates(d, a[1], a[2], a[3], a[4], a[5], a[6]);
    });
    const faults = (read: typeof attachmentStates): string[] => {
      const out: string[] = [];
      const kept = requests.map(([label, a], i) => {
        const result = read(...a);
        out.push(...sameLeaves(result, fresh[i], label));
        return { label, result, text: JSON.stringify(result) };
      });
      for (const k of kept) if (JSON.stringify(k.result) !== k.text) out.push(`retained: ${k.label} changed after its next pose`);
      const a = read(...args(view, null)).shown;
      const b = read(...args(view, null)).shown;
      const sampled = read(...args(view, 0.2)).shown;
      if (a.find((s) => s.slot === 'idle') !== sampled.find((s) => s.slot === 'idle')) out.push('identity: an unrelated timeline rebuilt the idle slot');
      if (a.length === 0) out.push('identity: no static attachment was shown');
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i] || !Object.isFrozen(a[i])) out.push(`identity: slot "${a[i].slot}" rebuilt or writable`);
      return out;
    };
    const live = faults(attachmentStates);
    const probes: string[] = [...live];
    // Raw doubles against the official poser, not just this reader against a fresh copy of itself.
    for (const skin of ['default', 'alt', 'none']) {
      const compared = remainderCompare(pair, { phase: 'grid', samples: 9, skin, physics: 'none', dt: null, raw: true });
      if (!compared.identical || blocksSkipped(compared).length > 0) probes.push(`oracle: skin "${skin}": ${compared.first ?? blocksSkipped(compared).join('; ')}`);
    }
    const track = openTrack(view, 'sample', { loop: false, reset: 'animation' });
    const firstPose = track.first;
    const firstText = JSON.stringify(firstPose);
    const switched = track.step(0.6);
    const hidden = track.step(0.2);
    const restored = track.step(0.2);
    if (firstPose.drawn.find((s) => s.slot === 's')?.attachment !== 'm' || switched.drawn.find((s) => s.slot === 's')?.attachment !== 'n' || hidden.drawn.some((s) => s.slot === 's') || restored.drawn.find((s) => s.slot === 's')?.attachment !== 'm') probes.push('track: the slider did not switch, hide and restore on the next frame');
    if (JSON.stringify(firstPose) !== firstText) probes.push('track: later slider frames changed the retained first pose');
    const first = fresh[0].shown;
    if (first.find((s) => s.slot === 's')?.deform?.[0] !== 0 || fresh[1].shown.find((s) => s.slot === 's')?.deform?.[0] !== 4) probes.push('measurement: the sample did not move m from 0 to 4');
    if (fresh[2].shown.find((s) => s.slot === 'r')?.frame !== 3) probes.push('measurement: the next sequence sample did not show frame 3');
    if (first.find((s) => s.slot === 'link')?.deform?.[0] !== 0 || fresh[12].shown.find((s) => s.slot === 'link')?.deform !== undefined) probes.push('measurement: linked timeline inheritance did not turn off');
    if (first.find((s) => s.slot === 'hidden')?.deform !== undefined) probes.push('measurement: an inactive slot was deformed');
    if (fresh[16].why.length === 0) probes.push('measurement: the merged view did not name its ambiguous timeline');
    let held: ReturnType<typeof attachmentStates> | undefined;
    const stale = faults((...a) => held ??= attachmentStates(...a));
    const categories = ['deform: ', 'sequence: ', 'slider: ', 'placeholder: ', 'skin: ', 'mixed: '];
    for (const at of categories) {
      const raised = raisedBy(stale, { was: live, at });
      if (raised.length === 0) probes.push(`a cache keeping posed values was not caught at ${at}`);
    }
    const copied = faults((...a) => {
      const r = attachmentStates(...a);
      return { ...r, shown: r.shown.map((s) => ({ ...s })) };
    });
    const copyRaised = raisedBy(copied, { was: live, at: 'identity: ' });
    if (copyRaised.length === 0) probes.push('per-pose identity copies were not caught');
    // Even one resolver function can read different state between poses; it must not enter the immutable-reader cache.
    let other = false;
    const resolve: typeof shownAttachment = (d, s) => shownAttachment(other ? alt : d, s);
    const before = attachmentStates(view, resolve, placeholders, null, []);
    other = true;
    const after = attachmentStates(view, resolve, placeholders, null, []);
    if (before.shown.find((s) => s.slot === 's')?.skin !== 'default' || after.shown.find((s) => s.slot === 's')?.skin !== 'alt') probes.push('resolver: the same planted resolver did not reflect its next value');
    const ok = probes.length === 0;
    say(
      'CD15_ATTACHMENT_IDENTITY_IS_SHARED_BUT_SKIN_SLIDER_PLACEHOLDER_SEQUENCE_AND_DEFORM_VALUES_STAY_FRESH',
      ok,
      probeDetail(ok, probes, `${requests.length} successive requests equal a fresh document view at every leaf, retained results unchanged; linked inheritance, inactive slots and merged-skin ambiguity held; static entries shared and frozen; a stale posed-value cache read red in all ${categories.length} change groups, per-pose identity copies on ${copyRaised.length} row(s); a planted resolver reflects its next value; three skin views exact against spine-core at 0 ulps; a live slider switches, hides and restores on successive frames`),
      'issue #1531: cache only attachment and timeline identity, by document view and placeholder; times, slider order and mixes, sequence frames and mixed deforms belong to the current pose',
    );
  }
}
