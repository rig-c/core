import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { type ModelVertices } from '../../../../src/model.ts';
import {
  compareDumps,
  coreDump,
  dumpSkeleton,
  loadOracleData,
  uvSourceOf,
  type OracleDump,
  type OracleOptions,
} from '../../../../tools/pose_oracle.ts';
import { readModel } from '../../../../src/core/index.ts';
import { bezierPolyline, keyIndexAt, type TimelinePlant } from '../../../../src/core/animation.ts';
import { deformAt, deformPercent, heldArray, type CoreDeformKey } from '../../../../src/core/deform.ts';
import { type CoreContext, type Keyed, type Obj, type RAnim, type RAtt, type RBinding, type RSpec } from '../context.ts';

export function createCdFixtures(unitLists: CoreContext['unitLists']) {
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

  return {
    blocksSkipped,
    remainderPair,
    cdModels,
    remainderCompare,
    remainderSpine,
    dec5,
    FORTY_IRR,
    randomMesh,
    randomDeformKeys,
    deformLengthOf,
    deformEndOne,
    deformDoubleSum,
    deformWeightedAsPositions,
  };
}

export type CdFixtures = ReturnType<typeof createCdFixtures>;
