import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AnimationState,
  AnimationStateData,
  MeshAttachment,
  Physics,
  RegionAttachment,
  Skeleton,
  type SkeletonData,
} from '@esotericsoftware/spine-core';
import { fileAnimationOrder } from '../../../src/compile.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { modelRead as readModelDocument } from '../../../src/assertions/model/parse.ts';
import { modelBoneTimelines } from '../../../src/assertions/model/bone_timelines.ts';
import {
  loadOracleData,
  compareWalkDocuments,
  coreWalkDocument,
  spineWalkDocument,
  type WalkComparison,
} from '../../../tools/pose_oracle.ts';
import {
  CoreInputError,
  gridRound,
  readColour,
  readModel,
  viewColours,
  type CompiledDocument,
  underSkin,
  type CoreSlotRow,
} from '../../../src/core/index.ts';
import { regionCorners, worldVertices, type MeshArrays } from '../../../src/core/vertices.ts';
import { noSkinView } from '../../../src/render_core.ts';
import { inactiveHistoryProbe, walkBuilt, walkProbes as inactiveWalkProbes } from '../../../tools/core_gate.ts';
import { type TimelinePlant } from '../../../src/core/animation.ts';
import { eventsFired, type CoreEventRow } from '../../../src/core/events.ts';
import {
  poseRawAnimation,
  poseRawAnimationEach,
  type RawDrawn,
  type RawPose,
  loopedTime,
  type ScanPose,
  walkIn,
  type RawReset,
} from '../../../src/core/raw.ts';
import {
  poseLoopingWalk,
  poseWalkSetup,
  scanLoopingWalk,
  scanWalkSetup,
  type WalkPlant,
  type WalkPose,
} from '../../../src/core/walk.ts';
import { openTrack, type TrackOptions } from '../../../src/core/track.ts';
import { mixPropertyOrder, openTracks, type TracksPlant } from '../../../src/core/tracks.ts';
import { modelSteppedPoses } from '../../../src/assertions/model/stepped_poses.ts';
import { a10NoNanAfterStepping, STEP_FRAMES } from '../../../src/assertions/bodies/a10.ts';
import { type runCl } from './cl.ts';
import { type CoreContext } from './context.ts';

