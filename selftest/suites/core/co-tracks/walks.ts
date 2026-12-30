import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { floorProbes } from '../../../support/floor-probes.ts';
import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import {
  loadOracleData,
  compareWalkDocuments,
  coreWalkDocument,
  spineWalkDocument,
  type WalkComparison,
} from '../../../../tools/pose_oracle.ts';
import { CoreInputError, readModel } from '../../../../src/core/index.ts';
import { inactiveHistoryProbe, walkBuilt, walkProbes as inactiveWalkProbes } from '../../../../tools/core_gate.ts';
import { loopedTime } from '../../../../src/core/raw.ts';
import { type WalkPlant } from '../../../../src/core/walk.ts';
import { type runCl } from '../cl.ts';
import { type CoreContext } from '../context.ts';

export type TrackContext = Pick<CoreContext, 'built' | 'say'>;
export type ClipPair = ReturnType<typeof runCl>['clipPair'];

export function checkWalks({ built, say }: TrackContext, reportCorpusHole: () => void) {
  // ===========================================================================
  // A10's looping walk through the core (issue #1025, cut 4c-5a): the walk
  // `A10_NO_NAN_AFTER_STEPPING` takes — the setup pose reset, then every
  // animation on a LOOPING track stepped 120 times by max(duration, 1) / 120 —
  // posed by `src/core/walk.ts` and by spine-core, every number compared at
  // tolerance 0, a non-finite one included (`compareWalkDocuments`).
  // ===========================================================================
  type WalkObj = Record<string, unknown>;
  /** A bones-only skeleton spelled twice — the Spine file and the model — for the walk's seeded population. */
  const loopingWalkPair = (rnd: () => number, durations: readonly number[], kinds: { physics: boolean; ik: boolean; transform: boolean; resets: boolean }): { spine: string; model: string; resetsAt: number[] } => {
    const R = (lo: number, hi: number): number => Math.round((lo + rnd() * (hi - lo)) * 1000) / 1000;
    const pick = <T,>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)];
    const MODES = ['onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
    const bones: WalkObj[] = [{ name: 'root' }];
    for (let j = 1; j <= 6; j++) {
      const b: WalkObj = { name: `b${j}`, parent: j === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
      if (rnd() < 0.3) Object.assign(b, { scaleX: pick([1, -1]) * R(0.3, 2), scaleY: pick([1, -1]) * R(0.3, 2), shearX: R(-30, 30), shearY: R(-30, 30) });
      if (rnd() < 0.3) b.inherit = pick(MODES);
      bones.push(b);
    }
    bones.push({ name: 't', parent: 'root', x: R(-100, 100), y: R(-100, 100) });
    const names = bones.slice(1, 7).map((b) => b.name as string);
    const constraints: WalkObj[] = [];
    if (kinds.ik) constraints.push({ type: 'ik', name: 'ik', bones: [pick(names)], target: 't', mix: pick([1, R(0, 1)]) });
    if (kinds.transform) constraints.push({ type: 'transform', name: 'tr', bones: [names[5]], source: 't', properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {} } } }, mixRotate: R(0, 1), mixX: R(0, 1) });
    const physics: string[] = [];
    if (kinds.physics) {
      for (let k = 0, n = 1 + Math.floor(rnd() * 2); k < n; k++) {
        const c: WalkObj = { type: 'physics', name: `p${k}`, bone: pick(names) };
        for (const f of ['x', 'y', 'rotate', 'scaleX', 'shearX']) if (rnd() < 0.5) c[f] = pick([1, R(0.05, 2)]);
        if (!['x', 'y', 'rotate', 'scaleX', 'shearX'].some((f) => f in c)) c.rotate = 1;
        for (const [f, lo, hi] of [['inertia', 0, 1], ['strength', 1, 300], ['damping', 0, 1], ['mass', 0.2, 3]] as const) if (rnd() < 0.4) c[f] = R(lo, hi);
        constraints.push(c);
        physics.push(c.name as string);
      }
    }
    const spineAnims: WalkObj = {};
    const modelAnims: WalkObj[] = [];
    const resetsAt: number[] = [];
    durations.forEach((d, ai) => {
      const keyed = pick(names);
      const later = (keys: WalkObj[]): WalkObj[] => keys.filter((k, i, a) => i === 0 || (k.time as number) > (a[i - 1].time as number));
      const group: WalkObj = { [keyed]: { rotate: later([{ time: 0, value: R(-90, 90) }, { time: Math.round(d * 500) / 1000, value: R(-90, 90) }, { time: d, value: R(-90, 90) }]) }, t: { translate: later([{ time: 0, x: R(-30, 30), y: R(-30, 30) }, { time: d, x: R(-30, 30), y: R(-30, 30) }]) } };
      const anim: WalkObj = { bones: group };
      const physicsTimelines: WalkObj[] = [];
      if (kinds.physics && kinds.resets) {
        const keyedPhysics: WalkObj = {};
        for (const name of physics) {
          const times = [...new Set([pick([0, d, R(0, d)]), pick([0, d, R(0, d)])])].sort((x, y) => x - y);
          resetsAt.push(...times);
          const resets = times.map((time) => ({ time }));
          const mix = [{ time: 0, value: R(0.2, 1) }, ...(d > 0 ? [{ time: d, value: R(0.2, 1) }] : [])];
          keyedPhysics[name] = { reset: resets, mix };
          physicsTimelines.push({ name, timelines: [{ name: 'reset', keys: resets }, { name: 'mix', keys: mix }] });
        }
        anim.physics = keyedPhysics;
      }
      const ikKeys: WalkObj[] = kinds.ik ? [{ time: 0, mix: R(0, 1) }, ...(d > 0 ? [{ time: d, mix: R(0, 1) }] : [])] : [];
      if (kinds.ik) anim.ik = { ik: ikKeys };
      spineAnims[`a${ai}`] = anim;
      modelAnims.push({
        name: `a${ai}`, duration: 0,
        bones: Object.entries(group).map(([name, tls]) => ({ name, timelines: Object.entries(tls as WalkObj).map(([k, keys]) => ({ name: k, keys })) })),
        slots: [], constraints: { ik: kinds.ik ? [{ name: 'ik', keys: ikKeys }] : [], transform: [], path: [], physics: physicsTimelines, slider: [] }, attachments: [], drawOrder: [], events: [],
      });
    });
    return {
      spine: JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [], constraints, skins: [{ name: 'default', attachments: {} }], animations: spineAnims }),
      model: JSON.stringify({
        spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE,
        bones: bones.map(({ inherit, ...b }) => ({ ...b, ...(inherit === undefined ? {} : { inheritMode: inherit }) })),
        slots: [], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }],
        constraints: constraints.map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })),
        events: [], animations: modelAnims,
        images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
      }),
      resetsAt,
    };
  };
  /** The walk's seeded population: durations under, at and over a second (and 0), physics with reset keys anywhere in the animation, ik and transform. */
  const WALK_DURATIONS = [0, 0.25, 0.4, 0.5, 0.77, 0.9, 1, 1.2, 2.5];
  const walkPopulation = (n: number, seed: number): Array<{ i: number; spine: string; model: string; physics: boolean; resets: boolean; wraps: boolean }> => {
    const rnd = seededRandom(seed);
    const out: Array<{ i: number; spine: string; model: string; physics: boolean; resets: boolean; wraps: boolean }> = [];
    for (let i = 0; i < n; i++) {
      const durations = [WALK_DURATIONS[Math.floor(rnd() * WALK_DURATIONS.length)], WALK_DURATIONS[Math.floor(rnd() * WALK_DURATIONS.length)]];
      const kinds = { physics: rnd() < 0.85, ik: rnd() < 0.4, transform: rnd() < 0.4, resets: rnd() < 0.8 };
      const pair = loopingWalkPair(rnd, durations, kinds);
      out.push({ i, spine: pair.spine, model: pair.model, physics: kinds.physics, resets: kinds.physics && kinds.resets && pair.resetsAt.length > 0, wraps: durations.some((d) => d < 1) });
    }
    return out;
  };
  const WALK_N = 60;
  const walkProbes = walkPopulation(WALK_N, 102505);
  /** A Spine file and its model document, both forged by `edit` — the walk's non-finite injections, on a built row. */
  type WalkForge = (spine: WalkObj, model: WalkObj) => boolean;
  const leafOfBones = (bones: WalkObj[]): WalkObj | undefined => {
    const parents = new Set(bones.map((b) => b.parent));
    return [...bones].reverse().find((b) => typeof b.parent === 'string' && !parents.has(b.name));
  };
  const firstAnimationOfBoth = (spine: WalkObj, model: WalkObj): { s: WalkObj; m: WalkObj; d: number } | null => {
    const name = Object.keys((spine.animations ?? {}) as WalkObj)[0];
    if (name === undefined) return null;
    const s = (spine.animations as Record<string, WalkObj>)[name];
    const m = (model.animations as WalkObj[]).find((a) => a.name === name);
    if (m === undefined) return null;
    let d = 0;
    JSON.stringify(s, (k, v: unknown) => {
      if (k === 'time' && typeof v === 'number') d = Math.max(d, v);
      return v;
    });
    return { s, m, d: d > 0 ? d : 1 };
  };
  /** One bone timeline set on both sides: the Spine group's entry, and the document's `{ name, timelines }` list. */
  const keyBoneOnBoth = (a: { s: WalkObj; m: WalkObj }, bone: string, timeline: string, keys: WalkObj[]): void => {
    const group = (a.s.bones ??= {}) as Record<string, WalkObj>;
    group[bone] = { ...(group[bone] ?? {}), [timeline]: keys };
    const list = a.m.bones as Array<{ name: string; timelines: Array<{ name: string; keys: WalkObj[] }> }>;
    let entry = list.find((b) => b.name === bone);
    if (entry === undefined) {
      entry = { name: bone, timelines: [] };
      list.push(entry);
    }
    entry.timelines = [...entry.timelines.filter((t) => t.name !== timeline), { name: timeline, keys }];
  };
  const ROOT_OF_MAX = Math.sqrt(Number.MAX_VALUE);
  const scaleChain = (factor: number): WalkForge => (spine, model) => {
    const leaf = leafOfBones(spine.bones as WalkObj[]);
    if (leaf === undefined) return false;
    for (const name of [leaf.name, leaf.parent]) {
      for (const bones of [spine.bones, model.bones] as WalkObj[][]) {
        const b = bones.find((x) => x.name === name);
        if (b !== undefined) b.scaleX = factor;
      }
    }
    return true;
  };
  const WALK_FORGES: Array<[string, WalkForge]> = [
    // M95b's shape: a parent and its leaf each at twice the square root of the largest double — the leaf's a past it.
    ['a scale chain past the largest double at the bone', scaleChain(2 * ROOT_OF_MAX)],
    // M96's shape: nine tenths of it — every bone finite, the leaf's vertices not.
    ['a scale chain past the largest double at the vertices', scaleChain(0.9 * ROOT_OF_MAX)],
    // A translate key on a leaf at 2^128, the first number past float32's largest: Infinity once the key is read as float32, from the key on.
    ['a translate key past float32 halfway through the first animation', (spine, model) => {
      const leaf = leafOfBones(spine.bones as WalkObj[]);
      const a = firstAnimationOfBoth(spine, model);
      if (leaf === undefined || a === null) return false;
      keyBoneOnBoth(a, leaf.name as string, 'translate', [{ time: 0, x: 0, y: 0 }, { time: a.d / 2, x: 2 ** 128, y: 0 }]);
      return true;
    }],
    // A physics constraint's mass keyed to 0: its inverse Infinity, every offset it integrates NaN.
    ['a physics mass keyed to 0', (spine, model) => {
      const c = ((spine.constraints ?? []) as WalkObj[]).find((x) => x.type === 'physics');
      const a = firstAnimationOfBoth(spine, model);
      if (c === undefined || a === null) return false;
      const keys = [{ time: 0, value: 0 }];
      const group = (a.s.physics ??= {}) as Record<string, WalkObj>;
      group[c.name as string] = { ...(group[c.name as string] ?? {}), mass: keys };
      const list = (a.m.constraints as { physics: Array<{ name: string; timelines: Array<{ name: string; keys: WalkObj[] }> }> }).physics;
      let entry = list.find((e) => e.name === c.name);
      if (entry === undefined) {
        entry = { name: c.name as string, timelines: [] };
        list.push(entry);
      }
      entry.timelines = [...entry.timelines.filter((t) => t.name !== 'mass'), { name: 'mass', keys }];
      return true;
    }],
  ];
  /** Every forge on every gallery row it applies to: the forged pair, both walks, the forge's label. */
  const forgedWalks = (): Array<{ label: string; row: string; spine: string; atlas: string; model: string }> => {
    const out: Array<{ label: string; row: string; spine: string; atlas: string; model: string }> = [];
    for (const b of built.filter((r) => r.name.startsWith('gallery/') && r.exits.every((e) => e === 0))) {
      const spineText = readFileSync(join(b.out, 'skeleton.json'), 'utf8');
      const modelText = readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8');
      const atlas = readFileSync(join(b.out, 'skeleton.atlas'), 'utf8');
      for (const [label, forge] of WALK_FORGES) {
        const spine = JSON.parse(spineText) as WalkObj;
        const model = JSON.parse(modelText) as WalkObj;
        if (forge(spine, model)) out.push({ label, row: b.name, spine: JSON.stringify(spine), atlas, model: JSON.stringify(model) });
      }
    }
    return out;
  };
  const forged = forgedWalks();
  /** A seeded probe or a forged row, both walks, compared — `walkPlant` in the core's walk when a plant asks. */
  const walkOf = (spine: string, atlas: string, model: string, where: string, walkPlant: WalkPlant = {}): WalkComparison | string => {
    try {
      return compareWalkDocuments(spineWalkDocument(loadOracleData(spine, atlas, where)), coreWalkDocument(readModel(model, where), undefined, {}, walkPlant));
    } catch (err) {
      if (err instanceof CoreInputError) return `${where}: the core refused it — ${err.message}`;
      throw err;
    }
  };

  // --- CO25: A10's looping walk through the core poses every built row, a seeded population and every non-finite injection as spine-core does --
  {
    const probes: string[] = [];
    const sum = { poses: 0, numbers: 0, wrapped: 0, wrappedAnimations: 0, nonFinite: 0 };
    const add = (c: WalkComparison): void => {
      for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] += c[k];
    };
    const rows = walkBuilt(built);
    for (const r of rows) {
      if (r.comparison !== null) add(r.comparison);
      if (r.verdict !== 'IDENTICAL') probes.push(`${r.name}: ${r.verdict} — ${r.why}`);
    }
    let seededExact = 0;
    let seededResets = 0;
    for (const p of walkProbes) {
      const c = walkOf(p.spine, '', p.model, `walk probe ${p.i}`);
      if (typeof c === 'string') probes.push(c);
      else {
        add(c);
        if (c.first === null) seededExact++;
        else if (probes.length < 12) probes.push(`walk probe ${p.i}: ${c.first}`);
        if (p.resets && p.wraps) seededResets++;
      }
    }
    let forgedExact = 0;
    let forgedNonFinite = 0;
    for (const f of forged) {
      const c = walkOf(f.spine, f.atlas, f.model, `${f.row} with ${f.label}`);
      if (typeof c === 'string') probes.push(c);
      else {
        add(c);
        if (c.first === null) forgedExact++;
        else if (probes.length < 12) probes.push(`${f.row} with ${f.label}: ${c.first}`);
        if (c.nonFinite > 0) forgedNonFinite++;
      }
    }
    // The inactive-bone probes (the production corpus's sign-of-zero rig, rebuilt in public): bones the view leaves inactive that a
    // transform constraint writes into hold the runtime's previous step — HISTORY (issue #979), counted apart and compared with nothing.
    const inactiveRows = inactiveWalkProbes();
    let history = 0;
    let historySign = 0;
    for (const r of inactiveRows) {
      if (r.verdict !== 'IDENTICAL' || r.comparison === null) probes.push(`${r.name}: ${r.verdict} — ${r.why}`);
      else {
        add(r.comparison);
        history += r.comparison.historyNumbers;
        historySign += r.comparison.historySignOnly;
      }
    }
    // Its plants, on the −150° probe (every applied step's four cells of four bones differ in sign alone, as on the production rig):
    // the HISTORY class taken away, a value off on the inactive bone no constraint writes, and a value off on a HISTORY bone.
    const pair = inactiveHistoryProbe(-150, 1, false);
    const spineSide = spineWalkDocument(loadOracleData(pair.spine, '', 'the inactive-bone probe'));
    const coreSide = (edit: (doc: ReturnType<typeof coreWalkDocument>) => void = () => {}): WalkComparison => {
      const doc = coreWalkDocument(readModel(pair.model, 'the inactive-bone probe'));
      edit(doc);
      return compareWalkDocuments(spineSide, doc);
    };
    const offAt = (doc: ReturnType<typeof coreWalkDocument>, bone: string): void => {
      const row = doc.animations[0].poses[0].bones.find((b) => b[0] === bone);
      if (row !== undefined) row[5] += 1;
    };
    const clean = coreSide();
    const noClass = coreSide((doc) => void delete doc.history);
    const freeOff = coreSide((doc) => offAt(doc, 'free'));
    const historyOff = coreSide((doc) => offAt(doc, 'k0'));
    if (clean.first !== null || clean.historySignOnly === 0) probes.push(`the −150° probe unplanted: ${clean.first ?? `${clean.historySignOnly} sign-only number(s)`}`);
    if (noClass.first === null) probes.push('with the HISTORY class taken away the −150° probe still read identical, so the class is not what holds it');
    if (freeOff.first === null) probes.push('a value off on the inactive bone no constraint writes read identical — the class reaches past the bones a constraint writes');
    if (historyOff.first !== null || historyOff.historyNumbers - historyOff.historySignOnly !== clean.historyNumbers - clean.historySignOnly + 1) probes.push(`a value off on a HISTORY bone read ${historyOff.first ?? `${historyOff.historyNumbers - historyOff.historySignOnly} value difference(s)`}, not one more value difference counted apart`);
    probes.push(
      ...floorProbes(
        [
          [sum.wrapped, 1, `${sum.wrapped} step(s) at or past the duration`],
          [seededResets, 1, `${seededResets} seeded rig(s) keying a physics reset on an animation the walk wraps`],
          [forgedNonFinite, WALK_FORGES.length, `${forgedNonFinite} forged walk(s) holding a non-finite value`],
          [historySign, 1, `${historySign} HISTORY number(s) differing only in the sign of zero on the inactive-bone probes`],
          [history - historySign, 1, `${history - historySign} HISTORY number(s) differing in value on the inactive-bone probes`],
        ],
        'so the walk was not held where it differs from the raw entry\'s',
      ),
    );
    const ok = probes.length === 0;
    say(
      'CO25_A10S_LOOPING_WALK_THROUGH_THE_CORE_POSES_EVERY_ROW_A_SEEDED_POPULATION_AND_EVERY_NON_FINITE_INJECTION_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(
        ok,
        probes.slice(0, 12),
        `${rows.length} built row(s) walked identical (${rows.filter((r) => r.verdict === 'IDENTICAL').length}), ${seededExact} of ${walkProbes.length} seeded rig(s) (durations ${WALK_DURATIONS.join(', ')} s; physics, ik and transform; ${seededResets} keying a physics reset on a walk that wraps) and ${forgedExact} of ${forged.length} forged gallery walk(s) (${WALK_FORGES.map(([label]) => label).join('; ')}) exact: ` +
          `${sum.poses} pose(s), ${sum.numbers} number(s) at tolerance 0, ${sum.wrapped} step(s) at or past the duration in ${sum.wrappedAnimations} animation(s), ${sum.nonFinite} pose(s) holding a non-finite value, kept in place on both sides; ` +
          `${inactiveRows.length} inactive-bone probe(s) identical with ${history} HISTORY number(s) counted apart (${historySign} only in the sign of zero, ${history - historySign} in value) on bones a transform constraint writes while the view leaves them inactive; ` +
          `the class taken away reads ${noClass.first === null ? 'identical' : 'DIFF'}, a value off on the inactive bone nothing writes ${freeOff.first === null ? 'identical' : 'DIFF'}, and one off on a HISTORY bone one more value counted apart`,
      ),
      'issue #1025, cut 4c-5a: A10 steps a LOOPING track past the duration and reads the value that is not finite — the two things the raw entry refuses on purpose — so the core walks it in its own entry, held to spine-core taking A10\'s own steps',
    );
    reportCorpusHole();
  }

  // --- CO26: each reading the looping walk rejected, planted in a copy, turns exactly the walks it reads red --
  {
    const probes: string[] = [];
    const read: string[] = [];
    // Every walk the plants run on: the seeded rigs, and the forged gallery walks — with what each reaches.
    const population = [
      ...walkProbes.map((p) => ({ where: `walk probe ${p.i}`, spine: p.spine, atlas: '', model: p.model, physics: p.physics, resets: p.resets, forged: false })),
      ...forged.map((f) => ({ where: `${f.row} with ${f.label}`, spine: f.spine, atlas: f.atlas, model: f.model, physics: readModel(f.model).constraints.some((c) => c.kind === 'physics'), resets: false, forged: true })),
    ];
    const clean = new Map(population.map((p) => [p.where, walkOf(p.spine, p.atlas, p.model, p.where)]));
    const plants: Array<[string, WalkPlant, (p: (typeof population)[number], c: WalkComparison) => boolean]> = [
      // The wrap a step late: the first step past each duration applied at the duration, as a holding track would.
      ['the wrap one step late', { time: (t, d, before) => (d > 0 && Math.floor(before / d) < Math.floor(t / d) ? d : loopedTime(t, d)) }, (_p, c) => c.wrapped > 0],
      // The physics clock moved by how far the animation time moved rather than by the step: the two differ at the wrap.
      ['the physics clock moved by the animation time', { clock: (_dt, moved) => moved }, (p) => p.physics],
      // A non-finite value swallowed as 0, the way a walk reading the raw entry's nulls as numbers would.
      ['a non-finite value swallowed as 0', { number: (v) => (Number.isFinite(v) ? v : 0) }, (_p, c) => c.nonFinite > 0],
      // No reset key fired across the wrap — the reading this cut's measurement rejected.
      ['no physics reset fired across the wrap', { wrapResets: false }, (p) => p.resets],
    ];
    for (const [label, plant, reads] of plants) {
      const red: string[] = [];
      const outside: string[] = [];
      for (const p of population) {
        const base = clean.get(p.where);
        if (base === undefined || typeof base === 'string') continue;
        const c = walkOf(p.spine, p.atlas, p.model, p.where, plant);
        if (typeof c === 'string' || c.first === null) continue;
        red.push(p.where);
        if (!reads(p, base)) outside.push(p.where);
      }
      if (red.length === 0) probes.push(`${label}: no walk turned red`);
      if (outside.length > 0) probes.push(`${label}: red on [${outside.slice(0, 4).join(', ')}], which do not read it`);
      read.push(`${label} → ${red.length} walk(s) red`);
    }
    // The non-finite plant reaches the forged walks and nothing else: every forged walk holding one turns red.
    const swallowed = population.filter((p) => p.forged).filter((p) => {
      const base = clean.get(p.where);
      if (base === undefined || typeof base === 'string' || base.nonFinite === 0) return false;
      const c = walkOf(p.spine, p.atlas, p.model, p.where, { number: (v) => (Number.isFinite(v) ? v : 0) });
      return typeof c !== 'string' && c.first === null;
    });
    if (swallowed.length > 0) probes.push(`a non-finite value swallowed left [${swallowed.map((p) => p.where).slice(0, 4).join(', ')}] green`);
    const ok = probes.length === 0;
    say(
      'CO26_EACH_READING_THE_LOOPING_WALK_REJECTED_PLANTED_IN_A_COPY_TURNS_ONLY_THE_WALKS_READING_IT_RED',
      ok,
      probeDetail(ok, probes, `over ${population.length} walk(s) — the seeded rigs and the forged gallery walks: ${read.join('; ')}; each red only where the walk reads what the plant changes (a wrap, a physics constraint, a non-finite value, a reset key on a wrapping walk), and every forged walk holding a non-finite value red under the swallowing plant`),
      'issue #1025, cut 4c-5a: a walk held equal on a population is a measurement only while a wrong walk is seen to differ on it — the wrap\'s time, the physics clock across the wrap, the reset keys the wrap fires and a value that is not finite are each one plant',
    );
  }
  return { walkProbes, forged, WALK_DURATIONS, ROOT_OF_MAX };
}

export type Walks = ReturnType<typeof checkWalks>;
