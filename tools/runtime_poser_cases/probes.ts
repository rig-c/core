/**
 * Probe document builders and seeded population generator for `tools/runtime_poser_cases.ts`.
 */

export type Obj = Record<string, unknown>;
export type Say = (name: string, problems: string[], detail: string) => void;

/** What the suite hands the cases: the checkout, a scratch directory, and the selftest's seeded generator (every population draws from it). */
export interface RuntimeCasesInput {
  root: string;
  work: string;
  random: (seed: number) => () => number;
}

export const MODES5 = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'] as const;
const PROPS = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;
export const rect = (w: number, h: number): Obj => ({ width: w, height: h, offsetX: 0, offsetY: 0, originalWidth: w, originalHeight: h });

/** A probe document: what a `rigc-compiled/1` model states, every section the reader requires present. */
export interface ProbeSpec {
  bones: Obj[];
  slots?: Obj[];
  /** The default skin's table, slot then placeholder. */
  attachments?: Record<string, Record<string, Obj>>;
  /** Skins beside the default one. */
  skins?: Obj[];
  constraints?: Obj[];
  events?: Obj[];
  animations?: Obj[];
}

export function probeModel(spec: ProbeSpec): string {
  return JSON.stringify({
    spec: 'rigc-compiled/1',
    referenceScale: 100,
    bones: spec.bones,
    slots: spec.slots ?? [],
    skins: [{ name: 'default', bones: [], constraints: {}, attachments: spec.attachments ?? {} }, ...(spec.skins ?? [])],
    constraints: (spec.constraints ?? []).map((c) => ({ declaredIn: 'rig', ...c })),
    events: spec.events ?? [],
    animations: (spec.animations ?? []).map((a) => ({ duration: 0, bones: [], slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [], ...a })),
    images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: '0'.repeat(64) },
  });
}

/** Rounded draws, so a document's numbers are short decimals as a writer would state them. */
function draws(rnd: () => number): { R: (lo: number, hi: number) => number; pick: <T>(l: readonly T[]) => T } {
  return {
    R: (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 1000) / 1000,
    pick: <T,>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)],
  };
}

/**
 * Keys at increasing times over [0, 1], each segment linear, stepped or a
 * Bézier whose handles lie inside it in time: `valueOf(key, c)` reads a key's
 * channel `c` (of `channels`), which the handles are placed around.
 */
function keysOf(rnd: () => number, channels: number, value: () => Obj, valueOf: (key: Obj, c: number) => number): Obj[] {
  const { R, pick } = draws(rnd);
  const n = 2 + Math.floor(rnd() * 3);
  const times = [0, ...Array.from({ length: n - 1 }, (_, i) => Math.round(((i + 1) / (n - 1)) * (0.7 + rnd() * 0.3) * 1000) / 1000)];
  const keys: Obj[] = times.map((time) => ({ time, ...value() }));
  for (let i = 0; i + 1 < keys.length; i++) {
    const shape = pick(['linear', 'stepped', 'bezier', 'bezier']);
    if (shape === 'stepped') keys[i].curve = 'stepped';
    else if (shape === 'bezier') {
      const t0 = keys[i].time as number;
      const t1 = keys[i + 1].time as number;
      const curve: number[] = [];
      for (let c = 0; c < channels; c++) {
        const v0 = valueOf(keys[i], c);
        const v1 = valueOf(keys[i + 1], c);
        curve.push(t0 + (t1 - t0) * R(0.05, 0.6), v0 + (v1 - v0) * R(-0.5, 1.5), t0 + (t1 - t0) * R(0.4, 0.95), v0 + (v1 - v0) * R(-0.5, 1.5));
      }
      keys[i].curve = curve.map((v) => Math.round(v * 1e5) / 1e5);
    }
  }
  return keys;
}

/** A key's numbered fields, read in order — what `keysOf` places a number key's handles around. */
const fields = (...names: string[]) => (key: Obj, c: number): number => key[names[c]] as number;
/** A colour key's channel `c`, its hex pair over 255. */
const colourChannel = (key: Obj, c: number): number => Number.parseInt((key.color as string).slice(2 * c, 2 * c + 2), 16) / 255;

const hex = (rnd: () => number, digits: number): string => Array.from({ length: digits / 2 }, () => Math.floor(rnd() * 256).toString(16).padStart(2, '0')).join('');