export function runCoTracks(
  { unit, built, say, examplesHole }: CoreContext,
  { clipPair }: ReturnType<typeof runCl>,
): void {

  unit('CO25+CO26', () => {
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
      if (examplesHole !== null) console.log(`          ⚠️ HOLE: ${examplesHole} — the walk was held on the gallery's rows, the seeded rigs and the forged walks alone`);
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
    // --- CO43: the scan's walk (A10's) hands the scan the numbers the public walk computes, on every document A10's controls walk --
    //
    // Issue #1179, the second part: `scanLoopingWalk` and `scanWalkSetup` are `poseLoopingWalk` and `poseWalkSetup` with another
    // assembler — the readings, rows and copies A10 does not read left out. Every number A10 scans (each bone's matrix and origin, each
    // slot row, each drawn attachment's vertices) and the time it reads a mode at must be the public walk's, bit for bit (`Object.is`, so
    // a NaN is itself and −0 is not 0), and a refusal must be the same sentence — on the built rows, the seeded rigs, the forged walks
    // holding a non-finite value and the clipping probe (a clip, a linked mesh, two deforms, a physics constraint).
    const scannedDiff = (pub: WalkPose, scan: ScanPose, at: string): string | null => {
      const num = (x: number | null, y: number | null): boolean => Object.is(x, y);
      if (!num(pub.animationTime, scan.animationTime)) return `${at}: the time ${scan.animationTime}, the public walk's ${pub.animationTime}`;
      if (pub.bones.length !== scan.bones.length) return `${at}: ${scan.bones.length} bone(s), the public walk's ${pub.bones.length}`;
      for (let k = 0; k < pub.bones.length; k++) {
        const p = pub.bones[k];
        const s = scan.bones[k];
        if (p.name !== s.name) return `${at}: bone ${k} is "${s.name}", the public walk's "${p.name}"`;
        for (const f of ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const) if (!num(p[f], s[f])) return `${at}: bone "${p.name}" ${f} ${s[f]}, the public walk's ${p[f]}`;
      }
      if (pub.slots.length !== scan.slots.length) return `${at}: ${scan.slots.length} slot row(s), the public walk's ${pub.slots.length}`;
      for (let k = 0; k < pub.slots.length; k++) {
        const p = pub.slots[k];
        const s = scan.slots[k];
        const pd = p[6];
        const sd = s[6];
        const same = p[0] === s[0] && [2, 3, 4, 5].every((i) => num(p[i] as number | null, s[i] as number | null)) && (pd === null ? sd === null : sd !== null && [0, 1, 2].every((i) => num(pd[i], sd[i])));
        if (!same) return `${at}: slot row ${JSON.stringify(s)}, the public walk's ${JSON.stringify(p)}`;
      }
      if (pub.drawn.length !== scan.drawn.length) return `${at}: ${scan.drawn.length} drawn attachment(s), the public walk's ${pub.drawn.length}`;
      for (let k = 0; k < pub.drawn.length; k++) {
        const p = pub.drawn[k];
        const s = scan.drawn[k];
        if (p.slot !== s.slot || p.attachment !== s.attachment || p.vertices.length !== s.vertices.length) return `${at}: drawn ${k} is ${s.slot}/${s.attachment} (${s.vertices.length}), the public walk's ${p.slot}/${p.attachment} (${p.vertices.length})`;
        const v = p.vertices.findIndex((x, i) => !num(x, s.vertices[i]));
        if (v >= 0) return `${at}: slot "${p.slot}" vertex number ${v} ${s.vertices[v]}, the public walk's ${p.vertices[v]}`;
      }
      return null;
    };
    /** Both walks of one document under A10's view, schedule and order, compared; a refusal is compared by its sentence. */
    const scanAgainstPublic = (modelText: string, where: string, census?: { poses: number; nonFinite: number }): string | null => {
      const view = noSkinView(readModel(modelText, where));
      const both = <T,>(f: () => T): { value: T } | { refused: string } => {
        try {
          return { value: f() };
        } catch (err) {
          if (err instanceof CoreInputError) return { refused: err.message };
          throw err;
        }
      };
      const pairs: Array<[string, () => WalkPose[], () => ScanPose[]]> = [['the setup pose', () => [poseWalkSetup(view)], () => [scanWalkSetup(view)]]];
      for (const name of fileAnimationOrder(view)) {
        const anim = view.animations.find((a) => a.name === name);
        if (anim === undefined) continue;
        const steps = new Array<number>(STEP_FRAMES).fill(Math.max(anim.timelines.duration, 1) / STEP_FRAMES);
        pairs.push([`animation "${name}"`, () => poseLoopingWalk(view, name, steps), () => scanLoopingWalk(view, name, steps)]);
      }
      for (const [label, pub, scan] of pairs) {
        const p = both(pub);
        const s = both(scan);
        if ('refused' in p || 'refused' in s) {
          const ps = 'refused' in p ? p.refused : 'walked';
          const ss = 'refused' in s ? s.refused : 'walked';
          if (ps !== ss) return `${where}, ${label}: the scan ${ss === 'walked' ? 'walked' : `refused "${ss}"`}, the public walk ${ps === 'walked' ? 'walked' : `refused "${ps}"`}`;
          continue;
        }
        if (p.value.length !== s.value.length) return `${where}, ${label}: ${s.value.length} pose(s), the public walk's ${p.value.length}`;
        for (let i = 0; i < p.value.length; i++) {
          const d = scannedDiff(p.value[i], s.value[i], `${where}, ${label} pose ${i}`);
          if (d !== null) return d;
          if (census !== undefined) {
            census.poses++;
            const pose = s.value[i];
            if (pose.bones.some((b) => ![b.a, b.b, b.c, b.d, b.worldX, b.worldY].every(Number.isFinite)) || pose.drawn.some((dr) => !dr.vertices.every(Number.isFinite))) census.nonFinite++;
          }
        }
      }
      return null;
    };
    const clipModels = [clipPair(true).model, clipPair(false).model];
    const scanPopulation: Array<{ where: string; model: string }> = [
      ...built.filter((b) => b.exits.every((e) => e === 0)).map((b) => ({ where: b.name, model: readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8') })),
      ...walkProbes.map((p) => ({ where: `walk probe ${p.i}`, model: p.model })),
      ...forged.map((f) => ({ where: `${f.row} with ${f.label}`, model: f.model })),
      ...clipModels.map((model, i) => ({ where: `the clipping probe${i === 0 ? ' with physics' : ''}`, model })),
    ];
    {
      const probes: string[] = [];
      const census = { poses: 0, nonFinite: 0 };
      const kinds = new Map<string, number>();
      const see = (kind: string): void => void kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      for (const { where, model } of scanPopulation) {
        const diff = scanAgainstPublic(model, where, census);
        if (diff !== null) probes.push(diff);
        const doc = readModel(model, where);
        for (const c of doc.constraints) see(c.kind);
        for (const skin of doc.skins) for (const slot of Object.values(skin.attachments)) for (const a of Object.values(slot)) if (a.geometry !== undefined) see(a.geometry.kind);
        if (doc.animations.some((a) => a.timelines.attachments.some((t) => t.deform !== null))) see('deform');
        if (doc.animations.some((a) => a.timelines.slots.length > 0)) see('slot timelines');
      }
      const count = (k: string): number => kinds.get(k) ?? 0;
      probes.push(
        ...floorProbes(
          [
            ...(['region', 'mesh', 'linkedmesh', 'clipping', 'deform', 'slot timelines', 'ik', 'transform', 'path', 'physics', 'slider'] as const).map((k): [number, number, string] => [count(k), 1, `${count(k)} document(s) or record(s) of kind ${k}`]),
            [census.nonFinite, 1, `${census.nonFinite} pose(s) holding a non-finite number`],
          ],
          'so the scan was not held where it reads that kind',
        ),
      );
      const ok = probes.length === 0;
      say(
        'CO43_THE_SCANS_WALK_HANDS_A10_THE_NUMBERS_THE_PUBLIC_WALK_COMPUTES_ON_EVERY_DOCUMENT_A10S_CONTROLS_WALK',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${scanPopulation.length} document(s) — the built rows, ${walkProbes.length} seeded rig(s), ${forged.length} forged walk(s) and the clipping probe twice — walked by both entries on A10's schedule: ` +
            `${census.poses} pose(s) equal in every number A10 scans (bit for bit), ${census.nonFinite} of them holding a non-finite one, every refusal the same sentence; kinds walked: ${[...kinds].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, n]) => `${k} ${n}`).join(', ')}`,
        ),
        'issue #1179, the second part: A10 reads its poses off a narrow assembler of the one walk; a narrow path is worth having only while it hands the scan what the public walk computes, which only a comparison over every kind the scan reads can show',
      );
    }

    // --- CO44: what the scan leaves out moves no number it scans, and what it keeps turns A10 red by A10's own sentence --
    //
    // Skipped: a mesh's UVs and triangles and an attachment's colour are read by the public walk's drawn rows and by nothing the
    // scan reads, so rewriting them in the document moves the public walk and leaves every scan pose byte for byte as it was.
    // Kept: the comparison itself is seen to fail with one scanned number taken from a reading the scan does not form (a bone's
    // rotationX in place of its a), and the forged walks that hold a non-finite bone or vertex turn the model side's A10 red with
    // its own sentence, read through the scan.
    {
      const probes: string[] = [];
      const read: string[] = [];
      const spell = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? `#${String(v)}` : v));
      const scanSpelled = (modelText: string, where: string): string => {
        const view = noSkinView(readModel(modelText, where));
        return spell([scanWalkSetup(view), ...fileAnimationOrder(view).map((name) => scanLoopingWalk(view, name, new Array<number>(12).fill(0.1)))]);
      };
      const publicSpelled = (modelText: string, where: string): string => {
        const view = noSkinView(readModel(modelText, where));
        return spell([poseWalkSetup(view), ...fileAnimationOrder(view).map((name) => poseLoopingWalk(view, name, new Array<number>(12).fill(0.1)))]);
      };
      type ModelJson = { skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }> };
      const rewrite = (modelText: string, edit: (record: Record<string, unknown>) => boolean): { text: string; edited: number } => {
        const json = JSON.parse(modelText) as ModelJson;
        let edited = 0;
        for (const skin of json.skins) for (const slot of Object.values(skin.attachments)) for (const record of Object.values(slot)) if (edit(record)) edited++;
        return { text: JSON.stringify(json), edited };
      };
      const skipped: Array<[string, (record: Record<string, unknown>) => boolean]> = [
        ['every mesh\'s UVs mirrored and every triangle turned', (r) => {
          if (r.kind !== 'mesh' || !Array.isArray(r.uvs) || !Array.isArray(r.triangles)) return false;
          r.uvs = (r.uvs as number[]).map((u) => 1 - u);
          const t = r.triangles as number[];
          r.triangles = t.map((_v, i) => t[i - (i % 3) + ((i + 1) % 3)]);
          return true;
        }],
        ['every region\'s and mesh\'s colour set', (r) => {
          if (r.kind !== 'region' && r.kind !== 'mesh' && r.kind !== 'linkedmesh') return false;
          r.color = '336699cc';
          return true;
        }],
      ];
      const subjects = [...clipModels.map((model, i) => ({ where: `the clipping probe${i === 0 ? ' with physics' : ''}`, model })), ...scanPopulation.filter((p) => p.where.startsWith('gallery/'))];
      for (const [label, edit] of skipped) {
        let moved = 0;
        let edited = 0;
        for (const { where, model } of subjects) {
          const planted = rewrite(model, edit);
          if (planted.edited === 0) continue;
          edited += planted.edited;
          if (publicSpelled(planted.text, where) !== publicSpelled(model, where)) moved++;
          if (scanSpelled(planted.text, where) !== scanSpelled(model, where)) probes.push(`${label} on ${where}: the scan's poses moved`);
        }
        if (moved === 0) probes.push(`${label}: no public walk moved, so the plant reaches nothing either walk carries`);
        read.push(`${label} (${edited} record(s)): ${moved} public walk(s) moved, the scan's unmoved`);
      }
      // The comparison seen failing: one scanned number taken from a reading the scan does not form.
      {
        const view = noSkinView(readModel(clipModels[0], 'the clipping probe'));
        const pub = poseWalkSetup(view);
        const scan = scanWalkSetup(view);
        const k = pub.bones.findIndex((b) => !Object.is(b.a, b.rotationX));
        if (k < 0) probes.push('no bone of the clipping probe reads a rotationX unlike its a, so the plant changes nothing');
        else {
          const planted: ScanPose = { ...scan, bones: scan.bones.map((b, i) => (i === k ? { ...b, a: pub.bones[i].rotationX } : b)) };
          if (scannedDiff(pub, planted, 'planted') === null) probes.push('a scan reading rotationX in place of a compared equal');
          if (scannedDiff(pub, scan, 'unplanted') !== null) probes.push('the unplanted setup pose compared unequal');
          read.push(`a scan reading bone "${pub.bones[k].name}"'s rotationX for its a: compared unequal`);
        }
      }
      // What the scan keeps, through the model side's A10: each forged walk holding a non-finite number fails with A10's own sentence.
      let reddened = 0;
      for (const f of forged) {
        const fails: string[] = [];
        const verdicts = { fail: (_code: string, detail: string) => void fails.push(detail), skip: () => {}, stats: {} };
        const modelRead = readModelDocument(verdicts, f.model);
        if (modelRead === null) {
          probes.push(`${f.row} with ${f.label}: the model side did not read the forged document`);
          continue;
        }
        a10NoNanAfterStepping(verdicts, modelBoneTimelines(modelRead), modelSteppedPoses(modelRead));
        const sentence = fails.find((d) => / has (a|b|c|d|worldX|worldY) \S+; a world transform is finite$/.test(d) || / vertex \d+ has [xy] \S+; a posed vertex is finite$/.test(d));
        if (sentence !== undefined) reddened++;
        else if (f.label.includes('past the largest double')) probes.push(`${f.row} with ${f.label}: A10 read ${fails.length === 0 ? 'nothing' : JSON.stringify(fails[0]).slice(0, 160)}, not its non-finite sentence`);
      }
      if (reddened === 0) probes.push('no forged walk turned the model side\'s A10 red through the scan');
      read.push(`${reddened} of ${forged.length} forged walk(s) red by A10's own sentence through the scan`);
      const ok = probes.length === 0;
      say(
        'CO44_WHAT_THE_SCAN_LEAVES_OUT_MOVES_NO_NUMBER_IT_SCANS_AND_WHAT_IT_KEEPS_TURNS_A10_RED_BY_ITS_OWN_SENTENCE',
        ok,
        probeDetail(ok, probes.slice(0, 12), read.join('; ')),
        'issue #1179, the second part: a narrow path is safe only where what it leaves out feeds nothing it keeps — shown by planting the left-out inputs and reading the scan unmoved — and where what it keeps still reaches the verdict',
      );
    }

    // --- CO45: the scan hands A10 the pose's own vertex arrays, and a frame kept past its step still reads its own pose --
    //
    // Issue #1179, the second part: the scan no longer copies a drawn row's vertices (`scanDrawn`), so A10 — which collects an
    // animation's frames before it scans any — reads arrays the walk made. That is sound only while every pose's arrays are its own:
    // `poseGeometry` hands each row the poser's new array per attachment per pose, or a rounded copy of it (`roundedRow`, issue #1530;
    // `CO59` plants the poser). Live: every array of a whole walk is a
    // distinct object, and the frames, kept to the walk's end, read the public walk's numbers. Planted: a poser handing every pose
    // one buffer per slot (`ScanPlant`) is read red on every walk whose vertices move, by the comparison CO43 runs.
    {
      const probes: string[] = [];
      const steps = new Array<number>(12).fill(0.1);
      let walks = 0;
      let moving = 0;
      let arrays = 0;
      let liveShared = 0;
      let plantedRed = 0;
      let plantedMissed = 0;
      const subjects = [...clipModels.map((model, i) => ({ where: `the clipping probe${i === 0 ? ' with physics' : ''}`, model })), ...scanPopulation.filter((p) => p.where.startsWith('gallery/'))];
      for (const { where, model } of subjects) {
        const view = noSkinView(readModel(model, where));
        for (const name of fileAnimationOrder(view)) {
          const pub = poseLoopingWalk(view, name, steps);
          const live = scanLoopingWalk(view, name, steps);
          const buffers = new Map<string, number[]>();
          const planted = scanLoopingWalk(view, name, steps, {
            vertices: (v, slot) => {
              const b = buffers.get(slot) ?? [];
              b.length = 0;
              b.push(...v);
              buffers.set(slot, b);
              return b;
            },
          });
          walks++;
          const seen = new Set<number[]>();
          for (const pose of live) {
            for (const d of pose.drawn) {
              arrays++;
              if (seen.has(d.vertices)) liveShared++;
              seen.add(d.vertices);
            }
          }
          const liveDiff = live.map((p, i) => scannedDiff(pub[i], p, `${where} "${name}" pose ${i}`)).find((d) => d !== null);
          if (liveDiff !== undefined) probes.push(`kept to the walk's end, the scan read ${liveDiff}`);
          const moves = pub.some((p, i) => i > 0 && JSON.stringify(p.drawn.map((d) => d.vertices)) !== JSON.stringify(pub[0].drawn.map((d) => d.vertices)));
          if (!moves) continue;
          moving++;
          if (planted.some((p, i) => scannedDiff(pub[i], p, 'planted') !== null)) plantedRed++;
          else plantedMissed++;
        }
      }
      if (liveShared > 0) probes.push(`${liveShared} of ${arrays} vertex array(s) the live scan handed on were handed on by an earlier drawn row too`);
      if (plantedMissed > 0) probes.push(`a poser reusing one buffer per slot read green on ${plantedMissed} walk(s) whose vertices move`);
      probes.push(...floorProbes([[moving, 1, `${moving} walk(s) whose vertices move`], [plantedRed, 1, `${plantedRed} planted walk(s) read red`]], 'so the plant was not seen to fail'));
      const ok = probes.length === 0;
      say(
        'CO45_THE_SCAN_HANDS_A10_EACH_POSES_OWN_VERTEX_ARRAYS_AND_A_POSER_REUSING_ONE_BUFFER_IS_READ_RED',
        ok,
        probeDetail(ok, probes, `${walks} walk(s) of the clipping probe and the gallery rows, each kept whole before it is read: ${arrays} vertex array(s) handed on, ${liveShared} of them shared with another row, every frame the public walk's numbers; a poser reusing one buffer per slot read red on ${plantedRed} of the ${moving} walk(s) whose vertices move`),
        'issue #1179, the second part: without its copy the scan hands A10 arrays the walk made, which A10 keeps until the animation is walked; that holds only while each pose\'s arrays are its own',
      );
    }

    // The subjects of CO59 and CO60: the clipping probe both ways and the gallery rows as built — not `scanPopulation`'s forged
    // documents, whose non-finite numbers the raw entry refuses by name (CO49 holds that refusal).
    const drawnSubjects = [
      ...clipModels.map((model, i) => ({ where: `the clipping probe${i === 0 ? ' with physics' : ''}`, model })),
      ...built.filter((b) => b.name.startsWith('gallery/') && b.exits.every((e) => e === 0)).map((b) => ({ where: b.name, model: readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8') })),
    ];

    // --- CO59: a frame a consumer keeps still reads its own pose after the poses after it (issue #1530) --
    //
    // The raw entry no longer maps a drawn row's vertices, a clip polygon or a clipped row into a second array (`numbersOf` in
    // `src/core/raw.ts`), and `poseGeometry` hands a row the poser's own array wherever rounding moves no number (`roundedRow` in
    // `src/core/vertices.ts`). A player keeps frame N to draw while N+1 is posed, so that is sound only while no pose writes into an
    // array an earlier pose handed out. Live: each walk's and each live track's frames are copied as they are posed, kept to the
    // walk's end, and read against their copies. Planted: a region poser and a vertex poser that keep one buffer per attachment and
    // write every pose into it — the shape of a reused output buffer — are read red, each walk by `raisedBy` on its own name.
    {
      const probes: string[] = [];
      const steps = new Array<number>(12).fill(0.1);
      const arraysOf = (p: RawPose): number[][] => [...p.drawn.map((d) => d.vertices), ...p.clips.map((c) => c[3]), ...p.clipped.flatMap((c) => [c[3], c[4]])];
      const copyOf = (p: RawPose): number[][] => arraysOf(p).map((a) => [...a]);
      /** Each kept frame against the copy taken when it was posed: the first number that moved, per frame, named. */
      const keptFaults = (label: string, poses: readonly RawPose[], copies: readonly number[][][]): string[] => {
        const faults: string[] = [];
        poses.forEach((pose, i) => {
          const now = arraysOf(pose);
          const then = copies[i];
          for (let k = 0; k < then.length; k++) {
            const j = then[k].findIndex((v, n) => !Object.is(v, now[k]?.[n]));
            if (j >= 0 || now[k]?.length !== then[k].length) {
              faults.push(`${label} frame ${i} array ${k}: number ${j} reads ${now[k]?.[j]} where it was posed as ${then[k][j]}`);
              break;
            }
          }
        });
        return faults;
      };
      /** Every way a consumer is handed a series of poses — the batch walk (`poseRawAnimationEach`) and a held and a looping live track — each kept to its end. */
      const keptWalks = (view: CompiledDocument, label: string, name: string, plant: TimelinePlant): { faults: string[]; frames: number; moves: boolean } => {
        const faults: string[] = [];
        let frames = 0;
        let moves = false;
        const read = (how: string, poses: RawPose[], copies: number[][][]): void => {
          frames += poses.length;
          moves ||= copies.some((c) => JSON.stringify(c) !== JSON.stringify(copies[0]));
          faults.push(...keptFaults(`${label} "${name}" ${how}`, poses, copies));
        };
        const walked: RawPose[] = [];
        const walkedCopies: number[][][] = [];
        poseRawAnimationEach(view, name, steps, plant, 'animation', (pose) => {
          walked.push(pose);
          walkedCopies.push(copyOf(pose));
        });
        read('walk', walked, walkedCopies);
        for (const loop of [false, true]) {
          const track = openTrack(view, name, { loop, reset: 'animation' }, plant);
          const poses = [track.first];
          const copies = [copyOf(track.first)];
          for (const dt of steps) {
            const pose = track.step(dt);
            poses.push(pose);
            copies.push(copyOf(pose));
          }
          read(loop ? 'looping track' : 'held track', poses, copies);
        }
        return { faults, frames, moves };
      };
      let walks = 0;
      let frames = 0;
      let moving = 0;
      let plantedRed = 0;
      for (const { where, model } of drawnSubjects) {
        const view = noSkinView(readModel(model, where));
        for (const name of fileAnimationOrder(view)) {
          walks++;
          const live = keptWalks(view, where, name, {});
          frames += live.frames;
          probes.push(...live.faults);
          if (!live.moves) continue;
          moving++;
          // The plant: one buffer per attachment — keyed on the atlas rectangle a region is posed over and the vertex array a mesh is
          // posed from, both the document's — written by every pose, so each pose hands out the array the pose before it handed out.
          const buffers = new Map<object, number[]>();
          const reuse = (key: object, fresh: number[]): number[] => {
            const kept = buffers.get(key) ?? [];
            kept.length = 0;
            kept.push(...fresh);
            buffers.set(key, kept);
            return kept;
          };
          const planted = keptWalks(view, where, name, {
            region: (region, bone) => reuse(region.atlas, regionCorners(region, bone)),
            vertices: (vertices, bone, world, coords) => reuse(vertices, worldVertices(vertices, bone, world, coords)),
          });
          const raised = raisedBy(planted.faults, { was: live.faults, at: `${where} "${name}" ` });
          if (raised.length === 0) probes.push(`${where} "${name}": a poser writing every pose into one buffer per attachment was not caught — every kept frame read its copy`);
          else plantedRed++;
        }
      }
      probes.push(...floorProbes([[frames, 1, `${frames} frame(s) kept`], [moving, 1, `${moving} walk(s) whose arrays move`], [plantedRed, 1, `${plantedRed} planted walk(s) read red`]], 'so a frame overwritten by a later pose was not seen to fail'));
      const ok = probes.length === 0;
      say(
        'CO59_A_FRAME_KEPT_PAST_THE_POSES_AFTER_IT_READS_ITS_OWN_POSE_AND_A_POSER_REUSING_ONE_BUFFER_IS_READ_RED',
        ok,
        probeDetail(ok, probes.slice(0, 12), `${walks} animation(s) of the clipping probe and the gallery rows, each walked, held and looped and kept whole: ${frames} frame(s) read against the copy taken when each was posed, every number unmoved; a poser writing every pose into one buffer per attachment read red on ${plantedRed} of the ${moving} walk(s) whose arrays move`),
        'issue #1530: the raw entry hands a frame the arrays its pose built rather than a copy of them, and a player keeps frame N while N+1 is posed; that holds only while no pose writes into an array an earlier pose handed out',
      );
    }

    // --- CO60: a drawn attachment's UVs and triangles are one frozen array per document view, the same on every pose (issue #1530) --
    //
    // The raw entry used to spread a drawn attachment's UVs and triangles into new arrays on every pose. It now hands out
    // `REGION_UVS`/`REGION_TRIANGLES` for a region and `meshArraysOf`'s copy for a mesh — frozen, and the same object on every pose of
    // the document view — while the document's own arrays stay its reader's: not frozen, never handed out. Live: across a held
    // track's poses, every drawn row's UVs and triangles are frozen, the document's are not, and one slot drawing one attachment
    // hands out the same two arrays on every pose. Planted, each read red by `raisedBy` at its own fault's name: a cache that keeps
    // one copy per mesh unfrozen, and the old copy per pose.
    {
      const steps = new Array<number>(6).fill(0.1);
      const census = { rows: 0, meshes: 0, regions: 0, repeats: 0 };
      const sharedFaults = (plant: TimelinePlant, count: boolean): string[] => {
        const faults: string[] = [];
        for (const { where, model } of drawnSubjects) {
          const view = noSkinView(readModel(model, where));
          for (const skin of view.skins) {
            for (const [slot, records] of Object.entries(skin.attachments)) {
              for (const [placeholder, record] of Object.entries(records)) {
                const g = record.geometry;
                if (g?.kind === 'mesh' && (Object.isFrozen(g.uvs) || Object.isFrozen(g.triangles))) faults.push(`document: ${where} skin "${skin.name}" slot "${slot}" "${placeholder}": the document's own arrays were frozen`);
              }
            }
          }
          for (const name of fileAnimationOrder(view)) {
            const track = openTrack(view, name, { loop: true, reset: 'animation' }, plant);
            const first = new Map<string, { uvs: readonly number[]; triangles: readonly number[] }>();
            for (const pose of [track.first, ...steps.map((dt) => track.step(dt))]) {
              for (const d of pose.drawn) {
                const at = `${where} "${name}" slot "${d.slot}" "${d.attachment}"`;
                if (count) {
                  census.rows++;
                  if (d.kind === 'mesh') census.meshes++;
                  else census.regions++;
                }
                if (!Object.isFrozen(d.uvs) || !Object.isFrozen(d.triangles)) faults.push(`frozen: ${at}: its ${Object.isFrozen(d.uvs) ? 'triangles' : 'uvs'} can be written`);
                const key = `${d.slot}\u0000${d.attachment}`;
                const seen = first.get(key);
                if (seen === undefined) first.set(key, { uvs: d.uvs, triangles: d.triangles });
                else {
                  if (count) census.repeats++;
                  if (seen.uvs !== d.uvs || seen.triangles !== d.triangles) faults.push(`identity: ${at}: a later pose handed out other ${seen.uvs !== d.uvs ? 'uvs' : 'triangles'} than its first`);
                }
              }
            }
          }
        }
        return faults;
      };
      const live = sharedFaults({}, true);
      const probes: string[] = [...firstFew(live, 'shared-array fault(s)')];
      const unfrozenCache = new WeakMap<object, MeshArrays>();
      const unfrozen = sharedFaults({
        meshArrays: (mesh) => {
          const kept = unfrozenCache.get(mesh) ?? { uvs: [...mesh.uvs], triangles: [...mesh.triangles] };
          unfrozenCache.set(mesh, kept);
          return kept;
        },
      }, false);
      const copied = sharedFaults({ meshArrays: (mesh) => ({ uvs: [...mesh.uvs], triangles: [...mesh.triangles] }) }, false);
      const unfrozenRaised = raisedBy(unfrozen, { was: live, at: 'frozen: ' });
      const copiedRaised = raisedBy(copied, { was: live, at: 'identity: ' });
      if (unfrozenRaised.length === 0) probes.push('a mesh cache handing out one unfrozen copy per mesh was not caught');
      if (copiedRaised.length === 0) probes.push('a copy of the mesh arrays per pose, the reading before issue #1530, was not caught');
      probes.push(...floorProbes([[census.meshes, 1, `${census.meshes} drawn mesh row(s)`], [census.regions, 1, `${census.regions} drawn region row(s)`], [census.repeats, 1, `${census.repeats} row(s) drawn again by a later pose`]], 'so a kind of drawn row was not held'));
      const ok = probes.length === 0;
      say(
        'CO60_A_DRAWN_ATTACHMENTS_UVS_AND_TRIANGLES_ARE_ONE_FROZEN_ARRAY_PER_DOCUMENT_VIEW_AND_A_COPY_OR_AN_UNFROZEN_CACHE_IS_READ_RED',
        ok,
        probeDetail(ok, probes, `${census.rows} drawn row(s) of the clipping probe and the gallery rows — ${census.meshes} mesh, ${census.regions} region — every one's UVs and triangles frozen, the document's own arrays not, and the same two arrays on each of the ${census.repeats} row(s) a later pose drew again; an unfrozen cache read red on ${unfrozenRaised.length} row(s), a copy per pose on ${copiedRaised.length}`),
        'issue #1530: the raw entry stopped copying a drawn attachment\'s UVs and triangles on every pose; handing one array out to every frame is sound only while no frame can write it, and it is worth something only while it is the same array on every pose',
      );
    }

    // --- CO63: a stated colour is read once per document view, and every pose's drawn colours are still that pose's own --
    //
    // The slot rows and the drawn rows parsed every stated colour's hex on every pose; they now read it through `viewColours`, once per
    // view and spelling, and the tuple it keeps is shared by every pose — so it is sound only while no pose hands it out. Live: the
    // clipping probe and the gallery rows, every drawn record respelled by its slot (eight digits and six, so both alpha readings), each
    // animation walked on a looping track; every drawn row's colour is `readColour` of its spelling channel for channel (`Object.is`),
    // no two rows of any kept pose share a colour array, the consumer writes NaN into each kept pose's colours before the next pose,
    // and a record respelled in place between two poses reads its new spelling. Planted: the view's kept tuple handed out in place of
    // the pose's copy — what the drawn rows would hand out without it — written by the consumer, read red at the next pose's value.
    {
      const probes: string[] = [];
      const SPELLINGS = ['ff8040c0', '336699', 'c0c0c0ff'];
      const DRAWN_KINDS = new Set(['region', 'mesh', 'linkedmesh']);
      const steps = new Array<number>(6).fill(0.1);
      const census = { walks: 0, rows: 0, written: 0, respelled: 0 };
      /** Every drawn record of the view respelled by its slot's index; the spelling each slot reads, by slot name. */
      const respell = (view: CompiledDocument, shift: number): Map<string, string> => {
        const by = new Map<string, string>();
        view.slots.forEach((slot, k) => by.set(slot.name, SPELLINGS[(k + shift) % SPELLINGS.length]));
        for (const skin of view.skins) for (const [slot, records] of Object.entries(skin.attachments)) for (const record of Object.values(records)) if (DRAWN_KINDS.has(record.kind)) record.color = by.get(slot);
        return by;
      };
      /** One walk's faults: each pose's drawn colours against their spelling, then written as a consumer keeping the frame writes the array `handed` gives it; then a respelling in place and one more pose. */
      const walkFaults = (where: string, model: string, name: string, handed: (view: CompiledDocument, row: RawDrawn, spelling: string) => number[], count: boolean): string[] => {
        const faults: string[] = [];
        const view = noSkinView(readModel(model, where));
        const spelled = respell(view, 0);
        const track = openTrack(view, name, { loop: true, reset: 'animation' }, {});
        const seen = new Set<object>();
        const at = `${where} "${name}"`;
        const valueFault = (d: RawDrawn, spelling: string, label: string): string | null => {
          const want = readColour(spelling);
          const k = want.findIndex((v, c) => !Object.is(v, d.colour[c]));
          return k < 0 ? null : `${label}: ${at} slot "${d.slot}": channel ${k} reads ${d.colour[k]}, the spelling "${spelling}" reads ${want[k]}`;
        };
        const take = (pose: RawPose, i: number): void => {
          for (const d of pose.drawn) {
            const s = spelled.get(d.slot);
            if (s === undefined) continue;
            if (count) census.rows++;
            const fault = valueFault(d, s, `value: pose ${i}`);
            if (fault !== null) faults.push(fault);
            if (seen.has(d.colour)) faults.push(`shared: ${at} pose ${i} slot "${d.slot}": its colour array is one an earlier row was handed`);
            seen.add(d.colour);
          }
          // The consumer keeps the frame and writes into what it was handed, before the next pose.
          for (const d of pose.drawn) {
            const s = spelled.get(d.slot);
            if (s === undefined) continue;
            handed(view, d, s).fill(Number.NaN);
            if (count) census.written++;
          }
        };
        take(track.first, 0);
        steps.forEach((dt, i) => take(track.step(dt), i + 1));
        // Respelled in place: every drawn record given its neighbour slot's spelling, which the view has already read once.
        const respelled = respell(view, 1);
        for (const d of track.step(0.1).drawn) {
          const s = respelled.get(d.slot);
          if (s === undefined) continue;
          if (count) census.respelled++;
          const fault = valueFault(d, s, 'respell: the pose after');
          if (fault !== null) faults.push(fault);
        }
        if (count) census.walks++;
        return faults;
      };
      const ownColour = (_view: CompiledDocument, row: RawDrawn): number[] => row.colour;
      const keptTuple = (view: CompiledDocument, _row: RawDrawn, spelling: string): number[] => viewColours(view)(spelling) as unknown as number[];
      let moving = 0;
      let plantedRed = 0;
      for (const { where, model } of drawnSubjects) {
        for (const name of fileAnimationOrder(noSkinView(readModel(model, where)))) {
          const live = walkFaults(where, model, name, ownColour, true);
          probes.push(...live);
          moving++;
          const raised = raisedBy(walkFaults(where, model, name, keptTuple, false), { was: live, at: 'value: ' });
          if (raised.length > 0) plantedRed++;
          else probes.push(`${where} "${name}": the view's kept colour handed out and written by the consumer was not caught`);
        }
      }
      probes.push(...floorProbes([[census.rows, 1, `${census.rows} drawn row(s) read against their spelling`], [census.written, 1, `${census.written} kept colour(s) written`], [census.respelled, 1, `${census.respelled} row(s) read after a respelling`], [plantedRed, 1, `${plantedRed} planted walk(s) read red`]], 'so a shared colour was not seen to fail'));
      const ok = probes.length === 0;
      say(
        'CO63_A_STATED_COLOUR_IS_READ_ONCE_PER_VIEW_AND_EVERY_POSES_DRAWN_COLOURS_ARE_ITS_OWN_AND_A_HANDED_OUT_KEPT_TUPLE_IS_READ_RED',
        ok,
        probeDetail(ok, firstFew(probes, 'colour fault(s)'), `${census.walks} looping walk(s) of the clipping probe and the gallery rows, every drawn record respelled: ${census.rows} drawn row(s) equal to readColour of their spelling channel for channel, no colour array shared, ${census.written} kept colour(s) written NaN by the consumer without moving a later pose, ${census.respelled} row(s) reading their new spelling after a respelling in place; the view's kept tuple handed out in place of the pose's copy read red on ${plantedRed} of ${moving} walk(s)`),
        'a stated colour is parsed once per document view and spelling and shared by every pose; that is sound only while each pose copies its channels out of the shared tuple, and right only while the cache is keyed on the spelling the record states now',
      );
    }

    // ===========================================================================
    // The live track (issue #1276, `src/core/track.ts`): the raw entry's walk opened and stepped one `dt` at a time, as a player's frame
    // loop steps it. CO46 holds it to the batch walks bit for bit; CO47 holds what a looping one fires across the wrap to spine-core's
    // AnimationState listener; CO48 holds its clipped rows to the raw entry's; CO49 its refusals; CO50 the player's adjustment of the bone
    // locals (issue #1336) to spine-core's Bone.pose written between AnimationState.apply and updateWorldTransform.
    // ===========================================================================
    /** Every number by its exact double (`String` round-trips a double, `-0` apart from `0`), so two poses compare bit for bit. */
    const exactly = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v));
    /** A live track's poses over `steps`: pose 0 when it is opened, then one per step. */
    const liveWalk = (doc: CompiledDocument, name: string, steps: readonly number[], options: TrackOptions, plant: TimelinePlant = {}): RawPose[] => {
      const track = openTrack(doc, name, options, plant);
      return [track.first, ...steps.map((dt) => track.step(dt))];
    };
    /** A live looping pose narrowed to what A10's walk carries; a slot channel the live track writes `null` (not finite) read as NaN, as A10's walk keeps it. */
    const narrowedLive = (p: RawPose): WalkPose => ({
      trackTime: p.trackTime, animationTime: p.animationTime, bones: p.bones,
      slots: p.slots.map((r): CoreSlotRow => [r[0], r[1], r[2] ?? Number.NaN, r[3] ?? Number.NaN, r[4] ?? Number.NaN, r[5] ?? Number.NaN, r[6] === null ? null : [r[6][0] ?? Number.NaN, r[6][1] ?? Number.NaN, r[6][2] ?? Number.NaN], r[7], r[8]]),
      drawOrder: p.drawOrder, drawn: p.drawn,
    });
    const builtGreen = built.filter((b) => b.exits.every((e) => e === 0));

    // --- CO46: the live track, stepped one dt at a time, poses what the batch walks pose — bit for bit --
    //
    // Held (`loop: false`): pose for pose `poseRawAnimation`'s, every field — at 12 fps from the animation's reset, at 12 fps from the
    // setup's, three times the frames (the hold past the duration walked), and the two one-step jumps CR03 takes. Looped (`loop: true`,
    // reset at the setup): `poseLoopingWalk`'s on A10's own schedule, narrowed to what that walk carries. Planted: the carry dropped — every
    // pose a fresh track jumped to the running sum (seeking by teleport, which the card leaves to the player because a physics rig has
    // history) — read red on the rows whose physics moves.
    {
      const probes: string[] = [];
      const tally = { rows: 0, animations: 0, heldWalks: 0, heldPoses: 0, loopedWalks: 0, loopedPoses: 0, wrapped: 0, teleportRed: 0, teleportWalks: 0 };
      for (const b of builtGreen) {
        tally.rows++;
        const model = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name);
        const doc = underSkin(model, 'default');
        for (const anim of doc.animations) {
          tally.animations++;
          const d = anim.timelines.duration;
          const n = Math.round(d * 12);
          const lists: Array<[string, number[], RawReset]> = [
            ['12 fps', new Array<number>(n).fill(1 / 12), 'animation'],
            ['12 fps from the setup', new Array<number>(n).fill(1 / 12), 'setup'],
            ['12 fps held past the duration', new Array<number>(3 * n + 2).fill(1 / 12), 'animation'],
            ...[d * 0.37, d + 0.25].flatMap((time) => (['animation', 'setup'] as const).map((reset): [string, number[], RawReset] => [`one step of ${time}`, [time], reset])),
          ];
          for (const [label, steps, reset] of lists) {
            // Pose for pose as the batch walk hands them over (`poseRawAnimationEach`), so neither walk is held whole.
            const track = openTrack(doc, anim.name, { loop: false, reset });
            let off = -1;
            poseRawAnimationEach(doc, anim.name, steps, {}, reset, (want, i) => {
              const got = i === 0 ? track.first : track.step(steps[i - 1]);
              tally.heldPoses++;
              if (off < 0 && exactly(want) !== exactly(got)) off = i;
            });
            tally.heldWalks++;
            if (off >= 0) probes.push(`${b.name} "${anim.name}" ${label}: pose ${off} differs from poseRawAnimation's`);
          }
          // The planted reading: no carry — each pose a fresh track opened and jumped to the running sum in one step.
          let sum = 0;
          let teleportOff = false;
          poseRawAnimationEach(doc, anim.name, new Array<number>(n).fill(1 / 12), {}, 'animation', (want, i) => {
            if (i === 0) return;
            sum += 1 / 12;
            if (!teleportOff && exactly(want.bones) !== exactly(liveWalk(doc, anim.name, [sum], { loop: false, reset: 'animation' })[1].bones)) teleportOff = true;
          });
          tally.teleportWalks++;
          if (teleportOff) tally.teleportRed++;
        }
        const view = noSkinView(model);
        for (const anim of view.animations) {
          const steps = new Array<number>(STEP_FRAMES).fill(Math.max(anim.timelines.duration, 1) / STEP_FRAMES);
          const want = poseLoopingWalk(view, anim.name, steps);
          const got = liveWalk(view, anim.name, steps, { loop: true, reset: 'setup' });
          tally.loopedWalks++;
          tally.loopedPoses += got.length;
          tally.wrapped += got.filter((p, i) => i > 1 && p.animationTime < got[i - 1].animationTime).length;
          const off = want.findIndex((p, i) => got[i] === undefined || exactly(p) !== exactly(narrowedLive(got[i])));
          if (off >= 0 || got.length !== want.length) probes.push(`${b.name} "${anim.name}" looped: pose ${off} differs from poseLoopingWalk's narrowed (${got.length} of ${want.length} pose(s))`);
        }
      }
      probes.push(
        ...floorProbes(
          [
            [tally.heldPoses, 1, `${tally.heldPoses} held pose(s)`],
            [tally.wrapped, 1, `${tally.wrapped} looped step(s) across the wrap`],
            [tally.teleportRed, 1, `${tally.teleportRed} walk(s) red with the carry dropped`],
          ],
          'so the live track was not held where it steps',
        ),
      );
      const ok = probes.length === 0;
      say(
        'CO46_THE_LIVE_TRACK_STEPPED_ONE_DT_AT_A_TIME_POSES_THE_BATCH_WALKS_BIT_FOR_BIT_AND_WITHOUT_ITS_CARRY_IS_RED',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${tally.rows} built row(s), ${tally.animations} animation(s): held, ${tally.heldWalks} walk(s) — 12 fps from the animation's reset and from the setup's, three times the frames, and two one-step jumps under each reset — ${tally.heldPoses} pose(s) equal to poseRawAnimation's in every field, bit for bit; ` +
            `looped, ${tally.loopedWalks} walk(s) on A10's schedule, ${tally.loopedPoses} pose(s) equal to poseLoopingWalk's narrowed, ${tally.wrapped} step(s) across the wrap among them; with the carry dropped (a fresh track jumped to the running sum every frame) ${tally.teleportRed} of ${tally.teleportWalks} held walk(s) red`,
        ),
        'issue #1276: a player steps once per frame by a dt it does not know in advance; the live track is the batch walk\'s body behind a held context, so it is held to the batch walk pose for pose, and the batch walk to spine-core (CR03, CO25)',
      );
    }

    // --- CO47: a looping live track fires its events across the wrap as spine-core's AnimationState does --
    //
    // Spine-core 4.3.13: `AnimationState` with `setAnimation(0, name, true)` — pose 0 applied at 0 and reset there (`reset: 'animation'`)
    // or reset at the setup pose with nothing applied (`setup`) — then per step `update(dt)`, `apply`, `Skeleton.update(dt)`,
    // `updateWorldTransform(Physics.update)`, a listener collecting `event` and `complete` in the order queued. The core: the live track's
    // events, and `complete` placed by the rule `src/core/track.ts` states (it carries none). On the built rows' animations keying events
    // and a seeded population whose keys sit at 0, just after it, in the middle, one float32 ulp and 1e-3 before the duration, on it, and
    // one ulp and 1e-3 past the bone's last key (where the key sets the duration), over step lists that cross the wrap once and several
    // times, land exactly on the duration, and carry the track past it by more than a cycle. Each reading the rule rejects, planted.
    {
      const probes: string[] = [];
      const f32 = Math.fround;
      const ulp = (v: number, by: 1 | -1): number => {
        const a = new Float32Array([v]);
        const u = new Uint32Array(a.buffer);
        u[0] += by;
        return a[0];
      };
      type Read = { seq: string[]; track: number; time: number };
      const spineLooped = (data: SkeletonData, name: string, steps: readonly number[], reset: RawReset): Read[] => {
        const sk = new Skeleton(data);
        const st = new AnimationState(new AnimationStateData(data));
        let seq: string[] = [];
        st.addListener({ event: (_e, ev) => seq.push(`${ev.data.name}@${ev.time}`), complete: () => seq.push('complete') });
        const entry = st.setAnimation(0, name, true);
        sk.setupPose();
        if (reset === 'animation') st.apply(sk);
        sk.update(0);
        sk.updateWorldTransform(Physics.reset);
        const out: Read[] = [{ seq, track: entry.trackTime, time: reset === 'animation' ? entry.getAnimationTime() : 0 }];
        for (const dt of steps) {
          seq = [];
          st.update(dt);
          st.apply(sk);
          sk.update(dt);
          sk.updateWorldTransform(Physics.update);
          out.push({ seq, track: entry.trackTime, time: entry.getAnimationTime() });
        }
        return out;
      };
      /** The live track's events, with `complete` where the header's rule queues it: once on a step whose track time's whole cycles rose past 0 (every step at a duration of 0), after the keys after the previous time. */
      const coreLooped = (doc: CompiledDocument, name: string, steps: readonly number[], reset: RawReset, plant: TimelinePlant = {}): Read[] => {
        const track = openTrack(doc, name, { loop: true, reset }, plant);
        const d = track.duration;
        let lastTrack = -1;
        let last = -1;
        const read = (p: RawPose, applied: boolean): Read => {
          const fired = p.events.map((e) => `${e[0]}@${e[1]}`);
          const wrapped = p.animationTime < last;
          const first = wrapped ? p.events.filter((e) => e[1] > last).length : fired.length;
          const complete = applied && (d === 0 || (Math.floor(p.trackTime / d) > 0 && Math.floor(p.trackTime / d) > Math.floor(lastTrack / d)));
          if (applied) {
            lastTrack = p.trackTime;
            last = p.animationTime;
          }
          return { seq: [...fired.slice(0, first), ...(complete ? ['complete'] : []), ...fired.slice(first)], track: p.trackTime, time: p.animationTime };
        };
        return [read(track.first, reset === 'animation'), ...steps.map((dt) => read(track.step(dt), true))];
      };
      type Subject = { label: string; data: SkeletonData; doc: CompiledDocument; name: string };
      const subjects: Subject[] = [];
      for (const b of builtGreen) {
        const model = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name);
        const keyed = model.animations.filter((a) => a.timelines.events.length > 0);
        if (keyed.length === 0) continue;
        const data = loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.name);
        for (const a of keyed) subjects.push({ label: `${b.name} "${a.name}"`, data, doc: noSkinView(model), name: a.name });
      }
      const treeSubjects = subjects.length;
      const rnd = seededRandom(127601);
      const SEEDED = 80;
      for (let i = 0; i < SEEDED; i++) {
        const dur = WALK_DURATIONS[Math.floor(rnd() * WALK_DURATIONS.length)];
        const spots = [0, 1e-3, dur / 2, dur > 0 ? ulp(dur, -1) : 0, Math.max(0, dur - 1e-3), dur, ulp(dur, 1), dur + 1e-3];
        let chosen = spots.filter(() => rnd() < 0.35);
        if (chosen.length === 0) chosen = [spots[Math.floor(rnd() * spots.length)]];
        const events: Array<{ time: number; name: string }> = [];
        for (const t of [...new Set(chosen.map(f32))].sort((p, q) => p - q)) {
          events.push({ time: t, name: 'e' });
          if (rnd() < 0.2) events.push({ time: t, name: 'g' });
        }
        const rotate = dur > 0 ? [{ time: 0, value: 0 }, { time: dur, value: 90 }] : [{ time: 0, value: 10 }];
        const bones = [{ name: 'root' }, { name: 'b', parent: 'root', length: 10 }];
        const spineText = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [], skins: [{ name: 'default', attachments: {} }], events: { e: {}, g: {} }, animations: { a: { bones: { b: { rotate } }, events } } });
        const modelText = JSON.stringify({
          spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }], constraints: [],
          events: [{ name: 'e' }, { name: 'g' }],
          animations: [{ name: 'a', duration: 0, bones: [{ name: 'b', timelines: [{ name: 'rotate', keys: rotate }] }], slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events }],
          images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
        });
        subjects.push({ label: `event probe ${i}`, data: loadOracleData(spineText, '', `event probe ${i}`), doc: readModel(modelText, `event probe ${i}`), name: 'a' });
      }
      const stepLists = (d: number): Array<[string, number[]]> => {
        const e = d > 0 ? d : 0.25;
        const seeded: number[] = [];
        for (let k = 0; k < 24; k++) seeded.push(rnd() < 0.15 ? e * (1 + rnd() * 1.5) : rnd() * e * 0.6);
        return [
          ["A10's schedule", new Array<number>(STEP_FRAMES).fill(Math.max(d, 1) / STEP_FRAMES)],
          ['1/60 over 3.2 cycles', new Array<number>(Math.max(1, Math.round(e * 60 * 3.2))).fill(1 / 60)],
          ['the duration per step', new Array<number>(4).fill(e)],
          ['half the duration per step', new Array<number>(7).fill(e / 2)],
          ['seeded, some past a whole cycle', seeded],
        ];
      };
      const row = (k: { name: string; time: number; int: number; float: number; string: string }, round: (v: number) => number | null): CoreEventRow => [k.name, round(k.time), k.int, round(k.float), k.string];
      const READINGS: Array<[string, NonNullable<TimelinePlant['events']>]> = [
        ['nothing fired across the wrap (the raw rule alone)', (keys, last, t, round = gridRound, wrapped = false) => (wrapped ? [] : eventsFired(keys, last, t, round))],
        ['the keys from 0 fired over (0, t], not (−1, t]', (keys, last, t, round = gridRound, wrapped = false) => (wrapped ? [...keys.filter((k) => k.time > last), ...keys.filter((k) => k.time > 0 && k.time <= t)].map((k) => row(k, round)) : eventsFired(keys, last, t, round))],
        ['the wrap fired in key order', (keys, last, t, round = gridRound, wrapped = false) => (wrapped ? keys.filter((k) => k.time > last || k.time <= t).map((k) => row(k, round)) : eventsFired(keys, last, t, round))],
      ];
      const tally = { walks: 0, steps: 0, wrapSteps: 0, pastCycle: 0, events: 0, completes: 0, atDuration: 0, atDurationRising: 0, ulpBeforeRising: 0, timeOff: 0 };
      const red = READINGS.map(() => 0);
      for (const s of subjects) {
        const d = s.doc.animations.find((a) => a.name === s.name)?.timelines.duration ?? 0;
        for (const [label, steps] of stepLists(d)) {
          for (const reset of ['animation', 'setup'] as const) {
            tally.walks++;
            const want = spineLooped(s.data, s.name, steps, reset);
            const got = coreLooped(s.doc, s.name, steps, reset);
            for (let i = 0; i < want.length; i++) {
              tally.steps++;
              const w = want[i];
              const g = got[i];
              if (w.track !== g.track || w.time !== g.time) tally.timeOff++;
              if (w.seq.join() !== g.seq.join() && probes.length < 12) probes.push(`${s.label} ${label}, reset at the ${reset}, step ${i}: spine-core queued [${w.seq.join(', ')}], the core [${g.seq.join(', ')}]`);
              const wrapped = i > 0 && !(i === 1 && reset === 'setup') && w.time < want[i - 1].time;
              if (wrapped) tally.wrapSteps++;
              if (i > 0 && d > 0 && steps[i - 1] > d) tally.pastCycle++;
              for (const q of w.seq) {
                if (q === 'complete') {
                  tally.completes++;
                  continue;
                }
                tally.events++;
                const t = Number(q.slice(q.lastIndexOf('@') + 1));
                if (d > 0 && t === d) (wrapped ? tally.atDuration++ : tally.atDurationRising++);
                if (d > 0 && t === ulp(d, -1) && !wrapped) tally.ulpBeforeRising++;
              }
            }
            READINGS.forEach(([, events], k) => {
              const planted = coreLooped(s.doc, s.name, steps, reset, { events });
              if (planted.some((p, i) => p.seq.join() !== want[i].seq.join())) red[k]++;
            });
          }
        }
      }
      if (tally.timeOff > 0) probes.push(`${tally.timeOff} step(s) whose track or animation time differs from TrackEntry's`);
      if (tally.atDurationRising > 0) probes.push(`a key at the duration fired on ${tally.atDurationRising} step(s) that did not wrap`);
      READINGS.forEach(([label], k) => {
        if (red[k] === 0) probes.push(`${label}, planted: no walk read red`);
      });
      probes.push(
        ...floorProbes(
          [
            [tally.wrapSteps, 1, `${tally.wrapSteps} step(s) across the wrap`],
            [tally.pastCycle, 1, `${tally.pastCycle} step(s) longer than a cycle`],
            [tally.atDuration, 1, `${tally.atDuration} key(s) at the duration fired`],
            [tally.ulpBeforeRising, 1, `${tally.ulpBeforeRising} key(s) one ulp before the duration fired on a rising step`],
            [tally.completes, 1, `${tally.completes} complete(s)`],
          ],
          'so the wrap was not held where it decides',
        ),
      );
      if (treeSubjects === 0) console.log(`          ⚠️ HOLE: ${examplesHole ?? 'no built row keys an event'} — the wrap was held on the seeded population alone`);
      const ok = probes.length === 0;
      say(
        'CO47_A_LOOPING_LIVE_TRACK_FIRES_ITS_EVENTS_ACROSS_THE_WRAP_AS_SPINE_CORES_ANIMATIONSTATE_DOES_AND_EACH_REJECTED_READING_IS_RED',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${treeSubjects} built row animation(s) keying events and ${SEEDED} seeded probe(s), ${tally.walks} walk(s) under both resets: ${tally.steps} step(s) — ${tally.wrapSteps} across the wrap, ${tally.pastCycle} longer than a cycle — every one queuing the listener's events and completes in its order (${tally.events} event(s), ${tally.completes} complete(s)); ` +
            `a key at the duration fired ${tally.atDuration} time(s), every one on a wrap step, where a key one float32 ulp before it fired on a rising step ${tally.ulpBeforeRising} time(s); planted — ${READINGS.map(([label], k) => `${label} → ${red[k]} walk(s) red`).join('; ')}`,
        ),
        'issue #1276: a looping player fires events across the wrap; the raw rule (previous time, time] fires nothing there, so what AnimationState fires is read off its listener and the core states it',
      );
    }

    // --- CO48: a looping live track cuts its clipped rows as the raw entry does, across the wrap --
    //
    // `{ loop: true, keep: false }`: A10's walk cuts none (`NO_CLIPPED_ROWS` — its one reader reads none); the live track cuts each pose's
    // drawn attachments through the clip as the raw entry does. On every subject with no physics constraint each pose is history-free, so
    // every live pose — past the wrap included — is held to the raw entry's one step to its animation time, every field but the track
    // time and the events; on the clipping probe with physics, to the raw entry's walk over the same steps before the first wrap.
    // Planted: the live track handed A10's clipper.
    {
      const probes: string[] = [];
      const tally = { subjects: 0, poses: 0, clippedPoses: 0, clippedRows: 0, wrapped: 0, wrappedClipped: 0, stepped: 0, a10Rows: 0, plantRed: 0 };
      const subjects: Array<{ where: string; model: string; history: boolean }> = [
        { where: 'the clipping probe', model: clipPair(false).model, history: false },
        { where: 'the clipping probe with physics', model: clipPair(true).model, history: true },
        ...builtGreen
          .map((b) => ({ where: b.name, model: readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), history: false }))
          .filter((s) => readModel(s.model, s.where).skins.some((k) => Object.values(k.attachments).some((slot) => Object.values(slot).some((a) => a.geometry?.kind === 'clipping')))),
      ];
      for (const s of subjects) {
        tally.subjects++;
        const view = noSkinView(readModel(s.model, s.where));
        if (s.history !== view.constraints.some((c) => c.kind === 'physics')) probes.push(`${s.where}: declares ${s.history ? 'no' : 'a'} physics constraint, which the subject's reading assumes otherwise`);
        for (const anim of view.animations) {
          const d = anim.timelines.duration;
          for (const steps of [new Array<number>(STEP_FRAMES).fill(Math.max(d, 1) / STEP_FRAMES), new Array<number>(Math.max(1, Math.round(d * 60 * 3.2))).fill(1 / 60)]) {
            // Stepped in lockstep, so no walk is held whole but the physics probe's raw walk.
            const live = openTrack(view, anim.name, { loop: true, reset: 'setup' });
            const planted = openTrack(view, anim.name, { loop: true, reset: 'setup' }, { through: () => null });
            const walked = s.history ? poseRawAnimation(view, anim.name, steps, {}, 'setup') : [];
            tally.a10Rows += walkIn(view, anim.name, steps, {}, 'setup', { loop: true, keep: true }).reduce((n, p) => n + p.clipped.length, 0);
            let plantOff = false;
            let before = live.first.animationTime;
            for (let i = 1; i <= steps.length; i++) {
              const p = live.step(steps[i - 1]);
              if (!plantOff && exactly(planted.step(steps[i - 1]).clipped) !== exactly(p.clipped)) plantOff = true;
              const wrapped = p.animationTime < before;
              before = p.animationTime;
              tally.poses++;
              if (wrapped) tally.wrapped++;
              if (p.clipped.length > 0) {
                tally.clippedPoses++;
                tally.clippedRows += p.clipped.length;
                if (wrapped) tally.wrappedClipped++;
              }
              let want: RawPose;
              if (!s.history) want = poseRawAnimation(view, anim.name, [p.animationTime], {}, 'setup')[1];
              else if (p.trackTime < d) {
                want = walked[i];
                tally.stepped++;
              } else continue;
              const strip = (q: RawPose): RawPose => ({ ...q, trackTime: 0, events: [] });
              if (exactly(p.clipped) !== exactly(want.clipped)) probes.push(`${s.where} "${anim.name}" step ${i} (t ${p.animationTime}): the clipped rows differ from the raw entry's`);
              else if (exactly(strip(p)) !== exactly(strip(want))) probes.push(`${s.where} "${anim.name}" step ${i}: the pose past its clipped rows differs from the raw entry's`);
            }
            if (plantOff) tally.plantRed++;
          }
        }
      }
      if (tally.a10Rows > 0) probes.push(`A10's walk cut ${tally.a10Rows} clipped row(s), which it does not`);
      probes.push(...floorProbes([[tally.wrappedClipped, 1, `${tally.wrappedClipped} pose(s) across the wrap cutting a clipped row`], [tally.stepped, 1, `${tally.stepped} pose(s) of the physics probe`], [tally.plantRed, 1, `${tally.plantRed} planted walk(s) read red`]], 'so the clipped rows were not held across the wrap'));
      const ok = probes.length === 0;
      say(
        'CO48_A_LOOPING_LIVE_TRACK_CUTS_ITS_CLIPPED_ROWS_AS_THE_RAW_ENTRY_DOES_ACROSS_THE_WRAP',
        ok,
        probeDetail(ok, probes.slice(0, 12), `${tally.subjects} subject(s) — the clipping probe with and without physics and the built rows that clip — ${tally.poses} looping pose(s), ${tally.clippedPoses} cutting ${tally.clippedRows} clipped row(s), ${tally.wrappedClipped} of the ${tally.wrapped} across the wrap: every history-free pose equal to the raw entry's one step to its animation time in every field but the track time and the events, and ${tally.stepped} pose(s) of the physics probe to the raw entry's walk before the first wrap; A10's walk cut ${tally.a10Rows}; with A10's clipper planted ${tally.plantRed} walk(s) red`),
        'issue #1276: the looping walk cuts no clipped row because its one reader reads none; a player draws them, so the live track cuts them as the raw entry does, and that is held across the wrap',
      );
    }

    // --- CO49: the live track refuses a step and a non-finite vertex by name, and a refused track stays refused --
    {
      const probes: string[] = [];
      const refusal = (f: () => unknown): string => {
        try {
          f();
          return '';
        } catch (err) {
          if (err instanceof CoreInputError) return err.message;
          throw err;
        }
      };
      const subject = builtGreen.find((b) => b.name.startsWith('gallery/'));
      let forgedRefused = 0;
      let forgedKept = 0;
      let boneOnly = 0;
      if (subject === undefined) probes.push('no gallery row built');
      else {
        const doc = noSkinView(readModel(readFileSync(join(subject.out, MODEL_DOCUMENT_FILE), 'utf8'), subject.name));
        const name = doc.animations[0]?.name ?? '';
        const track = openTrack(doc, name, { loop: true, reset: 'animation' });
        for (const [dt, label] of [[Number.NaN, 'NaN'], [Number.POSITIVE_INFINITY, 'Infinity'], [-0.1, '-0.1']] as const) {
          const why = refusal(() => track.step(dt));
          if (!why.includes(`step 1 is ${label}, not a finite time at or above 0`)) probes.push(`a step of ${label}: ${JSON.stringify(why)}`);
        }
        if (track.trackTime !== 0) probes.push(`a refused step moved the track time to ${track.trackTime}`);
        if (refusal(() => track.step(0.1)) !== '' || track.trackTime !== 0.1) probes.push(`a step after three refused ones did not walk to 0.1 (${track.trackTime})`);
        for (const [label, options, want] of [
          ['loop missing', { reset: 'setup' }, 'options.loop is undefined, not true or false'],
          ['reset missing', { loop: true }, 'options.reset is undefined, not "animation" or "setup"'],
        ] as const) {
          const why = refusal(() => openTrack(doc, name, options as unknown as TrackOptions));
          if (!why.includes(want)) probes.push(`${label}: ${JSON.stringify(why)}`);
        }
        const unknown = refusal(() => openTrack(doc, '__nope', { loop: true, reset: 'setup' }));
        if (!unknown.includes('"__nope" is not one of this document')) probes.push(`an unknown animation: ${JSON.stringify(unknown)}`);
      }
      // The forged walks (CO25's): A10's walk keeps the non-finite value; the live track refuses where a drawn vertex is not finite, and a
      // track once refused refuses every later step, naming the step it was refused at.
      for (const f of forged) {
        const view = noSkinView(readModel(f.model, `${f.row} with ${f.label}`));
        for (const anim of view.animations) {
          const steps = new Array<number>(STEP_FRAMES).fill(Math.max(anim.timelines.duration, 1) / STEP_FRAMES);
          const kept = poseLoopingWalk(view, anim.name, steps);
          const vertexAt = kept.findIndex((p) => p.drawn.some((d) => !d.vertices.every(Number.isFinite)));
          const boneAt = kept.findIndex((p) => p.bones.some((b) => ![b.a, b.b, b.c, b.d, b.worldX, b.worldY].every(Number.isFinite)));
          let refusedAt = -1;
          let why = '';
          let after = '';
          try {
            const track = openTrack(view, anim.name, { loop: true, reset: 'setup' });
            for (let i = 0; i < steps.length; i++) {
              try {
                track.step(steps[i]);
              } catch (err) {
                if (!(err instanceof CoreInputError)) throw err;
                refusedAt = i + 1;
                why = err.message;
                after = refusal(() => track.step(steps[i]));
                break;
              }
            }
          } catch (err) {
            if (!(err instanceof CoreInputError)) throw err;
            refusedAt = 0;
            why = err.message;
          }
          if (vertexAt >= 0) {
            if (refusedAt !== vertexAt || !why.includes('non-finite vertex') || (refusedAt > 0 && !after.includes(`refused at step ${refusedAt}`))) probes.push(`${f.row} with ${f.label} "${anim.name}": a vertex first non-finite at pose ${vertexAt}, the live track refused at ${refusedAt} (${JSON.stringify(why.slice(0, 80))}), then ${JSON.stringify(after.slice(0, 60))}`);
            else forgedRefused++;
          } else if (refusedAt >= 0) probes.push(`${f.row} with ${f.label} "${anim.name}": refused at ${refusedAt} with no vertex non-finite — ${why}`);
          else {
            forgedKept++;
            if (boneAt >= 0) boneOnly++;
          }
        }
      }
      // What the raw entry passes on, stated in src/core/track.ts: a bone whose matrix is not finite and which no drawn vertex reads. A chain
      // of two bones off the root, each scaled to twice the square root of the largest double and carrying no slot, on every gallery row:
      // the live track walks it, and its pose holds the bone as computed — the raw entry's own walk, which reads the same.
      let boneWalks = 0;
      let boneHeld = 0;
      for (const b of builtGreen.filter((r) => r.name.startsWith('gallery/'))) {
        const m = JSON.parse(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')) as { bones: Array<Record<string, unknown>> };
        m.bones.push({ name: 'nf1', parent: m.bones[0].name, scaleX: 2 * ROOT_OF_MAX }, { name: 'nf2', parent: 'nf1', scaleX: 2 * ROOT_OF_MAX });
        const view = noSkinView(readModel(JSON.stringify(m), `${b.name} with a non-finite bone`));
        for (const anim of view.animations) {
          boneWalks++;
          const steps = new Array<number>(12).fill(0.1);
          const holding = (poses: RawPose[]): number => poses.filter((p) => p.bones.some((x) => x.name === 'nf2' && ![x.a, x.b, x.c, x.d].every(Number.isFinite))).length;
          const looped = liveWalk(view, anim.name, steps, { loop: true, reset: 'setup' });
          const held = liveWalk(view, anim.name, steps, { loop: false, reset: 'setup' });
          const raw = poseRawAnimation(view, anim.name, steps, {}, 'setup');
          if (holding(looped) === looped.length && holding(held) === held.length && raw.every((p, i) => exactly(p) === exactly(held[i]))) boneHeld++;
          else probes.push(`${b.name} "${anim.name}" with a non-finite bone: ${holding(looped)} of ${looped.length} looping and ${holding(held)} of ${held.length} held pose(s) hold it, or the raw entry's walk differs from the held track`);
        }
      }
      probes.push(...floorProbes([[forgedRefused, 1, `${forgedRefused} forged walk(s) refused at a non-finite vertex`], [boneHeld, 1, `${boneHeld} walk(s) holding a non-finite bone`]], 'so the refusal was not seen'));
      const ok = probes.length === 0;
      say(
        'CO49_THE_LIVE_TRACK_REFUSES_A_STEP_AND_A_NON_FINITE_VERTEX_BY_NAME_AND_A_REFUSED_TRACK_STAYS_REFUSED',
        ok,
        probeDetail(ok, probes.slice(0, 12), `a step of NaN, Infinity and −0.1 refused naming the step and moving nothing, the next step walked; options without loop or reset and an unknown animation refused by name; over the forged walks' animations ${forgedRefused} refused at the pose whose drawn vertex is first non-finite and every later step refused naming it, ${forgedKept} walked with no vertex non-finite (${boneOnly} of them holding a non-finite bone); a slotless bone chain past the largest double on the gallery rows walked on ${boneHeld} of ${boneWalks} animation(s), every pose holding the bone as computed, the raw entry's own walk the same — what the raw entry refuses is what is drawn`),
        'issue #1276: the live track is the raw entry\'s walk, so a value a renderer would draw wrong is refused by name rather than drawn as nothing; a track refused part-way has moved its time and physics, so it is not stepped again',
      );
    }

    // --- CO50: the live track's adjustment writes the locals before the world, the constraints and the physics, as a player writes Bone.pose --
    //
    // Issue #1336 (b). Spine-core 4.3.13: `AnimationState` with `setAnimation(0, name, loop)`, pose 0 as CO47 takes it (applied at 0 and
    // reset there, or reset at the setup pose with nothing applied), then per step `update(dt)`, `setupPoseBones()`, `apply`,
    // `Skeleton.update(dt)`, the player's `bone.pose.scaleY *= f`, `updateWorldTransform(Physics.update)` — and the same `f` written on the
    // core's `adjust`. The subject is chosen by structure, among the gallery rows (which every run builds): the first declaring a physics
    // constraint whose bone has an ancestor with child bones that also carries, itself or below it, a mesh some animation deforms; the
    // adjusted bone is the deepest such ancestor, so children, a deform and the physics all ride on the write. Every bone's world
    // transform and every drawn vertex held at tolerance 0, over every animation, looping and held, under both resets, on a seeded list of
    // mixed steps that crosses the wrap. `setupPoseBones` is the core's own reading (every pose posed from the setup pose); without it
    // spine-core carries the write on a channel no timeline keys, and that reading is held red, as are the write made at draw time (after
    // `updateWorldTransform`, the bone's own matrix alone brought up to date) and no adjustment on pose 0. The draw-time reading is held on
    // spine-core's side: planted on the core's as an `evaluate` that poses the children from the unadjusted locals, it read green on every
    // walk — the row's sliders repose the adjusted bone's subtree from the step's locals inside the constraints, so a write misplaced
    // between the world and the constraints is washed out there, and only a write after the whole step is the draw-time hook the issue
    // names. Then the refusals, and a hook that reads every channel and writes nothing held to the track opened without one, bit for bit.
    {
      const probes: string[] = [];
      const ADJUST_STEPS = 150;
      const factorAt = (i: number): number => 1 + 0.3 * Math.sin(i + 1);
      type Flat = { bones: Array<[string, number[]]>; drawn: Array<[string, string, number[]]> };
      const flatCore = (p: RawPose): Flat => ({ bones: p.bones.map((b): [string, number[]] => [b.name, [b.a, b.b, b.c, b.d, b.worldX, b.worldY]]), drawn: p.drawn.map((d): [string, string, number[]] => [d.slot, d.attachment, d.vertices]) });
      const flatSpine = (sk: Skeleton): Flat => {
        const drawn: Flat['drawn'] = [];
        for (const slot of sk.drawOrder.appliedPose) {
          const att = slot.appliedPose.attachment;
          if (!(att instanceof MeshAttachment) && !(att instanceof RegionAttachment)) continue;
          const world = new Array<number>(att instanceof MeshAttachment ? att.worldVerticesLength : 8).fill(0);
          if (att instanceof MeshAttachment) att.computeWorldVertices(sk, slot, 0, att.worldVerticesLength, world, 0, 2);
          else att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), world, 0, 2);
          drawn.push([slot.data.name, att.name, world]);
        }
        return { bones: sk.bones.map((b): [string, number[]] => [b.data.name, [b.appliedPose.a, b.appliedPose.b, b.appliedPose.c, b.appliedPose.d, b.appliedPose.worldX, b.appliedPose.worldY]]), drawn };
      };
      /** The first pose of `got` that differs from `want` in a bone's world transform or a drawn vertex, by exact double, or −1. */
      const firstOff = (want: readonly Flat[], got: readonly Flat[]): number => {
        if (want.length !== got.length) return Math.min(want.length, got.length);
        return want.findIndex((w, i) => exactly(w) !== exactly(got[i]));
      };
      /**
       * Spine-core's readings: the oracle (`setupPoseBones` each step, the write on every pose the state is applied to), and the three it
       * rejects — the write carried from frame to frame, pose 0 not adjusted, and the write made after `updateWorldTransform` with the
       * bone's own matrix brought up to date alone (a hook at draw time: the bone moves, its children, the meshes they carry and the
       * physics do not).
       */
      type SpineReading = 'oracle' | 'carried' | 'not on pose 0' | 'after the world';
      const spineAdjusted = (data: SkeletonData, name: string, bone: string, loop: boolean, steps: readonly number[], reset: RawReset, reading: SpineReading): Flat[] => {
        const sk = new Skeleton(data);
        const st = new AnimationState(new AnimationStateData(data));
        st.setAnimation(0, name, loop);
        sk.setupPose();
        const b = sk.findBone(bone);
        if (b === null) throw new Error(`spine-core has no bone "${bone}"`);
        const late = reading === 'after the world';
        const atDraw = (f: number): void => {
          b.appliedPose.scaleY *= f;
          b.appliedPose.updateWorldTransform(sk);
        };
        if (reset === 'animation') {
          st.apply(sk);
          if (reading !== 'not on pose 0' && !late) b.pose.scaleY *= factorAt(0);
        }
        sk.update(0);
        sk.updateWorldTransform(Physics.reset);
        if (reset === 'animation' && late) atDraw(factorAt(0));
        const out = [flatSpine(sk)];
        steps.forEach((dt, k) => {
          st.update(dt);
          if (reading !== 'carried') sk.setupPoseBones();
          st.apply(sk);
          sk.update(dt);
          if (!late) b.pose.scaleY *= factorAt(k + 1);
          sk.updateWorldTransform(Physics.update);
          if (late) atDraw(factorAt(k + 1));
          out.push(flatSpine(sk));
        });
        return out;
      };
      /** The core's walk with `adjust` multiplying `bone`'s scaleY by the step's factor. */
      const coreAdjusted = (doc: CompiledDocument, name: string, bone: string, loop: boolean, steps: readonly number[], reset: RawReset): Flat[] => {
        let k = 0;
        const track = openTrack(doc, name, {
          loop,
          reset,
          adjust: (locals) => {
            locals.bone(bone).scaleY *= factorAt(k);
          },
        });
        const out = [flatCore(track.first)];
        for (const dt of steps) {
          k++;
          out.push(flatCore(track.step(dt)));
        }
        return out;
      };
      const tally = { walks: 0, poses: 0, wrapped: 0, moved: 0, carriedRed: 0, pose0Red: 0, pose0Walks: 0, afterRed: 0, silentWalks: 0, silentPoses: 0, refusals: 0 };
      let subject: { name: string; bone: string; physics: string; mesh: string } | null = null;
      for (const b of builtGreen.filter((r) => r.name.startsWith('gallery/'))) {
        const view = noSkinView(readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name));
        const parentOf = new Map(view.bones.map((x) => [x.name, x.parent ?? null]));
        const lineage = (name: string): string[] => {
          const up: string[] = [];
          for (let at: string | null = name; at !== null; at = parentOf.get(at) ?? null) up.push(at);
          return up;
        };
        const deformed = view.animations.flatMap((a) => a.timelines.attachments.filter((t) => t.deform !== null).map((t) => t.slot));
        const slotBone = new Map(view.slots.map((s) => [s.name, s.bone]));
        for (const c of view.constraints) {
          const record = c.record;
          if (record?.kind !== 'physics' || subject !== null) continue;
          for (const ancestor of lineage(record.bone).slice(1)) {
            const mesh = deformed.find((slot) => lineage(slotBone.get(slot) ?? '').includes(ancestor));
            if (mesh === undefined || !view.bones.some((x) => x.parent === ancestor)) continue;
            subject = { name: b.name, bone: ancestor, physics: c.name, mesh };
            break;
          }
        }
        if (subject === null) continue;
        const data = loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.name);
        const rnd = seededRandom(133602);
        const MIXED = [1 / 60, 1 / 30, 1 / 24, 0];
        for (const anim of view.animations) {
          const steps = Array.from({ length: ADJUST_STEPS }, () => (rnd() < 0.2 ? rnd() * 0.08 : MIXED[Math.floor(rnd() * MIXED.length)]));
          for (const loop of [true, false]) {
            for (const reset of ['animation', 'setup'] as const) {
              tally.walks++;
              const where = `${b.name} "${anim.name}" ${loop ? 'looping' : 'held'}, reset at the ${reset}`;
              const want = spineAdjusted(data, anim.name, subject.bone, loop, steps, reset, 'oracle');
              const got = coreAdjusted(view, anim.name, subject.bone, loop, steps, reset);
              tally.poses += got.length;
              const off = firstOff(want, got);
              if (off >= 0) probes.push(`${where}: pose ${off} differs from spine-core's with the same scaleY written on "${subject.bone}"`);
              // Every pose the write reached: the adjusted walk against the same walk with nothing written.
              const plain = liveWalk(view, anim.name, steps, { loop, reset }).map(flatCore);
              tally.moved += got.filter((p, i) => exactly(p) !== exactly(plain[i])).length;
              if (loop) {
                const times = openTrack(view, anim.name, { loop, reset });
                let before = times.first.animationTime;
                for (const dt of steps) {
                  const t = times.step(dt).animationTime;
                  if (t < before) tally.wrapped++;
                  before = t;
                }
              }
              if (firstOff(spineAdjusted(data, anim.name, subject.bone, loop, steps, reset, 'carried'), got) >= 0) tally.carriedRed++;
              if (reset === 'animation') {
                tally.pose0Walks++;
                if (firstOff(spineAdjusted(data, anim.name, subject.bone, loop, steps, reset, 'not on pose 0'), got) >= 0) tally.pose0Red++;
              }
              if (firstOff(spineAdjusted(data, anim.name, subject.bone, loop, steps, reset, 'after the world'), got) >= 0) tally.afterRed++;
              // A hook that reads every channel of every bone and writes nothing: the track opened without one, every field, bit for bit.
              const silent = openTrack(view, anim.name, {
                loop,
                reset,
                adjust: (locals) => {
                  for (const n of locals.names) {
                    const l = locals.bone(n);
                    if (![l.rotation, l.x, l.y, l.scaleX, l.scaleY, l.shearX, l.shearY].every(Number.isFinite)) throw new Error(`bone "${n}" read a non-finite local`);
                  }
                },
              });
              const bare = openTrack(view, anim.name, { loop, reset });
              let silentOff = exactly(silent.first) === exactly(bare.first) ? -1 : 0;
              steps.forEach((dt, i) => {
                const s = silent.step(dt);
                if (silentOff < 0 && exactly(s) !== exactly(bare.step(dt))) silentOff = i + 1;
                else if (silentOff >= 0) bare.step(dt);
              });
              tally.silentWalks++;
              tally.silentPoses += steps.length + 1;
              if (silentOff >= 0) probes.push(`${where}: a hook writing nothing moved pose ${silentOff}`);
            }
          }
        }
        // The refusals: a write that is not finite names the bone, the channel and the value, and the track stays refused; an unknown bone
        // and an adjust that is not a function are refused by name.
        const refusal = (f: () => unknown): string => {
          try {
            f();
            return '';
          } catch (err) {
            if (err instanceof CoreInputError) return err.message;
            throw err;
          }
        };
        const name = view.animations[0]?.name ?? '';
        const bone = subject.bone;
        for (const [channel, value, label] of [['scaleY', Number.NaN, 'NaN'], ['rotation', Number.POSITIVE_INFINITY, 'Infinity'], ['x', Number.NEGATIVE_INFINITY, '-Infinity']] as const) {
          // Reset at the setup, so pose 0 runs no hook: the first step writes nothing, the second writes the value.
          let calls = 0;
          const track = openTrack(view, name, { loop: true, reset: 'setup', adjust: (locals) => { if (++calls === 2) locals.bone(bone)[channel] = value; } });
          track.step(1 / 60);
          const why = refusal(() => track.step(1 / 30));
          const after = refusal(() => track.step(1 / 60));
          if (!why.includes(`bone "${bone}" ${channel} = ${label}, not a finite number`) || !after.includes('refused at step 2')) probes.push(`${channel} written ${label}: refused ${JSON.stringify(why)}, then ${JSON.stringify(after)}`);
          else tally.refusals++;
        }
        const unknown = refusal(() => openTrack(view, name, { loop: true, reset: 'animation', adjust: (locals) => void locals.bone('__nope') }));
        if (!unknown.includes('bone "__nope", which is not one of this document\'s bones')) probes.push(`an unknown bone: ${JSON.stringify(unknown)}`);
        else tally.refusals++;
        const notFunction = refusal(() => openTrack(view, name, { loop: true, reset: 'setup', adjust: 1 as unknown as TrackOptions['adjust'] }));
        if (!notFunction.includes('options.adjust is number, not a function')) probes.push(`an adjust that is not a function: ${JSON.stringify(notFunction)}`);
        else tally.refusals++;
        // The caller's own error, thrown mid-step after the time and the physics moved: passed on as thrown, and the track refused after it.
        let thrown = 0;
        const throwing = openTrack(view, name, { loop: true, reset: 'setup', adjust: () => { if (++thrown === 2) throw new Error('the player failed'); } });
        throwing.step(1 / 60);
        let passed = '';
        try {
          throwing.step(1 / 30);
        } catch (err) {
          if (err instanceof Error && !(err instanceof CoreInputError)) passed = err.message;
        }
        const afterThrow = refusal(() => throwing.step(1 / 60));
        if (passed !== 'the player failed' || !afterThrow.includes('refused at step 2 (the player failed)')) probes.push(`an adjust that throws: passed on ${JSON.stringify(passed)}, then ${JSON.stringify(afterThrow)}`);
        else tally.refusals++;
        break;
      }
      if (subject === null) probes.push('no gallery row declares a physics constraint below a bone with children carrying a deformed mesh — the control has no subject');
      probes.push(
        ...floorProbes(
          [
            [tally.poses, 1, `${tally.poses} pose(s) held`],
            [tally.wrapped, 1, `${tally.wrapped} looping step(s) across the wrap`],
            [tally.moved, 1, `${tally.moved} pose(s) the write moved`],
            [tally.carriedRed, 1, `${tally.carriedRed} walk(s) red with the write carried`],
            [tally.pose0Red, 1, `${tally.pose0Red} walk(s) red with pose 0 not adjusted`],
            [tally.afterRed, tally.walks, `${tally.afterRed} of ${tally.walks} walk(s) red with the hook after the world`],
            [tally.refusals, 6, `${tally.refusals} of 6 refusal(s) by name`],
          ],
          'so the adjustment was not held where it decides',
        ),
      );
      const ok = probes.length === 0;
      say(
        'CO50_THE_LIVE_TRACKS_ADJUSTMENT_WRITES_THE_LOCALS_BEFORE_THE_WORLD_AND_THE_PHYSICS_AS_SPINE_CORES_BONE_POSE_DOES_AND_EACH_REJECTED_READING_IS_RED',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${subject === null ? 'no subject' : `${subject.name}, scaleY written on "${subject.bone}" (above physics "${subject.physics}" and deformed mesh slot "${subject.mesh}")`}: ${tally.walks} walk(s) — every animation, looping and held, under both resets, ${ADJUST_STEPS} mixed step(s) each — ${tally.poses} pose(s) equal to spine-core's in every bone's world transform and every drawn vertex at tolerance 0, ${tally.moved} of them moved by the write, ${tally.wrapped} looping step(s) across the wrap; ` +
            `rejected — the write carried from frame to frame ${tally.carriedRed} of ${tally.walks} walk(s) red, pose 0 not adjusted ${tally.pose0Red} of ${tally.pose0Walks}, the hook after the world ${tally.afterRed} of ${tally.walks}; ${tally.refusals} refusal(s) by name (NaN, Infinity and −Infinity written, each track refused after; an unknown bone; an adjust that is not a function; an adjust that throws, its error passed on and the track refused after); a hook reading every channel and writing nothing equal to the track without one on ${tally.silentPoses} pose(s) of ${tally.silentWalks} walk(s), every field, bit for bit`,
        ),
        'issue #1336: a player writes its own bone-local value between AnimationState.apply and updateWorldTransform so that children, deforms and physics follow it; a hook at draw time is not that, so the hook is held to spine-core on a row where all three ride on the write',
      );
    }

    // --- CO51: the live tracks set, queue, mix and empty several tracks as spine-core's AnimationState does --
    //
    // Issue #1336 (a). Spine-core 4.3.13: one `AnimationState` driven by a script of calls — `setAnimation` with `entry.mixDuration`,
    // `addAnimation` with `setMixDuration(mix, delay)`, `setEmptyAnimation`, `addEmptyAnimation` — made between steps, pose 0 as CO47 and
    // CO50 take it, then per step `update(dt)`, `setupPoseBones()`, `apply`, `Skeleton.update(dt)`, the player's write on `Bone.pose`,
    // `updateWorldTransform(Physics.update)`; the same calls on `openTracks` and the same write through its `adjust`. Held at tolerance 0:
    // every bone's world transform, every drawn attachment's world vertices, every slot's attachment and colour, the draw order and the
    // events in the listener's order. The script is the consumer's four shapes on roles chosen by structure — the pair of animations
    // keying the most properties in common is the pose replaced on track 1 (held past its end, then mixed over 0.2 s, then mixed back
    // before the first mix ends, so three entries chain) and the one-shot on track 2 (set with mix 0, then `addEmptyAnimation(2, 0.2, 0)`),
    // the animation keying least in common with them loops on track 0 (later emptied over 0.25 s and queued again, and a looping one-shot
    // queued on track 2 and emptied at its next completion); the adjustment writes the bone those animations key most. Subjects: every
    // gallery row whose animations the tracks accept, and an event probe whose three animations fire events (no gallery row keys one).
    //
    // The oracle's reset is CO50's: the skeleton's bones brought back to the setup pose before each `apply`. Measured, and held: with no
    // adjustment, spine-core with no reset at all agrees on every walk — `AnimationState` writes back every property it keyed, across
    // mixes, holds, empties and the queue — so the reset matters only for the player's own write on a channel no entry keys, which
    // without it carries and compounds (red on every walk); `setupPose()`, which resets the slots too, agrees as well. Each reading the
    // brief or the runtime's source could suggest and the measurement rejects is planted (`TracksPlant`) and read red by the oracle:
    // the mix reversed, the tracks above 0 mixed from the setup pose, the hold faded, a queued delay read as "now", and an entry mixing
    // out firing its events until the mix passes one half. Then the positive control — a state with only track 0 set, no mix, equal to
    // `openTrack` on the same animation, every field, bit for bit — and the refusals.
    {
      const probes: string[] = [];
      const TRACK_STEPS = 220;
      type Flat = { bones: Array<[string, number[]]>; drawn: Array<[string, string, number[]]>; slots: Array<[string, string | null, number[], number[] | null]>; order: string[]; events: string[] };
      const flatCore = (p: RawPose): Flat => ({
        bones: p.bones.map((b): [string, number[]] => [b.name, [b.a, b.b, b.c, b.d, b.worldX, b.worldY]]),
        drawn: p.drawn.map((d): [string, string, number[]] => [d.slot, d.attachment, d.vertices]),
        slots: p.slots.map((r): [string, string | null, number[], number[] | null] => [r[0], r[1], [r[2] ?? Number.NaN, r[3] ?? Number.NaN, r[4] ?? Number.NaN, r[5] ?? Number.NaN], r[6] === null ? null : r[6].map((v) => v ?? Number.NaN)]),
        order: p.drawOrder,
        events: p.events.map((e) => `${e[0]}@${e[1]}/${e[2]}/${e[3]}/${e[4]}`),
      });
      const flatSpine = (sk: Skeleton, events: readonly string[]): Flat => {
        const drawn: Flat['drawn'] = [];
        for (const slot of sk.drawOrder.appliedPose) {
          const att = slot.appliedPose.attachment;
          if (!(att instanceof MeshAttachment) && !(att instanceof RegionAttachment)) continue;
          const world = new Array<number>(att instanceof MeshAttachment ? att.worldVerticesLength : 8).fill(0);
          if (att instanceof MeshAttachment) att.computeWorldVertices(sk, slot, 0, att.worldVerticesLength, world, 0, 2);
          else att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), world, 0, 2);
          drawn.push([slot.data.name, att.name, world]);
        }
        return {
          bones: sk.bones.map((b): [string, number[]] => [b.data.name, [b.appliedPose.a, b.appliedPose.b, b.appliedPose.c, b.appliedPose.d, b.appliedPose.worldX, b.appliedPose.worldY]]),
          drawn,
          slots: sk.slots.map((s): Flat['slots'][number] => {
            const c = s.appliedPose.color;
            const d = s.appliedPose.darkColor;
            return [s.data.name, s.appliedPose.attachment?.name ?? null, [c.r, c.g, c.b, c.a], d === null ? null : [d.r, d.g, d.b]];
          }),
          order: sk.drawOrder.appliedPose.map((s) => s.data.name),
          events: [...events],
        };
      };
      /** The first pose two walks differ at, by exact double in any block, or −1. */
      const firstOff = (want: readonly Flat[], got: readonly Flat[]): number => {
        if (want.length !== got.length) return Math.min(want.length, got.length);
        return want.findIndex((w, i) => exactly(w) !== exactly(got[i]));
      };
      type Call = { at: number; call: 'set' | 'add' | 'setEmpty' | 'addEmpty'; track: number; animation: string; loop: boolean; mix: number; delay: number };
      /** The script (the comment above): the calls made before step `at` (0 before pose 0), on roles `[base, pose, other pose, one-shot]`. */
      const scriptOf = (base: string, pose: string, other: string, shot: string): Call[] => [
        { at: 0, call: 'set', track: 0, animation: base, loop: true, mix: 0, delay: 0 },
        { at: 0, call: 'set', track: 1, animation: pose, loop: false, mix: 0, delay: 0 },
        { at: 60, call: 'set', track: 1, animation: other, loop: false, mix: 0.2, delay: 0 },
        { at: 64, call: 'set', track: 1, animation: pose, loop: false, mix: 0.2, delay: 0 },
        { at: 80, call: 'set', track: 2, animation: shot, loop: false, mix: 0, delay: 0 },
        { at: 80, call: 'addEmpty', track: 2, animation: '', loop: false, mix: 0.2, delay: 0 },
        { at: 140, call: 'set', track: 1, animation: other, loop: false, mix: 0.2, delay: 0 },
        { at: 150, call: 'add', track: 1, animation: base, loop: true, mix: 0.3, delay: 0 },
        { at: 170, call: 'setEmpty', track: 0, animation: '', loop: false, mix: 0.25, delay: 0 },
        { at: 175, call: 'add', track: 0, animation: base, loop: true, mix: 0.1, delay: 0.05 },
        { at: 185, call: 'add', track: 2, animation: shot, loop: true, mix: 0.1, delay: 0 },
        { at: 195, call: 'addEmpty', track: 2, animation: '', loop: false, mix: 0.1, delay: 0 },
      ];
      type Reading = 'oracle' | 'setup pose' | 'no reset';
      type Coverage = { mixing: number; held: number; chained: number; mixEnds: number; wraps: number; queued: number; emptied: number };
      const spineTracks = (data: SkeletonData, calls: readonly Call[], steps: readonly number[], reset: RawReset, reading: Reading, write: ((sk: Skeleton, k: number) => void) | null, cover?: Coverage): Flat[] => {
        const sk = new Skeleton(data);
        const st = new AnimationState(new AnimationStateData(data));
        let events: string[] = [];
        st.addListener({ event: (_e, ev) => events.push(`${ev.data.name}@${ev.time}/${ev.intValue}/${ev.floatValue}/${ev.stringValue}`) });
        const callsAt = (k: number): boolean => {
          let made = false;
          for (const c of calls) {
            if (c.at !== k) continue;
            made = true;
            if (c.call === 'set') st.setAnimation(c.track, c.animation, c.loop).mixDuration = c.mix;
            else if (c.call === 'add') st.addAnimation(c.track, c.animation, c.loop, c.delay).setMixDuration(c.mix, c.delay);
            else if (c.call === 'setEmpty') st.setEmptyAnimation(c.track, c.mix);
            else st.addEmptyAnimation(c.track, c.mix, c.delay);
          }
          return made;
        };
        callsAt(0);
        sk.setupPose();
        if (reset === 'animation') {
          st.apply(sk);
          write?.(sk, 0);
        }
        sk.update(0);
        sk.updateWorldTransform(Physics.reset);
        const out = [flatSpine(sk, events)];
        const mixBefore = new Map<object, number>();
        steps.forEach((dt, i) => {
          events = [];
          const made = callsAt(i + 1);
          const before = st.tracks.map((e) => e);
          const baseTime = st.tracks[0]?.getAnimationTime() ?? null;
          for (const e of st.tracks) for (let m = e; m !== null && m !== undefined; m = m.mixingFrom) mixBefore.set(m, m.mixTime);
          st.update(dt);
          if (cover !== undefined) {
            if (st.tracks.some((e) => e?.mixingFrom !== null && e?.mixingFrom !== undefined)) cover.mixing++;
            if (st.tracks.some((e) => e?.mixingFrom?.mixingFrom !== null && e?.mixingFrom?.mixingFrom !== undefined)) cover.chained++;
            if (st.tracks.some((e) => { for (let m = e?.mixingFrom ?? null; m !== null; m = m.mixingFrom) if (m.timelineMode.some((x) => (x & 4) !== 0)) return true; return false; })) cover.held++;
            if (st.tracks.some((e) => e !== null && e.mixDuration > 0 && (mixBefore.get(e) ?? 0) < e.mixDuration && e.mixTime >= e.mixDuration)) cover.mixEnds++;
            const t0 = st.tracks[0];
            if (t0 !== null && t0 !== undefined && t0 === before[0] && baseTime !== null && t0.loop && t0.getAnimationTime() < baseTime) cover.wraps++;
            if (!made && st.tracks.some((e, k) => e !== null && e !== undefined && before[k] !== null && before[k] !== undefined && e !== before[k])) cover.queued++;
            if (st.tracks.some((e, k) => (e === null || e === undefined) && before[k] !== null && before[k] !== undefined)) cover.emptied++;
          }
          if (reading === 'oracle') sk.setupPoseBones();
          else if (reading === 'setup pose') sk.setupPose();
          st.apply(sk);
          sk.update(dt);
          write?.(sk, i + 1);
          sk.updateWorldTransform(Physics.update);
          out.push(flatSpine(sk, events));
        });
        return out;
      };
      const coreTracks = (doc: CompiledDocument, calls: readonly Call[], steps: readonly number[], reset: RawReset, write: ((locals: Parameters<NonNullable<TrackOptions['adjust']>>[0], k: number) => void) | null, plant: TracksPlant = {}): Flat[] => {
        let k = 0;
        const tracks = openTracks(doc, { reset, ...(write === null ? {} : { adjust: (locals) => write(locals, k) }) }, plant);
        const callsAt = (n: number): void => {
          for (const c of calls) {
            if (c.at !== n) continue;
            if (c.call === 'set') tracks.setAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix });
            else if (c.call === 'add') tracks.addAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix, delay: c.delay });
            else if (c.call === 'setEmpty') tracks.setEmptyAnimation(c.track, c.mix);
            else tracks.addEmptyAnimation(c.track, c.mix, c.delay);
          }
        };
        callsAt(0);
        const out = [flatCore(tracks.start())];
        steps.forEach((dt, i) => {
          callsAt(i + 1);
          k = i + 1;
          out.push(flatCore(tracks.step(dt)));
        });
        return out;
      };
      // The event probe: three animations on a three-bone chain firing events — one keyed every 0.05 s, so that an entry replaced early
      // mixes out across keys in the first half of its mix, where the rejected reading would fire them.
      const eventProbe = (): { data: SkeletonData; doc: CompiledDocument } => {
        const bones = [{ name: 'root' }, { name: 'b1', parent: 'root', length: 10 }, { name: 'b2', parent: 'b1', length: 10, x: 10 }];
        const anims: Array<{ name: string; keyed: Record<string, Array<{ time: number; value: number }>>; events: Array<{ time: number; name: string; int?: number }> }> = [
          { name: 'base', keyed: { b1: [{ time: 0, value: 0 }, { time: 1, value: 90 }] }, events: [{ time: 0, name: 'e' }, { time: 0.15, name: 'g' }, { time: 0.5, name: 'f', int: 3 }, { time: 1, name: 'e' }] },
          { name: 'pose', keyed: { b1: [{ time: 0, value: 30 }, { time: 0.5, value: -40 }], b2: [{ time: 0, value: 10 }, { time: 0.5, value: 70 }] }, events: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5].map((time) => ({ time, name: 'g' })) },
          { name: 'shot', keyed: { b2: [{ time: 0.1, value: -20 }, { time: 0.8, value: 45 }] }, events: [{ time: 0, name: 'h' }, { time: 0.4, name: 'h' }, { time: 0.8, name: 'f' }] },
        ];
        const spineAnims: Record<string, unknown> = {};
        for (const a of anims) spineAnims[a.name] = { bones: Object.fromEntries(Object.entries(a.keyed).map(([b, keys]) => [b, { rotate: keys }])), events: a.events };
        const spineText = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [], skins: [{ name: 'default', attachments: {} }], events: { e: {}, f: {}, g: {}, h: {} }, animations: spineAnims });
        const modelText = JSON.stringify({
          spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }], constraints: [],
          events: [{ name: 'e' }, { name: 'f' }, { name: 'g' }, { name: 'h' }],
          animations: anims.map((a) => ({ name: a.name, duration: 0, bones: Object.entries(a.keyed).map(([b, keys]) => ({ name: b, timelines: [{ name: 'rotate', keys }] })), slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: a.events })),
          images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
        });
        return { data: loadOracleData(spineText, '', 'the tracks event probe'), doc: readModel(modelText, 'the tracks event probe') };
      };
      type Subject = { label: string; data: SkeletonData; doc: CompiledDocument };
      const subjects: Subject[] = [];
      const refusedRows: string[] = [];
      for (const b of builtGreen.filter((r) => r.name.startsWith('gallery/'))) {
        const doc = noSkinView(readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name));
        const refused = doc.animations.filter((a) => {
          try {
            mixPropertyOrder(doc, a.name);
            return false;
          } catch (err) {
            if (err instanceof CoreInputError) return true;
            throw err;
          }
        });
        if (refused.length > 0) {
          refusedRows.push(`${b.name} (${refused.map((a) => `"${a.name}"`).join(', ')})`);
          continue;
        }
        subjects.push({ label: b.name, data: loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.name), doc });
      }
      const probe = eventProbe();
      subjects.push({ label: 'the event probe', ...probe });
      /** Spine-core's property ids by name, as the state spells them (a deform's record id dropped: the runtime's is an object id). */
      const PROPERTY_NAMES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inherit', 'rgb', 'alpha', 'rgb2', 'attachment', 'deform', 'event'];
      const spineOrder = (doc: CompiledDocument, data: SkeletonData, name: string): string => (data.findAnimation(name)?.timelines ?? []).map((t) => t.propertyIds.map((id) => {
        const [p, i] = id.split('|');
        const property = PROPERTY_NAMES[Number(p)] ?? `?${p}`;
        if (property === 'event') return 'event';
        return `${property}|${Number(p) <= 7 ? doc.bones[Number(i)]?.name : doc.slots[Number(i)]?.name}`;
      }).join(',')).join(' ');
      const coreOrder = (doc: CompiledDocument, name: string): string => mixPropertyOrder(doc, name).map((ids) => ids.map((id) => (id.startsWith('deform|') ? id.split('|').slice(0, 2).join('|') : id)).join(',')).join(' ');
      const PLANTS: Array<[string, TracksPlant]> = [
        ['the mix reversed', { mixReversed: true }],
        ['the tracks above 0 mixed from the setup pose', { higherTracksFromSetup: true }],
        ['the hold faded', { holdFaded: true }],
        ['a queued delay read as now', { queueDelayNow: true }],
        ['an entry mixing out firing its events below half the mix', { eventsUntilHalfMix: true }],
      ];
      const cover: Coverage = { mixing: 0, held: 0, chained: 0, mixEnds: 0, wraps: 0, queued: 0, emptied: 0 };
      const tally = { walks: 0, poses: 0, events: 0, orders: 0, setupPoseEqual: 0, bareEqual: 0, carriedRed: 0, control: 0, controlPoses: 0, refusals: 0 };
      const plantRed = PLANTS.map(() => 0);
      const roles: string[] = [];
      const rnd = seededRandom(133651);
      const MIXED = [1 / 60, 1 / 30, 1 / 24, 0];
      for (const s of subjects) {
        const names = s.doc.animations.map((a) => a.name);
        for (const name of names) {
          tally.orders++;
          if (spineOrder(s.doc, s.data, name) !== coreOrder(s.doc, name)) probes.push(`${s.label} "${name}": the state applies its timelines' properties in the order [${coreOrder(s.doc, name)}], spine-core's Animation.timelines in [${spineOrder(s.doc, s.data, name)}]`);
        }
        // The roles, by structure: the pair keying the most properties in common, and the animation keying least in common with them.
        const props = new Map(names.map((n) => [n, new Set(mixPropertyOrder(s.doc, n).flat().filter((id) => id !== 'event'))]));
        const shared = (x: string, y: string): number => [...(props.get(x) ?? [])].filter((p) => props.get(y)?.has(p)).length;
        let pair: [string, string] = [names[0], names[1 % names.length]];
        let most = -1;
        for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (shared(names[i], names[j]) > most) [most, pair] = [shared(names[i], names[j]), [names[i], names[j]]];
        if (most < 0) most = shared(pair[0], pair[1]);
        const rest = names.filter((n) => !pair.includes(n)).sort((x, y) => shared(x, pair[0]) + shared(x, pair[1]) - shared(y, pair[0]) - shared(y, pair[1]));
        const base = rest[0] ?? pair[0];
        const calls = scriptOf(base, pair[0], pair[1], pair[0]);
        // The adjusted bone: the one the role animations key most, so the write lands on mixed locals.
        const keyedBy = new Map<string, number>();
        for (const n of new Set([base, ...pair])) for (const id of props.get(n) ?? []) {
          const [p, target] = id.split('|');
          if (['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY'].includes(p)) keyedBy.set(target, (keyedBy.get(target) ?? 0) + 1);
        }
        const bone = s.doc.bones.map((b) => b.name).sort((x, y) => (keyedBy.get(y) ?? 0) - (keyedBy.get(x) ?? 0))[0];
        roles.push(`${s.label}: "${base}" looping on track 0, "${pair[0]}" and "${pair[1]}" (${most} propert${most === 1 ? 'y' : 'ies'} in common) on tracks 1 and 2, the write on "${bone}"`);
        const factorAt = (k: number): number => 1 + 0.3 * Math.sin(k + 1);
        const spineWrite = (sk: Skeleton, k: number): void => {
          const b = sk.findBone(bone);
          if (b === null) throw new Error(`spine-core has no bone "${bone}"`);
          b.pose.scaleY *= factorAt(k);
          b.pose.rotation += 5 * factorAt(k);
        };
        const coreWrite = (locals: Parameters<NonNullable<TrackOptions['adjust']>>[0], k: number): void => {
          const l = locals.bone(bone);
          l.scaleY *= factorAt(k);
          l.rotation += 5 * factorAt(k);
        };
        const steps = Array.from({ length: TRACK_STEPS }, () => (rnd() < 0.2 ? rnd() * 0.08 : MIXED[Math.floor(rnd() * MIXED.length)]));
        for (const reset of ['animation', 'setup'] as const) {
          tally.walks++;
          const where = `${s.label}, reset at the ${reset}`;
          const want = spineTracks(s.data, calls, steps, reset, 'oracle', spineWrite, cover);
          const got = coreTracks(s.doc, calls, steps, reset, coreWrite);
          tally.poses += got.length;
          tally.events += got.reduce((n, p) => n + p.events.length, 0);
          const off = firstOff(want, got);
          if (off >= 0) probes.push(`${where}: pose ${off} differs from spine-core's AnimationState under the same calls, steps and write`);
          if (firstOff(spineTracks(s.data, calls, steps, reset, 'setup pose', spineWrite), got) < 0) tally.setupPoseEqual++;
          else probes.push(`${where}: with setupPose() in place of setupPoseBones() before each apply, spine-core no longer agrees`);
          const bare = coreTracks(s.doc, calls, steps, reset, null);
          if (firstOff(spineTracks(s.data, calls, steps, reset, 'no reset', null), bare) < 0) tally.bareEqual++;
          else probes.push(`${where}: with no adjustment and no reset before each apply, spine-core no longer agrees — AnimationState left a property it keyed unwritten`);
          if (firstOff(spineTracks(s.data, calls, steps, reset, 'no reset', spineWrite), got) >= 0) tally.carriedRed++;
          PLANTS.forEach(([, plant], k) => {
            if (firstOff(want, coreTracks(s.doc, calls, steps, reset, coreWrite, plant)) >= 0) plantRed[k]++;
          });
          // The positive control: only track 0 set, no mix — the single live track on the same animation, every field, bit for bit.
          for (const loop of [true, false]) {
            const state = openTracks(s.doc, { reset });
            state.setAnimation(0, base, { loop, mixDuration: 0 });
            const single = openTrack(s.doc, base, { loop, reset });
            let controlOff = exactly(state.start()) === exactly(single.first) ? -1 : 0;
            steps.forEach((dt, i) => {
              const a = state.step(dt);
              const b = single.step(dt);
              if (controlOff < 0 && exactly(a) !== exactly(b)) controlOff = i + 1;
            });
            tally.control++;
            tally.controlPoses += steps.length + 1;
            if (controlOff >= 0) probes.push(`${where}: track 0 alone on "${base}" (${loop ? 'looping' : 'held'}) differs from openTrack at pose ${controlOff}`);
          }
        }
      }
      // The refusals, each by name, on the first subject.
      const refusal = (f: () => unknown): string => {
        try {
          f();
          return '';
        } catch (err) {
          if (err instanceof CoreInputError) return err.message;
          throw err;
        }
      };
      const first = subjects[0];
      if (first !== undefined) {
        const name = first.doc.animations[0].name;
        const fresh = (): ReturnType<typeof openTracks> => openTracks(first.doc, { reset: 'setup' });
        const expect = (label: string, got: string, mustSay: string): void => {
          if (got.includes(mustSay)) tally.refusals++;
          else probes.push(`${label}: refused ${JSON.stringify(got)}, not naming ${JSON.stringify(mustSay)}`);
        };
        expect('an unknown animation', refusal(() => fresh().setAnimation(0, '__nope', { loop: true, mixDuration: 0 })), 'animation "__nope" is not one of this document\'s');
        expect('a queued unknown animation', refusal(() => fresh().addAnimation(1, '__nope', { loop: true, mixDuration: 0, delay: 0 })), 'animation "__nope" is not one of this document\'s');
        expect('a track outside the array', refusal(() => fresh().current(2 ** 32 - 1)), 'current names track 4294967295, above the last array index 4294967294');
        expect('a negative track', refusal(() => fresh().setAnimation(-1, name, { loop: true, mixDuration: 0 })), 'names track -1, not a whole number at or above 0');
        expect('a fractional track', refusal(() => fresh().setEmptyAnimation(1.5, 0)), 'names track 1.5, not a whole number at or above 0');
        expect('a non-finite mix', refusal(() => fresh().setAnimation(0, name, { loop: true, mixDuration: Number.POSITIVE_INFINITY })), 'mixDuration is Infinity, not a finite time at or above 0');
        expect('a negative mix', refusal(() => fresh().addEmptyAnimation(0, -0.1, 0)), 'mixDuration is -0.1, not a finite time at or above 0');
        expect('a non-finite delay', refusal(() => fresh().addAnimation(0, name, { loop: false, mixDuration: 0, delay: Number.NaN })), 'delay is NaN, not a finite number');
        expect('a loop that is not a boolean', refusal(() => fresh().setAnimation(0, name, { mixDuration: 0 } as unknown as { loop: boolean; mixDuration: number })), 'options.loop is undefined, not true or false');
        expect('a reset that is neither', refusal(() => openTracks(first.doc, { reset: 'never' as RawReset })), 'options.reset is "never"');
        expect('a step before start', refusal(() => fresh().step(1 / 60)), 'step 1 comes before start()');
        const twice = fresh();
        twice.start();
        expect('start twice', refusal(() => twice.start()), 'were started already');
        const nan = fresh();
        nan.setAnimation(0, name, { loop: true, mixDuration: 0 });
        nan.start();
        expect('a step of NaN', refusal(() => nan.step(Number.NaN)), 'step 1 is NaN, not a finite time at or above 0');
        if (refusal(() => nan.step(1 / 60)) !== '') probes.push('after a refused step of NaN, which moves nothing, the next step was refused too');
        // A refusal mid-step — the caller's own adjust throwing on the second step — refuses every later call, naming it.
        let calls = 0;
        const thrown = openTracks(first.doc, { reset: 'setup', adjust: () => { if (++calls === 2) throw new CoreInputError('the player refused'); } });
        thrown.setAnimation(0, name, { loop: true, mixDuration: 0 });
        thrown.start();
        thrown.step(1 / 60);
        expect('the adjust refusing mid-step', refusal(() => thrown.step(1 / 30)), 'the player refused');
        expect('a step after a mid-step refusal', refusal(() => thrown.step(1 / 60)), 'refused at step 2 (the player refused)');
        expect('a call after a mid-step refusal', refusal(() => thrown.setEmptyAnimation(0, 0.2)), 'refused at step 2 (the player refused)');
      }
      // An animation keying what the state does not mix, on the gallery row whose animations key constraint timelines.
      const walkRow = builtGreen.find((b) => b.name === 'gallery/walk');
      if (walkRow !== undefined) {
        const doc = noSkinView(readModel(readFileSync(join(walkRow.out, MODEL_DOCUMENT_FILE), 'utf8'), walkRow.name));
        const keyed = doc.animations.find((a) => a.constraints.ik.length > 0);
        const why = keyed === undefined ? '' : refusal(() => openTracks(doc, { reset: 'setup' }).setAnimation(0, keyed.name, { loop: true, mixDuration: 0 }));
        if (why.includes('keys ik constraint timelines, which the live tracks do not mix')) tally.refusals++;
        else probes.push(`gallery/walk's ik-keying animation: refused ${JSON.stringify(why)}`);
      } else probes.push('gallery/walk was not built, so the refusal of an animation keying constraint timelines was not read');
      probes.push(
        ...floorProbes(
          [
            [subjects.length, 2, `${subjects.length} subject(s)`],
            [tally.poses, 2 * subjects.length * (TRACK_STEPS + 1), `${tally.poses} pose(s) held`],
            [tally.events, 1, `${tally.events} event(s) fired`],
            [cover.mixing, 1, `${cover.mixing} step(s) with an entry mixing out`],
            [cover.held, 1, `${cover.held} step(s) with a held timeline mixing out`],
            [cover.chained, 1, `${cover.chained} step(s) with three entries chained`],
            [cover.mixEnds, 1, `${cover.mixEnds} step(s) across a mix's end`],
            [cover.wraps, 1, `${cover.wraps} step(s) across track 0's wrap`],
            [cover.queued, 1, `${cover.queued} step(s) starting a queued entry`],
            [cover.emptied, 1, `${cover.emptied} step(s) emptying a track`],
            [tally.carriedRed, tally.walks, `${tally.carriedRed} of ${tally.walks} walk(s) red with the write carried (no reset)`],
            ...PLANTS.map(([label], k): [number, number, string] => [plantRed[k], 1, `${plantRed[k]} walk(s) red with ${label}`]),
            [tally.refusals, 17, `${tally.refusals} of 17 refusal(s) by name`],
          ],
          'so the live tracks were not held where they decide',
        ),
      );
      const ok = probes.length === 0;
      say(
        'CO51_THE_LIVE_TRACKS_SET_QUEUE_MIX_AND_EMPTY_SEVERAL_TRACKS_AS_SPINE_CORES_ANIMATIONSTATE_DOES_AND_EACH_REJECTED_READING_IS_RED',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${subjects.length} subject(s) — ${roles.join('; ')}; refused whole: ${refusedRows.length === 0 ? 'none' : refusedRows.join(', ')} — ${tally.walks} walk(s) of ${TRACK_STEPS} seeded mixed step(s) under both resets: ${tally.poses} pose(s) equal to spine-core's AnimationState at tolerance 0 in every bone's world transform, drawn vertex, slot attachment and colour, the draw order and ${tally.events} event(s); ` +
            `covered — ${cover.mixing} step(s) mixing out, ${cover.held} holding, ${cover.chained} with three entries chained, ${cover.mixEnds} across a mix's end, ${cover.wraps} across track 0's wrap, ${cover.queued} starting a queued entry, ${cover.emptied} emptying a track; ${tally.orders} animation(s)' timelines in spine-core's order; ` +
            `the oracle's reset — setupPose() agreed on ${tally.setupPoseEqual} of ${tally.walks}, no reset with no adjustment on ${tally.bareEqual} of ${tally.walks}, the write carried with no reset red on ${tally.carriedRed} of ${tally.walks}; ` +
            `rejected — ${PLANTS.map(([label], k) => `${label} red on ${plantRed[k]} of ${tally.walks}`).join(', ')}; track 0 alone equal to openTrack on ${tally.control} walk(s), ${tally.controlPoses} pose(s), every field, bit for bit; ${tally.refusals} refusal(s) by name`,
        ),
        'issue #1336: a player composes a character on several tracks — a looping base, a pose held and replaced over a mix, a one-shot mixed back out, its own write on the locals — and every pose of that has to be the one spine-core\'s AnimationState poses, or the player migrating from it draws a different picture',
      );

      // --- CO52: an entry's alpha and additive blending on the live tracks, as spine-core's TrackEntry weighs and adds them --
      //
      // Issue #1344. Spine-core 4.3.13 has no `MixBlend` on a track entry: an entry adds when `TrackEntry.additive` is set (the
      // option is named after that field, a boolean), and weighs by `TrackEntry.alpha`, multiplied into the mix (`current.alpha ·
      // mix`, and `from.alpha` and `1 − mix·to.alpha` in `applyMixingFrom`'s hold). One script per subject, the same calls on
      // `AnimationState` (alpha and additive written on the entry the call returns, `getTrack(i).alpha` changed between steps) and on
      // `openTracks` (`MixOptions.alpha`/`additive`, `setAlpha`), held at tolerance 0 as CO51 holds it. Roles by structure: the pair
      // sharing the most bone rotate channels (then the most properties) is the base on track 0 and the layer on track 1 — the
      // one keying more properties layered, so the most timeline kinds are added — and a third animation (else the layer) is a
      // one-shot on track 2. The script: the layer at alpha 0.6 over the looping base, changed to 0.85, 0 and 1 mid-entry, back to
      // 0.6 and mixed out (`setEmptyAnimation`, 0.2 s); the layer set additive, mixing in over 0.2 s, then at alpha 0.6, mixed out
      // and set again additive at 0.85 while the empty mixes; an additive entry replaced by a replacing one and back over 0.2 s; an
      // additive one-shot at alpha 0.6 emptied by `addEmptyAnimation`; track 0 itself at 0.85 and back; a queued entry carrying
      // an alpha; and finally an additive entry on track 0, at alpha 1 (the runtime adds nothing there) and at 0.6. On a subject
      // with an animation keying an attachment, a second script plays it on track 0 and sets it again over itself additive, mixed
      // in over the rest of the walk: measured, in the first script a lower track's or a later entry's retained attachment always
      // decides the slot, so the reading that applies an additive entry's attachments as a plain timeline read green there on
      // every walk — it is read red only where the additive entry is all that keys the slot over the entry mixing out.
      //
      // Subjects: CO51's, and a blend probe (no gallery row keys a pair translate, scale or shear, an inherit or a two-colour
      // timeline, so the probe keys every bone timeline kind and rgba, rgba2 and alpha over setup values that are not the
      // identity). The oracle's reset is `setupPose()` — bones and slots: measured, `setupPoseBones()` alone agrees on every walk
      // but the blend probe's, where the layer's rgba2 at a partial alpha over track 0's rgba mixes the dark colour from what the
      // previous frame left, which carries in a runtime whose slots are not reset; the core poses every frame from the setup pose.
      {
        type BlendCall = { at: number; call: 'set' | 'add' | 'setEmpty' | 'addEmpty' | 'alpha'; track: number; animation: string; loop: boolean; mix: number; delay: number; alpha?: number; additive?: boolean };
        type SpineEntry = ReturnType<AnimationState['setAnimation']>;
        const blendProbes: string[] = [];
        const blendScript = (base: string, layer: string, shot: string): BlendCall[] => {
          const c = (at: number, call: BlendCall['call'], track: number, rest: Partial<BlendCall> = {}): BlendCall => ({ at, call, track, animation: '', loop: false, mix: 0, delay: 0, ...rest });
          return [
            c(0, 'set', 0, { animation: base, loop: true }),
            c(0, 'set', 1, { animation: layer, loop: true, alpha: 0.6 }),
            c(30, 'alpha', 1, { alpha: 0.85 }),
            c(45, 'alpha', 1, { alpha: 0 }),
            c(55, 'alpha', 1, { alpha: 1 }),
            c(58, 'alpha', 1, { alpha: 0.6 }),
            c(60, 'setEmpty', 1, { mix: 0.2 }),
            c(75, 'set', 1, { animation: layer, loop: true, mix: 0.2, additive: true }),
            c(100, 'alpha', 1, { alpha: 0.6 }),
            c(120, 'setEmpty', 1, { mix: 0.2 }),
            c(125, 'set', 1, { animation: layer, loop: true, mix: 0.2, additive: true, alpha: 0.85 }),
            c(140, 'set', 1, { animation: base, loop: true, mix: 0.2, alpha: 0.85 }),
            c(150, 'set', 1, { animation: layer, loop: true, mix: 0.2, additive: true }),
            c(160, 'set', 2, { animation: shot, loop: false, additive: true, alpha: 0.6 }),
            c(160, 'addEmpty', 2, { mix: 0.2 }),
            c(170, 'alpha', 0, { alpha: 0.85 }),
            c(180, 'add', 1, { animation: base, loop: true, mix: 0.3, alpha: 0.6 }),
            c(190, 'alpha', 0, { alpha: 1 }),
            c(195, 'set', 0, { animation: layer, loop: true, mix: 0.2, additive: true }),
            c(205, 'alpha', 0, { alpha: 0.6 }),
          ];
        };
        type BlendCoverage = { alphas: Set<number>; alphaSteps: number; alphaMixingOut: number; addingOverLower: number; additiveMixingIn: number; additiveMixingOut: number; additiveAndAlpha: number; additiveTrack0: number; eventsAtPartialAlpha: number; eventsAtZeroAlpha: number };
        const spineBlend = (data: SkeletonData, calls: readonly BlendCall[], steps: readonly number[], reset: RawReset, bonesOnly: boolean, cover?: BlendCoverage): Flat[] => {
          const sk = new Skeleton(data);
          const st = new AnimationState(new AnimationStateData(data));
          let events: string[] = [];
          st.addListener({
            event: (entry, ev) => {
              events.push(`${ev.data.name}@${ev.time}/${ev.intValue}/${ev.floatValue}/${ev.stringValue}`);
              if (cover !== undefined && entry.alpha === 0) cover.eventsAtZeroAlpha++;
              else if (cover !== undefined && entry.alpha < 1) cover.eventsAtPartialAlpha++;
            },
          });
          const weigh = (e: SpineEntry, c: BlendCall): void => {
            if (c.alpha !== undefined) e.alpha = c.alpha;
            if (c.additive !== undefined) e.additive = c.additive;
          };
          const callsAt = (k: number): void => {
            for (const c of calls) {
              if (c.at !== k) continue;
              if (c.call === 'set') {
                const e = st.setAnimation(c.track, c.animation, c.loop);
                e.mixDuration = c.mix;
                weigh(e, c);
              } else if (c.call === 'add') {
                const e = st.addAnimation(c.track, c.animation, c.loop, c.delay);
                e.setMixDuration(c.mix, c.delay);
                weigh(e, c);
              } else if (c.call === 'setEmpty') st.setEmptyAnimation(c.track, c.mix);
              else if (c.call === 'addEmpty') st.addEmptyAnimation(c.track, c.mix, c.delay);
              else {
                const e = st.getTrack(c.track);
                if (e === null) throw new Error(`spine-core's track ${c.track} plays nothing at step ${k}`);
                e.alpha = c.alpha ?? 1;
              }
            }
          };
          callsAt(0);
          sk.setupPose();
          if (reset === 'animation') st.apply(sk);
          sk.update(0);
          sk.updateWorldTransform(Physics.reset);
          const out = [flatSpine(sk, events)];
          steps.forEach((dt, i) => {
            events = [];
            callsAt(i + 1);
            st.update(dt);
            if (cover !== undefined) {
              const live = st.tracks.filter((e): e is SpineEntry => e !== null && e !== undefined);
              const chain = (e: SpineEntry): SpineEntry[] => {
                const l: SpineEntry[] = [];
                for (let m: SpineEntry | null = e.mixingFrom; m !== null; m = m.mixingFrom) l.push(m);
                return l;
              };
              for (const e of live) if (e.alpha < 1) cover.alphas.add(e.alpha);
              if (live.some((e) => e.alpha < 1)) cover.alphaSteps++;
              if (live.some((e) => chain(e).some((m) => m.alpha < 1))) cover.alphaMixingOut++;
              if (live.some((e) => e.additive && e.timelineMode.some((m) => (m & 3) === 0))) cover.addingOverLower++;
              if (live.some((e) => e.additive && e.mixingFrom !== null)) cover.additiveMixingIn++;
              if (live.some((e) => chain(e).some((m) => m.additive))) cover.additiveMixingOut++;
              if (live.some((e) => e.additive && e.alpha < 1)) cover.additiveAndAlpha++;
              if (st.tracks[0]?.additive === true) cover.additiveTrack0++;
            }
            if (bonesOnly) sk.setupPoseBones();
            else sk.setupPose();
            st.apply(sk);
            sk.update(dt);
            sk.updateWorldTransform(Physics.update);
            out.push(flatSpine(sk, events));
          });
          return out;
        };
        const coreBlend = (doc: CompiledDocument, calls: readonly BlendCall[], steps: readonly number[], reset: RawReset, plant: TracksPlant = {}): Flat[] => {
          const tracks = openTracks(doc, { reset }, plant);
          const weights = (c: BlendCall): { alpha?: number; additive?: boolean } => ({ ...(c.alpha === undefined ? {} : { alpha: c.alpha }), ...(c.additive === undefined ? {} : { additive: c.additive }) });
          const callsAt = (n: number): void => {
            for (const c of calls) {
              if (c.at !== n) continue;
              if (c.call === 'set') tracks.setAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix, ...weights(c) });
              else if (c.call === 'add') tracks.addAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix, delay: c.delay, ...weights(c) });
              else if (c.call === 'setEmpty') tracks.setEmptyAnimation(c.track, c.mix);
              else if (c.call === 'addEmpty') tracks.addEmptyAnimation(c.track, c.mix, c.delay);
              else tracks.setAlpha(c.track, c.alpha ?? 1);
            }
          };
          callsAt(0);
          const out = [flatCore(tracks.start())];
          steps.forEach((dt, i) => {
            callsAt(i + 1);
            out.push(flatCore(tracks.step(dt)));
          });
          return out;
        };
        // The blend probe: every bone timeline kind, an inherit and three colour kinds, over setup values off the identity.
        const blendProbe = (): Subject => {
          const bones = [
            { name: 'root' },
            { name: 'b1', parent: 'root', length: 10, rotation: 10, scaleX: 1.2 },
            { name: 'b2', parent: 'b1', length: 10, x: 10, shearY: 5, scaleY: -0.9 },
            { name: 'b3', parent: 'root', length: 8, x: -10, y: 4, scaleY: 0.8, shearX: -3 },
          ];
          type K = Record<string, number | string>;
          const anims: Array<{ name: string; bones: Record<string, Record<string, K[]>>; slots: Record<string, Record<string, K[]>> }> = [
            {
              name: 'base',
              bones: {
                b1: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 60 }], translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 10, y: -5 }] },
                b2: { scale: [{ time: 0, x: 1, y: 1 }, { time: 1, x: 1.5, y: 0.8 }], shear: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 10, y: 5 }] },
                b3: { translatex: [{ time: 0, value: 2 }, { time: 1, value: -6 }], scaley: [{ time: 0, value: 1 }, { time: 1, value: 1.4 }], shearx: [{ time: 0, value: 0 }, { time: 1, value: 12 }] },
              },
              slots: { s1: { rgba: [{ time: 0, color: 'ffffffff' }, { time: 1, color: '80ff40c0' }] } },
            },
            {
              name: 'layer',
              bones: {
                b1: { rotate: [{ time: 0.1, value: -30 }, { time: 0.6, value: 45 }], translate: [{ time: 0, x: 5, y: 5 }, { time: 0.6, x: -5, y: 10 }] },
                b2: { scale: [{ time: 0, x: 0.5, y: 2 }, { time: 0.6, x: -1.2, y: 1.1 }], shear: [{ time: 0.2, x: -8, y: 3 }, { time: 0.6, x: 4, y: -6 }] },
                b3: { translatey: [{ time: 0, value: 3 }, { time: 0.6, value: -3 }], scalex: [{ time: 0, value: 0.7 }, { time: 0.6, value: 1.3 }], sheary: [{ time: 0, value: 5 }, { time: 0.6, value: -5 }], translatex: [{ time: 0.05, value: 4 }, { time: 0.5, value: -2 }], inherit: [{ time: 0, inherit: 'noScale' }, { time: 0.3, inherit: 'normal' }] },
              },
              slots: { s1: { rgba2: [{ time: 0, light: 'ff0000ff', dark: '00ff00' }, { time: 0.6, light: '0000ff80', dark: '404040' }] } },
            },
            {
              name: 'shot',
              bones: { b2: { rotate: [{ time: 0, value: 20 }, { time: 0.8, value: -70 }] }, b3: { rotate: [{ time: 0.1, value: -15 }, { time: 0.7, value: 40 }] } },
              slots: { s1: { alpha: [{ time: 0, value: 1 }, { time: 0.8, value: 0.2 }] } },
            },
          ];
          const spineText = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [{ name: 's1', bone: 'b1', color: 'ff8080ff', dark: '102030' }], skins: [{ name: 'default', attachments: {} }], animations: Object.fromEntries(anims.map((a) => [a.name, { bones: a.bones, slots: a.slots }])) });
          const modelText = JSON.stringify({
            spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [{ name: 's1', bone: 'b1', setup: null, color: 'ff8080ff', dark: '102030' }], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }], constraints: [], events: [],
            animations: anims.map((a) => ({
              name: a.name, duration: 0,
              bones: Object.entries(a.bones).map(([b, tls]) => ({ name: b, timelines: Object.entries(tls).map(([name, keys]) => ({ name, keys })) })),
              slots: Object.entries(a.slots).map(([s, tls]) => ({ name: s, timelines: Object.entries(tls).map(([name, keys]) => ({ name, keys })) })),
              constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [],
            })),
            images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
          });
          return { label: 'the blend probe', data: loadOracleData(spineText, '', 'the tracks blend probe'), doc: readModel(modelText, 'the tracks blend probe') };
        };
        const blendSubjects: Subject[] = [...subjects, blendProbe()];
        const BLEND_PLANTS: Array<[string, TracksPlant]> = [
          ['alpha read as 1 − alpha', { alphaInverted: true }],
          ['alpha ignored', { alphaIgnored: true }],
          ['an additive entry applied as a replacing one', { additiveAsReplace: true }],
          ['an additive rotation mixed through the remembered direction', { additiveRotateRemembered: true }],
          ["an additive entry's attachments applied as a plain timeline rather than under the threshold rule", { additiveAttachmentsDirect: true }],
          ['the hold alpha blind to the alpha of the entry mixing in', { holdIgnoresEntryAlpha: true }],
          ['the holds computed as if no entry were additive', { additiveHeld: true }],
          ['an entry below alpha one half keeping no attachment', { attachmentsBelowHalfAlpha: true }],
        ];
        const bc: BlendCoverage = { alphas: new Set(), alphaSteps: 0, alphaMixingOut: 0, addingOverLower: 0, additiveMixingIn: 0, additiveMixingOut: 0, additiveAndAlpha: 0, additiveTrack0: 0, eventsAtPartialAlpha: 0, eventsAtZeroAlpha: 0 };
        const bt = { walks: 0, attachmentWalks: 0, poses: 0, events: 0, sharedRotate: 0, bonesOnlyEqual: 0, control: 0, controlPoses: 0, refusals: 0 };
        const bonesOnlyOff: string[] = [];
        const blendRed = BLEND_PLANTS.map(() => 0);
        const blendRoles: string[] = [];
        const brnd = seededRandom(134452);
        for (const s of blendSubjects) {
          const names = s.doc.animations.map((a) => a.name);
          const props = new Map(names.map((n) => [n, new Set(mixPropertyOrder(s.doc, n).flat().filter((id) => id !== 'event'))]));
          const sharedOf = (x: string, y: string, only?: string): number => [...(props.get(x) ?? [])].filter((p) => props.get(y)?.has(p) === true && (only === undefined || p.startsWith(`${only}|`))).length;
          // The roles, by structure: the pair sharing the most rotate channels, then the most properties; one animation alone pairs with itself.
          let pair: [string, string] = [names[0], names[0]];
          let best: [number, number] = [sharedOf(names[0], names[0], 'rotate'), sharedOf(names[0], names[0])];
          if (names.length > 1) best = [-1, -1];
          for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
            const score: [number, number] = [sharedOf(names[i], names[j], 'rotate'), sharedOf(names[i], names[j])];
            if (score[0] > best[0] || (score[0] === best[0] && score[1] > best[1])) [best, pair] = [score, [names[i], names[j]]];
          }
          const [layer, base] = (props.get(pair[1])?.size ?? 0) > (props.get(pair[0])?.size ?? 0) ? [pair[1], pair[0]] : pair;
          const shot = names.find((n) => n !== base && n !== layer) ?? layer;
          if (best[0] > 0) bt.sharedRotate++;
          blendRoles.push(`${s.label}: "${base}" on track 0, "${layer}" layered on track 1 (${best[0]} rotate channel(s) in common), "${shot}" the one-shot`);
          const steps = Array.from({ length: TRACK_STEPS }, () => (brnd() < 0.2 ? brnd() * 0.08 : MIXED[Math.floor(brnd() * MIXED.length)]));
          // A second script where an animation keys an attachment: it plays on track 0 and is set again over itself, additive, mixed in
          // over the rest of the walk — the one shape where nothing below keeps the slot, so the threshold rule's state decides what shows.
          const scripts: Array<[string, BlendCall[]]> = [['', blendScript(base, layer, shot)]];
          const keyer = names.find((n) => [...(props.get(n) ?? [])].some((p) => p.startsWith('attachment|')));
          if (keyer !== undefined) {
            bt.attachmentWalks += 2;
            scripts.push([`, "${keyer}" mixed into itself additive`, [
              { at: 0, call: 'set', track: 0, animation: keyer, loop: true, mix: 0, delay: 0 },
              { at: 5, call: 'set', track: 0, animation: keyer, loop: true, mix: 1000, delay: 0, additive: true },
            ]]);
          }
          for (const [scriptLabel, calls] of scripts) for (const reset of ['animation', 'setup'] as const) {
            bt.walks++;
            const where = `${s.label}${scriptLabel}, reset at the ${reset}`;
            const want = spineBlend(s.data, calls, steps, reset, false, bc);
            const got = coreBlend(s.doc, calls, steps, reset);
            bt.poses += got.length;
            bt.events += got.reduce((n, p) => n + p.events.length, 0);
            const off = firstOff(want, got);
            if (off >= 0) blendProbes.push(`${where}: pose ${off} differs from spine-core's AnimationState under the same calls, alphas and additive entries`);
            if (firstOff(spineBlend(s.data, calls, steps, reset, true), got) < 0) bt.bonesOnlyEqual++;
            else bonesOnlyOff.push(where);
            BLEND_PLANTS.forEach(([, plant], k) => {
              if (firstOff(want, coreBlend(s.doc, calls, steps, reset, plant)) >= 0) blendRed[k]++;
            });
            // The positive control: CO51's script with alpha 1 and additive false stated on every entry is today's openTracks, bit for bit.
            if (scriptLabel !== '') continue;
            const plainCalls = scriptOf(base, layer, layer, shot);
            const stated = coreBlend(s.doc, plainCalls.map((c): BlendCall => ({ ...c, ...(c.call === 'set' || c.call === 'add' ? { alpha: 1, additive: false } : {}) })), steps, reset);
            const plain = coreTracks(s.doc, plainCalls, steps, reset, null);
            bt.control++;
            bt.controlPoses += plain.length;
            const controlOff = firstOff(plain, stated);
            if (controlOff >= 0) blendProbes.push(`${where}: CO51's script with alpha 1 and additive false stated differs from it unstated at pose ${controlOff}`);
          }
        }
        // The refusals, each by name, on the first subject.
        const firstSubject = blendSubjects[0];
        const anim = firstSubject.doc.animations[0].name;
        const freshTracks = (): ReturnType<typeof openTracks> => openTracks(firstSubject.doc, { reset: 'setup' });
        const expectBlend = (label: string, got: string, mustSay: string): void => {
          if (got.includes(mustSay)) bt.refusals++;
          else blendProbes.push(`${label}: refused ${JSON.stringify(got)}, not naming ${JSON.stringify(mustSay)}`);
        };
        expectBlend('an alpha above 1', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: 1.5 })), 'setAnimation options.alpha is 1.5, not a number from 0 to 1');
        expectBlend('an alpha below 0', refusal(() => freshTracks().addAnimation(1, anim, { loop: true, mixDuration: 0, delay: 0, alpha: -0.1 })), 'addAnimation options.alpha is -0.1, not a number from 0 to 1');
        expectBlend('an alpha of NaN', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: Number.NaN })), 'options.alpha is NaN, not a number from 0 to 1');
        expectBlend('an infinite alpha', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: Number.POSITIVE_INFINITY })), 'options.alpha is Infinity, not a number from 0 to 1');
        expectBlend('a blend named rather than a boolean', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, additive: 'add' as unknown as boolean })), 'options.additive is "add", not true or false');
        expectBlend('setAlpha on a track playing nothing', refusal(() => freshTracks().setAlpha(3, 0.5)), 'setAlpha names track 3, which plays nothing');
        expectBlend('setAlpha out of range', refusal(() => {
          const t = freshTracks();
          t.setAnimation(0, anim, { loop: true, mixDuration: 0 });
          t.setAlpha(0, 2);
        }), 'setAlpha alpha is 2, not a number from 0 to 1');
        expectBlend('setAlpha on a negative track', refusal(() => freshTracks().setAlpha(-1, 0.5)), 'setAlpha names track -1, not a whole number at or above 0');
        const untouched = freshTracks();
        refusal(() => untouched.setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: 7 }));
        if (untouched.current(0) === null) bt.refusals++;
        else blendProbes.push('a setAnimation refused for its alpha set the entry anyway');
        const viewed = freshTracks();
        viewed.setAnimation(1, anim, { loop: true, mixDuration: 0, alpha: 0.6, additive: true });
        viewed.setAlpha(1, 0.85);
        const view = viewed.current(1);
        if (view !== null && view.alpha === 0.85 && view.additive) bt.refusals++;
        else blendProbes.push(`current(1) after alpha 0.6, additive and setAlpha(1, 0.85) read ${JSON.stringify(view)}`);
        blendProbes.push(
          ...floorProbes(
            [
              [bt.poses, 2 * blendSubjects.length * (TRACK_STEPS + 1), `${bt.poses} pose(s) held`],
              [bt.sharedRotate, 1, `${bt.sharedRotate} subject(s) layering over a shared rotate channel`],
              [bt.attachmentWalks, 1, `${bt.attachmentWalks} walk(s) of an attachment-keying animation mixed into itself additive`],
              [[0, 0.6, 0.85].filter((a) => bc.alphas.has(a)).length, 3, `alphas 0, 0.6 and 0.85 seen: [${[...bc.alphas].sort().join(', ')}]`],
              [bc.alphaMixingOut, 1, `${bc.alphaMixingOut} step(s) mixing out an entry below alpha 1`],
              [bc.addingOverLower, 1, `${bc.addingOverLower} step(s) adding over a lower track`],
              [bc.additiveMixingIn, 1, `${bc.additiveMixingIn} step(s) mixing an additive entry in`],
              [bc.additiveMixingOut, 1, `${bc.additiveMixingOut} step(s) mixing an additive entry out`],
              [bc.additiveAndAlpha, 1, `${bc.additiveAndAlpha} step(s) additive below alpha 1`],
              [bc.additiveTrack0, 1, `${bc.additiveTrack0} step(s) additive on track 0`],
              [bc.eventsAtPartialAlpha, 1, `${bc.eventsAtPartialAlpha} event(s) fired below alpha 1`],
              [bc.eventsAtZeroAlpha, 1, `${bc.eventsAtZeroAlpha} event(s) fired at alpha 0`],
              ...BLEND_PLANTS.map(([label], k): [number, number, string] => [blendRed[k], 1, `${blendRed[k]} walk(s) red with ${label}`]),
              [bt.refusals, 10, `${bt.refusals} of 10 refusal(s) and readings by name`],
            ],
            'so alpha and additive entries were not held where they decide',
          ),
        );
        const blendOk = blendProbes.length === 0;
        say(
          'CO52_THE_LIVE_TRACKS_WEIGH_AN_ENTRY_BY_ITS_ALPHA_AND_ADD_AN_ADDITIVE_ONE_AS_SPINE_CORES_TRACKENTRY_DOES_AND_EACH_REJECTED_READING_IS_RED',
          blendOk,
          probeDetail(
            blendOk,
            blendProbes.slice(0, 12),
            `${blendSubjects.length} subject(s) — ${blendRoles.join('; ')} — ${bt.walks} walk(s) of ${TRACK_STEPS} seeded mixed step(s) under both resets (${bt.attachmentWalks} of them an attachment-keying animation mixed into itself additive): ${bt.poses} pose(s) equal to spine-core's AnimationState at tolerance 0 in every bone's world transform, drawn vertex, slot attachment and colour, the draw order and ${bt.events} event(s); ` +
              `covered — alphas [${[...bc.alphas].sort().join(', ')}] on ${bc.alphaSteps} step(s), ${bc.alphaMixingOut} mixing out below alpha 1, ${bc.addingOverLower} adding over a lower track, ${bc.additiveMixingIn} mixing an additive entry in, ${bc.additiveMixingOut} mixing one out, ${bc.additiveAndAlpha} additive below alpha 1, ${bc.additiveTrack0} additive on track 0; ` +
              `measured — the current entry fires its events at any alpha (${bc.eventsAtPartialAlpha} below 1, ${bc.eventsAtZeroAlpha} at 0; eventThreshold 0 leaves an entry mixing out firing none, CO51), keeps its attachments at any alpha (alphaAttachmentThreshold 0; mixAttachmentThreshold 0 leaves one mixing out keeping none), and an additive entry mixing out adds at its faded alpha, never held; the oracle's reset — setupPoseBones() alone agreed on ${bt.bonesOnlyEqual} of ${bt.walks}${bonesOnlyOff.length === 0 ? '' : ` (not on ${bonesOnlyOff.join(', ')})`}; ` +
              `rejected — ${BLEND_PLANTS.map(([label], k) => `${label} red on ${blendRed[k]} of ${bt.walks}`).join(', ')}; CO51's script with alpha 1 and additive false stated equal to it unstated on ${bt.control} walk(s), ${bt.controlPoses} pose(s), every field, bit for bit; ${bt.refusals} refusal(s) and readings by name`,
          ),
          'issue #1344: a player plays the same clip at 0.6 and 0.85 of its amplitude and layers a head turn that adds to the idle\'s neck sway rather than replacing it; spine-core says both on the TrackEntry, and every pose of them has to be the one it poses',
        );
      }
    }
  });
}
