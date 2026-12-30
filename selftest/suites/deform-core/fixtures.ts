import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { spineFileSha256 } from '../../../src/model.ts';

export type DmObj = Record<string, unknown>;

interface DmBinding { bone: string; x: number; y: number; w: number }

type DmAtt =
  | { kind: 'mesh'; xy?: number[]; weighted?: DmBinding[][]; color?: string }
  | { kind: 'linkedmesh'; source: string; timelines: boolean; color?: string; from?: string }
  | { kind: 'region' };

interface DmAnim { bones?: Record<string, Record<string, DmObj[]>>; slots?: Record<string, Record<string, DmObj[]>>; deform?: Array<{ skin?: string; slot: string; attachment: string; keys: DmObj[] }> }

export interface DmSpec { bones: DmObj[]; slots: Array<{ name: string; bone: string; attachment?: string; color?: string }>; skins: Record<string, Record<string, Record<string, DmAtt>>>; constraints?: DmObj[]; anims: Record<string, DmAnim> }

export interface DmTexts { skeletonText: string; atlasText: string; modelText: string }

/**
 * One hand-written skeleton spelled twice — the Spine file and its atlas, and
 * the model document — the way the core suite's probe builders spell theirs
 * (a mesh's triangles a fan, its uvs 0.5; a linked mesh in its source's slot
 * and skin; a constraint's `type` the model's `kind`).
 */