/** One population probe: the header's rig, every construct stage 0 poses, two animations. */
export function populationProbe(rnd: () => number): string {
  const { R, pick } = draws(rnd);
  const bones: Obj[] = [{ name: 'root' }];
  for (let k = 1; k <= 8; k++) {
    const b: Obj = { name: `b${k}`, parent: k === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
    if (rnd() < 0.5) Object.assign(b, { scaleX: pick([1, -1]) * R(0.3, 2), scaleY: pick([1, -1]) * R(0.3, 2), shearX: R(-30, 30), shearY: R(-30, 30) });
    if (rnd() < 0.25) b.inheritMode = pick(MODES5.slice(1));
    bones.push(b);
  }
  const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
  const below = (top: string, n: string): boolean => {
    for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
    return false;
  };
  const names = bones.slice(1).map((b) => b.name as string);
  const constraints: Obj[] = [];
  const count = 1 + Math.floor(rnd() * 4);
  for (let k = 0; k < count; k++) {
    const kind = pick(['ik1', 'ik2', 'transform']);
    if (kind === 'ik2') {
      const child = pick(names.filter((n) => parentOf.get(n) !== 'root'));
      if (child === undefined) continue;
      const parent = parentOf.get(child) as string;
      const targets = names.filter((n) => n !== parent && n !== child && !below(parent, n));
      if (targets.length === 0) continue;
      constraints.push({ kind: 'ik', name: `k${k}`, bones: [parent, child], target: pick(targets), mix: pick([1, R(0, 1)]), bendPositive: rnd() < 0.5, softness: pick([0, R(0, 20)]), stretch: rnd() < 0.3, scaleY: pick(['none', 'uniform', 'volume']) });
    } else if (kind === 'ik1') {
      const b = pick(names);
      const targets = names.filter((n) => n !== b && !below(b, n));
      if (targets.length === 0) continue;
      constraints.push({ kind: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]), compress: rnd() < 0.3, stretch: rnd() < 0.3, scaleY: pick(['none', 'uniform', 'volume']) });
    } else {
      // Absolute world targets are covered in every inherit mode, including both no-scale modes.
      const candidates = names;
      if (candidates.length === 0) continue;
      const b = pick(candidates);
      const sources = names.filter((n) => n !== b && !below(b, n));
      if (sources.length === 0) continue;
      const properties: Obj = {};
      for (const from of PROPS) {
        if (rnd() >= 0.4) continue;
        const to: Obj = {};
        for (const q of PROPS) if (rnd() < 0.3) to[q] = { ...(rnd() < 0.5 ? { offset: R(-20, 20) } : {}), ...(rnd() < 0.5 ? { scale: R(-2, 2) } : {}), ...(rnd() < 0.5 ? { max: R(-50, 50) } : {}) };
        if (Object.keys(to).length === 0) to[pick(PROPS)] = {};
        properties[from] = { ...(rnd() < 0.4 ? { offset: R(-20, 20) } : {}), to };
      }
      if (Object.keys(properties).length === 0) properties[pick(PROPS)] = { to: { [pick(PROPS)]: {} } };
      const source = pick(sources);
      // Repeated targets (issue #1591's review): the reader takes the list as written and the oracle applies each entry in turn,
      // so a list may name a bone several times — beside others, or one bone more times than the skeleton has bones.
      let targets = [b];
      const shape = rnd();
      if (shape < 0.25) {
        const others = candidates.filter((n) => n !== source && !below(n, source));
        targets = Array.from({ length: 2 + Math.floor(rnd() * 4) }, () => (rnd() < 0.5 ? b : pick(others)));
      } else if (shape < 0.35) {
        // One bone named more times than the skeleton has bones, then a bone with bones below it, which a short buffer would drop.
        const parents = candidates.filter((n) => n !== b && n !== source && !below(n, source) && names.some((m) => parentOf.get(m) === n));
        targets = [...Array.from({ length: 12 + Math.floor(rnd() * 13) }, () => b), ...(parents.length > 0 ? [pick(parents)] : [])];
      }
      const c: Obj = { kind: 'transform', name: `k${k}`, bones: targets, source, properties };
      if (rnd() < 0.3) c.clamp = true;
      for (const m of ['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY']) if (rnd() < 0.5) c[m] = pick([0, 1, R(-1, 2)]);
      for (const o of ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearY']) if (rnd() < 0.4) c[o] = R(-30, 30);
      constraints.push(c);
    }
  }
  for (const c of constraints.slice(0, 2)) for (const b of new Set(c.bones as string[])) bones.push({ name: `${b}_ax${c.name}`, parent: b, x: 1e4 }, { name: `${b}_ay${c.name}`, parent: b, y: 1e4 });

  // Three slots: a region, a mesh and a weighted mesh, each with a second placeholder its attachment timeline shows.
  const slotBone = (): string => pick(names);
  const region = (): Obj => ({ kind: 'region', x: R(-20, 20), y: R(-20, 20), rotation: R(-180, 180), scaleX: R(0.5, 2), scaleY: R(-2, 2), width: R(10, 80), height: R(10, 80), atlas: rect(64, 64) });
  const mesh = (): Obj => ({ kind: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], vertices: { weighted: false, xy: Array.from({ length: 8 }, () => R(-50, 50)) } });
  const weighted = (): Obj => {
    const pool = names.slice();
    const bindings = Array.from({ length: 4 }, () => {
      const n = 1 + Math.floor(rnd() * 3);
      const ws = Array.from({ length: n }, () => R(0.1, 1));
      const sum = ws.reduce((x, y) => x + y, 0);
      return ws.map((w) => ({ bone: pick(pool), x: R(-40, 40), y: R(-40, 40), weight: Math.round((w / sum) * 1e5) / 1e5 }));
    });
    return { kind: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], vertices: { weighted: true, bindings } };
  };
  const slots: Obj[] = [
    { name: 's0', bone: slotBone(), setup: 'p', ...(rnd() < 0.5 ? { color: hex(rnd, 8) } : {}) },
    { name: 's1', bone: slotBone(), setup: 'p', ...(rnd() < 0.5 ? { color: hex(rnd, 6) } : {}) },
    { name: 's2', bone: slotBone(), setup: 'p', ...(rnd() < 0.5 ? { color: hex(rnd, 8), dark: hex(rnd, 6) } : {}) },
  ];
  const attachments: Record<string, Record<string, Obj>> = { s0: { p: region(), q: mesh() }, s1: { p: mesh(), q: region() }, s2: { p: weighted(), q: weighted() } };

  const boneKinds: Array<[string, readonly string[], () => Obj]> = [
    ['rotate', ['value'], () => ({ value: R(-360, 360) })],
    ['translate', ['x', 'y'], () => ({ x: R(-30, 30), y: R(-30, 30) })],
    ['translatex', ['value'], () => ({ value: R(-30, 30) })],
    ['translatey', ['value'], () => ({ value: R(-30, 30) })],
    ['scale', ['x', 'y'], () => ({ x: R(-2, 2), y: R(-2, 2) })],
    ['scalex', ['value'], () => ({ value: R(0.2, 2) })],
    ['scaley', ['value'], () => ({ value: R(-2, 2) })],
    ['shear', ['x', 'y'], () => ({ x: R(-40, 40), y: R(-40, 40) })],
    ['shearx', ['value'], () => ({ value: R(-40, 40) })],
    ['sheary', ['value'], () => ({ value: R(-40, 40) })],
  ];
  const MIXES = ['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'];
  const animation = (name: string): Obj => {
    const keyed = new Set<string>();
    for (let i = 0; i < 3; i++) keyed.add(pick(names));
    const boneTimelines = [...keyed].map((bone) => {
      const kinds = new Set<number>();
      for (let i = 0; i < 1 + Math.floor(rnd() * 2); i++) kinds.add(Math.floor(rnd() * boneKinds.length));
      return { name: bone, timelines: [...kinds].map((k) => ({ name: boneKinds[k][0], keys: keysOf(rnd, boneKinds[k][1].length, boneKinds[k][2], fields(...boneKinds[k][1])) })) };
    });
    const ik = constraints.filter((c) => c.kind === 'ik' && rnd() < 0.5).map((c) => ({ name: c.name, keys: keysOf(rnd, 2, () => ({ mix: R(-0.2, 1.2), softness: pick([0, R(0, 15)]), bendPositive: rnd() < 0.5, compress: rnd() < 0.3, stretch: rnd() < 0.3 }), fields('mix', 'softness')) }));
    const transform = constraints.filter((c) => c.kind === 'transform' && rnd() < 0.5).map((c) => ({ name: c.name, keys: keysOf(rnd, MIXES.length, () => Object.fromEntries(MIXES.map((m) => [m, pick([0, 1, R(-0.5, 1.5)])])), fields(...MIXES)) }));
    const slotTimelines = [
      { name: 's0', timelines: [{ name: 'attachment', keys: [{ time: R(0, 0.3), name: 'q' }, { time: R(0.4, 0.6), name: null }, { time: R(0.7, 0.9), name: 'p' }] }, { name: 'rgba', keys: keysOf(rnd, 4, () => ({ color: hex(rnd, 8) }), colourChannel) }] },
      { name: 's1', timelines: [{ name: 'rgb', keys: keysOf(rnd, 3, () => ({ color: hex(rnd, 6) }), colourChannel) }, { name: 'attachment', keys: [{ time: R(0.2, 0.8), name: 'q' }] }] },
      { name: 's2', timelines: [{ name: 'alpha', keys: keysOf(rnd, 1, () => ({ value: R(-0.2, 1.2) }), fields('value')) }, { name: 'attachment', keys: [{ time: R(0.1, 0.9), name: 'q' }] }] },
    ];
    return { name, bones: boneTimelines, slots: slotTimelines, constraints: { ik, transform, path: [], physics: [], slider: [] } };
  };
  return probeModel({ bones, slots, attachments, constraints, animations: [animation('a'), animation('b')] });
}