export function dmPair(spec: DmSpec): DmTexts {
  const index = new Map(spec.bones.map((b, i) => [b.name as string, i]));
  const regions = new Set<string>();
  const count = (a: { xy?: number[]; weighted?: DmBinding[][] }): number => (a.xy !== undefined ? a.xy.length / 2 : (a.weighted ?? []).length);
  const fan = (n: number): number[] => Array.from({ length: n - 2 }, (_v, i) => [0, i + 1, i + 2]).flat();
  const colour = (c: string | undefined): DmObj => (c === undefined ? {} : { color: c });
  const spineAtt = (name: string, a: DmAtt): DmObj => {
    regions.add(name);
    if (a.kind === 'region') return { width: 8, height: 8 };
    // `from`: the source's slot when it is filed under another (issue #1019's DM12) — the Spine file names it, the model's link carries it.
    if (a.kind === 'linkedmesh') return { type: 'linkedmesh', source: a.source, ...(a.from === undefined ? {} : { slot: a.from }), timelines: a.timelines, width: 4, height: 4, ...colour(a.color) };
    const n = count(a);
    const vertices = a.xy ?? (a.weighted ?? []).flatMap((v) => [v.length, ...v.flatMap((b) => [index.get(b.bone) as number, b.x, b.y, b.w])]);
    return { type: 'mesh', uvs: new Array<number>(2 * n).fill(0.5), triangles: fan(n), vertices, hull: n, width: 4, height: 4, ...colour(a.color) };
  };
  const modelAtt = (a: DmAtt, skin: string, slot: string): DmObj => {
    if (a.kind === 'region') return { kind: 'region', width: 8, height: 8, atlas: { width: 4, height: 4, offsetX: 0, offsetY: 0, originalWidth: 4, originalHeight: 4 } };
    if (a.kind === 'linkedmesh') return { kind: 'linkedmesh', source: a.source, skin, slot: a.from ?? slot, timelines: a.timelines, width: 4, height: 4, ...colour(a.color) };
    const n = count(a);
    const vertices = a.xy !== undefined ? { weighted: false, xy: a.xy } : { weighted: true, bindings: (a.weighted ?? []).map((v) => v.map((b) => ({ bone: b.bone, x: b.x, y: b.y, weight: b.w }))) };
    return { kind: 'mesh', uvs: new Array<number>(2 * n).fill(0.5), triangles: fan(n), vertices, hull: n, edges: [], width: 4, height: 4, ...colour(a.color) };
  };
  const skinNames = Object.keys(spec.skins);
  const table = (skin: string, model: boolean): DmObj =>
    Object.fromEntries(Object.entries(spec.skins[skin]).map(([slot, e]) => [slot, Object.fromEntries(Object.entries(e).map(([k, a]) => [k, model ? modelAtt(a, skin, slot) : spineAtt(k, a)]))]));
  const named = (group: Record<string, Record<string, DmObj[]>> | undefined): DmObj[] => Object.entries(group ?? {}).map(([name, tls]) => ({ name, timelines: Object.entries(tls).map(([k, keys]) => ({ name: k, keys })) }));
  const grouped = (a: DmAnim): Map<string, Map<string, Map<string, DmObj[]>>> => {
    const out = new Map<string, Map<string, Map<string, DmObj[]>>>();
    for (const d of a.deform ?? []) {
      const skin = d.skin ?? 'default';
      if (!out.has(skin)) out.set(skin, new Map());
      const slots = out.get(skin) as Map<string, Map<string, DmObj[]>>;
      if (!slots.has(d.slot)) slots.set(d.slot, new Map());
      (slots.get(d.slot) as Map<string, DmObj[]>).set(d.attachment, d.keys);
    }
    return out;
  };
  const spine = {
    skeleton: { spine: '4.3.13' },
    bones: spec.bones,
    slots: spec.slots.map((s) => ({ name: s.name, bone: s.bone, ...(s.attachment === undefined ? {} : { attachment: s.attachment }), ...colour(s.color) })),
    ...(spec.constraints === undefined ? {} : { constraints: spec.constraints }),
    skins: skinNames.map((k) => ({ name: k, attachments: table(k, false) })),
    animations: Object.fromEntries(Object.entries(spec.anims).map(([n, a]) => {
      const g = grouped(a);
      return [n, {
        ...(a.bones === undefined ? {} : { bones: a.bones }),
        ...(a.slots === undefined ? {} : { slots: a.slots }),
        ...(g.size === 0 ? {} : { attachments: Object.fromEntries([...g].map(([skin, slots]) => [skin, Object.fromEntries([...slots].map(([slot, m]) => [slot, Object.fromEntries([...m].map(([att, keys]) => [att, { deform: keys }]))]))])) }),
      }];
    })),
  };
  const model = {
    spec: 'rigc-compiled/1',
    // #958: every model document states its reference scale; these probes' Spine headers state none, so the compiler's unstated value.
    referenceScale: UNSTATED_REFERENCE_SCALE,
    bones: spec.bones.map(({ inherit, ...b }) => ({ ...b, ...(inherit === undefined ? {} : { inheritMode: inherit }) })),
    slots: spec.slots.map(({ attachment, ...s }) => ({ ...s, setup: attachment ?? null })),
    skins: skinNames.map((k) => ({ name: k, bones: [], constraints: {}, attachments: table(k, true) })),
    constraints: (spec.constraints ?? []).map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })),
    events: [],
    animations: Object.entries(spec.anims).map(([name, a]) => ({
      name, duration: 0, bones: named(a.bones), slots: named(a.slots),
      constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
      attachments: [...grouped(a)].map(([skin, slots]) => ({ name: skin, slots: [...slots].map(([slot, m]) => ({ name: slot, attachments: [...m].map(([att, keys]) => ({ name: att, deform: keys })) })) })),
      drawOrder: [], events: [],
    })),
    images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {},
    // #968: the pair is one output, so the document records the Spine text written beside it — its real digest, not a forged one.
    spine: { sha256: spineFileSha256(JSON.stringify(spine)) },
  };
  const atlasText = `page.png\n\tsize: 64, 64\n${[...regions].map((n) => `${n}\n\tbounds: 0, 0, 4, 4\n`).join('')}`;
  return { skeletonText: JSON.stringify(spine), atlasText, modelText: JSON.stringify(model) };
}

/**
 * A random skeleton for the hooks: bones under a parent turned, scaled and
 * reflected (some in the four non-normal inherit modes); an unweighted mesh, a
 * linked mesh of it and a smaller mesh on one slot, a weighted mesh and a
 * linked mesh with `timelines` false on another, a region, and a placeholder a
 * second skin fills with a weighted mesh of another vertex count; colours on
 * slots and meshes; an animation keying bones, the slots' attachments and
 * alpha (0 among them) and linear and stepped deforms on every mesh — never a
 * Bézier deform segment, which is the raw core's named HOLE (issue #975) — and,
 * `withSliders`, one to three sliders applying animations of their own:
 * dials local and world on every property, from/to/scale, loop, additive, mix
 * 0, 1 and between, and bone-less times.
 */
export function dmRandomSpec(rnd: () => number, withSliders: boolean): DmSpec {
  const R = (lo: number, hi: number): number => Math.round((lo + rnd() * (hi - lo)) * 1e4) / 1e4;
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const hex = (): string => Array.from({ length: 4 }, () => Math.floor(rnd() * 256).toString(16).padStart(2, '0')).join('');
  const bones: DmObj[] = [{ name: 'root' }, { name: 'g', parent: 'root', rotation: R(-180, 180), scaleX: R(0.5, 2) * pick([1, -1]), scaleY: R(0.5, 2), shearY: R(-20, 20) }];
  for (let k = 1; k <= 4; k++) {
    const b: DmObj = { name: `b${k}`, parent: pick(['g', ...bones.slice(2).map((x) => x.name as string)]), x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180), scaleX: R(0.6, 1.6) * pick([1, 1, -1]), shearX: R(-10, 10) };
    if (rnd() < 0.25) b.inherit = pick(['onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection']);
    bones.push(b);
  }
  bones.push({ name: 'dial', parent: 'g', x: R(-20, 20), y: R(-20, 20), rotation: R(-100, 100), scaleX: R(0.3, 2), scaleY: R(0.3, 2), shearY: R(-20, 20) }, { name: 'dial2', parent: 'b1', rotation: R(-50, 50), x: R(-5, 5) });
  const BONES = ['root', 'b1', 'b2', 'b3', 'b4'];
  const xy = (n: number): number[] => Array.from({ length: 2 * n }, () => R(-60, 60));
  const weighted = (n: number): DmBinding[][] =>
    Array.from({ length: n }, () => {
      const k = 1 + Math.floor(rnd() * 3);
      const ws = Array.from({ length: k }, () => R(0.1, 1));
      const sum = ws.reduce((a, b) => a + b, 0);
      return ws.map((w, i) => ({ bone: pick(BONES), x: R(-40, 40), y: R(-40, 40), w: i === k - 1 ? Math.round((1 - ws.slice(0, -1).reduce((a, b) => a + Math.round((b / sum) * 1e4) / 1e4, 0)) * 1e4) / 1e4 : Math.round((w / sum) * 1e4) / 1e4 }));
    });
  const maybe = (c: string): { color?: string } => (rnd() < 0.5 ? { color: c } : {});
  const m1 = weighted(3 + Math.floor(rnd() * 3));
  const dress = weighted(4);
  const skins: DmSpec['skins'] = {
    default: {
      s0: { m0: { kind: 'mesh', xy: xy(4), ...maybe(hex()) }, l0: { kind: 'linkedmesh', source: 'm0', timelines: rnd() < 0.7, ...maybe(hex()) }, n0: { kind: 'mesh', xy: xy(3) } },
      s1: { m1: { kind: 'mesh', weighted: m1, ...maybe(hex()) }, l1: { kind: 'linkedmesh', source: 'm1', timelines: false } },
      s2: { r: { kind: 'region' } },
      s3: { d0: { kind: 'mesh', xy: xy(5) } },
    },
    dress: { s3: { d0: { kind: 'mesh', weighted: dress, ...maybe(hex()) } } },
  };
  const slots: DmSpec['slots'] = [
    { name: 's0', bone: 'b1', attachment: pick(['m0', 'l0']), ...maybe(hex()) },
    { name: 's1', bone: 'b2', attachment: pick(['m1', 'l1']), ...maybe(hex()) },
    { name: 's2', bone: 'b3', attachment: 'r' },
    { name: 's3', bone: 'b4', attachment: 'd0', ...maybe(hex()) },
  ];
  const times = (n: number, from = 0): number[] => {
    const out: number[] = [];
    let t = from;
    for (let i = 0; i < n; i++) {
      out.push(Math.round(t * 1e4) / 1e4);
      t += R(0.1, 0.6);
    }
    return out;
  };
  const deformKeys = (length: number): DmObj[] =>
    times(2 + Math.floor(rnd() * 3), rnd() < 0.3 ? R(0.05, 0.3) : 0).map((time, i, all) => {
      const k: DmObj = { time };
      if (rnd() < 0.85) {
        const offset = rnd() < 0.3 ? 2 * Math.floor(rnd() * (length / 2)) : 0;
        k.vertices = Array.from({ length: Math.max(1, length - offset - (rnd() < 0.3 ? 2 : 0)) }, () => R(-25, 25));
        if (offset > 0) k.offset = offset;
      }
      if (i < all.length - 1 && rnd() < 0.2) k.curve = 'stepped';
      return k;
    });
  const bindings = (w: DmBinding[][]): number => 2 * w.reduce((n, v) => n + v.length, 0);
  const boneKeys = (): Record<string, Record<string, DmObj[]>> => {
    const out: Record<string, Record<string, DmObj[]>> = {};
    for (let j = 0; j < 2; j++) {
      const b = pick(['b1', 'b2', 'b3', 'b4', 'dial']);
      out[b] = { ...(out[b] ?? {}), rotate: times(2 + Math.floor(rnd() * 2)).map((time) => ({ time, value: R(-90, 90) })), translate: times(2).map((time) => ({ time, x: R(-20, 20), y: R(-20, 20) })) };
    }
    return out;
  };
  const alpha = (): DmObj[] => times(2 + Math.floor(rnd() * 2)).map((time) => ({ time, value: pick([0, 1, R(0, 1)]) }));
  const anims: Record<string, DmAnim> = {
    a: {
      bones: boneKeys(),
      slots: {
        s0: { attachment: times(1 + Math.floor(rnd() * 2), R(0.2, 0.5)).map((time) => ({ time, name: pick(['m0', 'l0', 'n0', null]) })), alpha: alpha() },
        s1: { alpha: alpha() },
        ...(rnd() < 0.4 ? { s3: { attachment: [{ time: R(0.3, 0.8), name: null }] } } : {}),
      },
      deform: [
        { slot: 's0', attachment: 'm0', keys: deformKeys(8) },
        { slot: 's1', attachment: 'm1', keys: deformKeys(bindings(m1)) },
        ...(rnd() < 0.6 ? [{ slot: 's0', attachment: 'n0', keys: deformKeys(6) }] : []),
        { slot: 's3', attachment: 'd0', keys: deformKeys(10) },
        { skin: 'dress', slot: 's3', attachment: 'd0', keys: deformKeys(bindings(dress)) },
      ],
    },
  };
  const constraints: DmObj[] = [];
  if (withSliders) {
    for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
      anims[`sa${k}`] = {
        bones: boneKeys(),
        slots: rnd() < 0.5 ? { s1: { alpha: alpha() } } : {},
        deform: [{ slot: 's0', attachment: 'm0', keys: deformKeys(8) }, ...(rnd() < 0.5 ? [{ slot: 's1', attachment: 'm1', keys: deformKeys(bindings(m1)) }] : [])],
      };
      const c: DmObj = { type: 'slider', name: `sl${k}`, animation: `sa${k}` };
      if (rnd() < 0.3) c.additive = true;
      if (rnd() < 0.4) c.mix = pick([0, 1, R(0.2, 0.9)]);
      if (rnd() < 0.3) c.loop = true;
      if (rnd() < 0.75) {
        Object.assign(c, { bone: pick(['dial', 'dial2', 'b2']), property: pick(['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY']), scale: pick([R(0.001, 0.05), R(-0.05, -0.001), R(0.1, 1)]) });
        if (rnd() < 0.5) c.local = true;
        if (rnd() < 0.6) c.from = R(-50, 50);
        if (rnd() < 0.6) c.to = R(0, 1);
      } else c.time = R(-0.5, 2);
      constraints.push(c);
    }
  }
  return { bones, slots, skins, constraints, anims };
}
