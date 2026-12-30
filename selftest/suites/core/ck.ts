import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { runOracle } from '../../support/run-oracle.ts';
import { probeDetail } from '../../support/report.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleDump,
  type OracleOptions,
  asOracleDocument,
  coreDump,
  type OracleDocument,
} from '../../../tools/pose_oracle.ts';
import { CoreInputError, gridRound, readModel } from '../../../src/core/index.ts';
import {
  constraintReachLines,
  gateBuilt,
  STEPPED_CENSUS_FIELDS,
  steppedCensusOf,
  steppedReachLines,
  type BuiltRow,
  type SteppedCensusField,
} from '../../../tools/core_gate.ts';
import { sampleTime, type TimelinePlant } from '../../../src/core/animation.ts';
import { freshStepContext, physicsState, stepPhysics, stepSchedule, type CorePhysicsRecord } from '../../../src/core/constraints_physics.ts';
import { type StepAnim, type Obj, type Keyed, type CoreContext } from './context.ts';
import { type runCc } from './cc.ts';
import { type runCq } from './cq.ts';
import { type runClAfterCorpus } from './cl.ts';

export function runCk(
  { within, pickOf, skewed, amplify }: ReturnType<typeof runCc>,
  { named, posedSkips }: ReturnType<typeof runCq>,
  { unitLists, parent, say, unit }: CoreContext,
) {

  // ===========================================================================
  // Construct 5, fourth cut (issue #956, step 2e-iv): the stepped phase of the
  // physics constraint. Each probe is one skeleton written twice — the Spine
  // file for `dumpSkeleton` and the model for `readModel` — dumped by both
  // under `--physics step --dt <s>` and compared at tolerance 0 through
  // `coreDump`. The timeline that names no constraint is `""` in the Spine
  // file and `*` in the model.
  // ===========================================================================
  const stepOptions = (dt: number, samples = 9, phase: OracleOptions['phase'] = 'grid'): OracleOptions => ({ phase, samples, skin: 'all', physics: 'step', dt });
  const stepPair = (bones: Obj[], constraints: Obj[], anims: Record<string, StepAnim>, head: Obj = {}): { spine: string; model: string } => {
    const spine = {
      skeleton: { spine: '4.3.13', ...head }, bones, slots: [], constraints, skins: [{ name: 'default', attachments: {} }],
      animations: Object.fromEntries(Object.entries(anims).map(([n, a]) => [n, { ...(a.bones ? { bones: a.bones } : {}), ...(a.physics ? { physics: a.physics } : {}) }])),
    };
    const physicsOf = (group: Keyed | undefined): Obj[] => Object.entries(group ?? {}).map(([name, tls]) => ({ name: name === '' ? '*' : name, timelines: Object.entries(tls).map(([k, keys]) => ({ name: k, keys })) }));
    const model = JSON.stringify({
      spec: 'rigc-compiled/1',
      referenceScale: typeof head.referenceScale === 'number' ? head.referenceScale : UNSTATED_REFERENCE_SCALE,
      bones: bones.map(({ inherit, skin, ...b }) => ({ ...b, ...(inherit === undefined ? {} : { inheritMode: inherit }), ...(skin === undefined ? {} : { skinRequired: skin }) })),
      slots: [], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }],
      constraints: constraints.map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })),
      events: [],
      animations: Object.entries(anims).map(([name, a]) => ({ name, duration: 0, bones: named(a.bones), slots: [], constraints: { ik: [], transform: [], path: [], physics: physicsOf(a.physics), slider: [] }, attachments: [], drawOrder: [], events: [] })),
      images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    });
    return { spine: JSON.stringify(spine), model };
  };
  const stepSpine = (pair: { spine: string }, options: OracleOptions): OracleDump => dumpSkeleton(loadOracleData(pair.spine, '', 'the step probe'), options);
  const stepCompare = (pair: { spine: string; model: string }, options: OracleOptions, plant: TimelinePlant = {}): ReturnType<typeof compareDumps> =>
    compareDumps(stepSpine(pair, options), coreDump(readModel(pair.model, 'the step probe'), options, plant), { xy: 0, m: 0 });
  const ckModels = unitLists.ckModels;
  /** A population of step probes: how many read exact (and with `plant`, how many a planted step leaves exact), the first misses named. */
  const stepPopulation = (n: number, seed: number, make: (rnd: () => number) => { pair: { spine: string; model: string }; options: OracleOptions }, plant?: TimelinePlant): { exact: number; planted: number; misses: string[]; samples: number } => {
    const rnd = seededRandom(seed);
    let exact = 0;
    let planted = 0;
    let samples = 0;
    const misses: string[] = [];
    for (let i = 0; i < n; i++) {
      const { pair, options } = make(rnd);
      ckModels.push(pair.model);
      const c = stepCompare(pair, options);
      samples += c.boneSamples;
      if (c.identical && posedSkips(c).length === 0) exact++;
      else if (misses.length < 3) misses.push(`probe ${i} (dt ${options.dt}): ${posedSkips(c).join('; ') || c.first}`);
      if (plant !== undefined && stepCompare(pair, options, plant).identical) planted++;
    }
    return { exact, planted, misses, samples };
  };
  /** A planted step, in a copy: each record rewritten before `stepPhysics` steps it. */
  const plantedRecord = (rewrite: (r: CorePhysicsRecord) => CorePhysicsRecord): TimelinePlant => ({ physicsStep: (r, w, length, ctx) => stepPhysics(rewrite(r), w, length, ctx) });
  /** A planted step, in a copy: what remains of the step's time dropped after every update. */
  const REMAINDER_DROPPED: TimelinePlant = {
    physicsStep: (r, w, length, ctx) => {
      const moved = stepPhysics(r, w, length, ctx);
      physicsState(ctx, r.name).remaining = 0;
      return moved;
    },
  };
  const STEP_DTS = [1 / 60, 1 / 30, 1 / 120];
  /** A one-constraint probe: a (maybe reflecting, sheared) parent swung and moved, the constrained bone and a child, both amplified; `constraint` the physics fields; the dt among `STEP_DTS` or a random one. */
  const oneStepProbe = (rnd: () => number, constraint: Obj, physics?: Record<string, Obj[]>, global?: Record<string, Obj[]>): { pair: { spine: string; model: string }; options: OracleOptions } => {
    const R = within(rnd);
    const pick = pickOf(rnd);
    const p = { name: 'p', parent: 'root', x: R(-50, 50), y: R(-50, 50), rotation: R(-180, 180) };
    const b: Obj = { name: 'b', parent: 'p', x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 80) };
    if (rnd() < 0.3) b.inherit = 'onlyTranslation';
    const bones = [{ name: 'root' }, rnd() < 0.5 ? skewed(rnd, p) : p, rnd() < 0.5 ? skewed(rnd, b) : b, { name: 'c', parent: 'b', x: R(5, 30), y: R(-10, 10), rotation: R(-90, 90) }, ...amplify('b'), ...amplify('c')];
    const swing: Keyed = { p: { translate: [{ time: 0, x: R(-60, 60), y: R(-60, 60) }, { time: R(0.2, 0.6), x: R(-60, 60), y: R(-60, 60), ...(rnd() < 0.3 ? { curve: 'stepped' } : {}) }, { time: 1, x: R(-60, 60), y: R(-60, 60) }], ...(rnd() < 0.5 ? { rotate: [{ time: 0, value: R(-90, 90) }, { time: R(0.3, 0.9), value: R(-90, 90) }] } : {}) } };
    const tl: Keyed = {};
    if (physics !== undefined) tl.k = physics;
    if (global !== undefined) tl[''] = global;
    const anims = { a: { bones: swing, ...(Object.keys(tl).length > 0 ? { physics: tl } : {}) } };
    return { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', ...constraint }], anims), options: stepOptions(pick([...STEP_DTS, R(0.005, 0.05)]), 9, pick(['grid', 'irr'])) };
  };
  /**
   * One setting's random value, inside the range its row of `docs/AUTHORING.md` §4.4 admits — but for
   * `damping`, whose draw, rounded to three places, can land on 1, which that row stopped admitting with
   * issue #1422. These are poser probes, not gate verdicts, and the runtime plays 1, so it stays drawn.
   */
  const settingValue = (rnd: () => number, f: string): number => {
    const R = within(rnd);
    const pick = pickOf(rnd);
    return f === 'fps' ? pick([24, 30, 45, 120]) : f === 'mass' ? R(0.2, 3) : f === 'damping' ? R(0, 1) : f === 'limit' ? R(10, 300) : f === 'mix' ? R(0.05, 1.5) : f === 'inertia' ? R(0, 1) : f === 'strength' ? R(1, 300) : R(-50, 50);
  };
  /** Components on at random, at least one of them. */
  const someComponents = (rnd: () => number): Obj => {
    const R = within(rnd);
    const pick = pickOf(rnd);
    const c: Obj = {};
    for (const f of ['x', 'y', 'rotate', 'scaleX', 'shearX']) if (rnd() < 0.5) c[f] = pick([1, R(0.05, 2)]);
    if (Object.keys(c).length === 0) c[pick(['x', 'y', 'rotate', 'scaleX', 'shearX'])] = 1;
    return c;
  };

  // --- CK01: readModel reads a physics constraint's settings and its timelines, and refuses each plant by name --
  if (parent) {
    const probes: string[] = [];
    const bones: Obj[] = [{ name: 'root' }, { name: 'b', parent: 'root', length: 10 }];
    const stated: Obj = { type: 'physics', name: 'all', bone: 'b', x: 0.5, y: 1, rotate: 1, scaleX: 0.25, shearX: 2, limit: 40, fps: 45, inertia: 0.3, strength: 70, damping: 0.6, mass: 3, wind: 2, gravity: -4, mix: 0.8, inertiaGlobal: true, mixGlobal: true, scaleY: 'volume' };
    const pair = stepPair(bones, [{ type: 'physics', name: 'none', bone: 'b' }, stated], { a: { physics: { all: { inertia: [{ time: 0, value: 0.2 }], mass: [{ time: 0.5, value: 2 }], reset: [{ time: 0.25 }] }, '': { mix: [{ time: 0.1, value: 0.5 }] } } } });
    ckModels.push(pair.model);
    const spine = stepSpine(pair, stepOptions(1 / 60, 2));
    const core = coreDump(readModel(pair.model), stepOptions(1 / 60, 2));
    if (JSON.stringify(core.physics) !== JSON.stringify(spine.physics)) probes.push(`the physics block reads ${JSON.stringify(core.physics)}, spine-core's ${JSON.stringify(spine.physics)}`);
    const doc = readModel(pair.model);
    const keyed = doc.animations[0].constraints.physicsKeyed ?? [];
    if (JSON.stringify(keyed.map((t) => `${t.name}.${t.kind}`)) !== JSON.stringify(['all.inertia', 'all.mass', 'all.reset', '*.mix'])) probes.push(`the timelines read ${JSON.stringify(keyed.map((t) => `${t.name}.${t.kind}`))}`);
    const base = JSON.parse(pair.model) as Obj;
    const plant = (label: string, edit: (anim: Obj) => void, expected: string): void => {
      const copy = JSON.parse(JSON.stringify(base)) as { animations: Obj[] };
      edit(copy.animations[0]);
      const why = coreRefusal(JSON.stringify(copy));
      if (!why.includes(expected)) probes.push(`${label}: refused with ${JSON.stringify(why.slice(0, 200))}, not naming ${JSON.stringify(expected)}`);
    };
    const tls = (anim: Obj): Obj[] => ((anim.constraints as Obj).physics as Obj[]);
    plant('a timeline of an unknown kind', (a) => ((tls(a)[0].timelines as Obj[])[0].name = 'spin'), '"spin" is not a physics timeline');
    plant('a timeline naming no physics constraint', (a) => (tls(a)[0].name = 'ghost'), '"ghost" is not a physics constraint of this document');
    plant('a reset key stating a value', (a) => (((tls(a)[0].timelines as Obj[])[2].keys as Obj[])[0].value = 1), 'field "value" is not one this reader knows');
    plant('a kind keyed twice', (a) => (tls(a)[0].timelines as Obj[]).push({ name: 'inertia', keys: [{ time: 0, value: 1 }] }), '"inertia" is keyed twice');
    plant('a value spelled as a string', (a) => (((tls(a)[0].timelines as Obj[])[0].keys as Obj[])[0].value = '0.2'), 'value is "0.2", not a finite number');
    const ok = probes.length === 0;
    say(
      'CK01_READ_MODEL_READS_EACH_PHYSICS_SETTING_AND_TIMELINE_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `a constraint stating nothing and one stating every setting, flag and mode: the core's physics block equal to spine-core's (the parser's value for every field left out — limit 5000, fps 60, inertia 0.5, strength 100, damping 0.85, mass 1, mix 1); four timelines read in order, the one naming no constraint as "*"; five plants each refused naming its path`),
      'issue #956: the stepped phase reads every setting the record states and the parser\'s value for every one it does not, so the block the oracle dumps is the core\'s input, compared field by field; a timeline the reader does not know is a value the step would not pose',
    );
  }

  // --- CK02: the simplest spring steps as computed by hand, and as spine-core steps it at three dt --
  if (parent) {
    const probes: string[] = [];
    const bones = [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 50 }];
    const pair = stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 60, y: 0 }] } } } });
    ckModels.push(pair.model);
    // By hand, at fps 60 and dt 1/60, the parent one unit further each step: the first update after the reset gains
    // (previous − now)·inertia = −0.5 and shows it (the lag's weight is 1 when nothing remains), so the bone is at 1 − 0.5;
    // the second shows that offset after one spring step, v = 0.5·100/60, plus the next −0.5.
    const first = 1 - 0.5;
    const second = 2 + (-0.5 + ((0.5 * 100) / 60) / 60 - 0.5);
    const fine = stepSpine(pair, stepOptions(1 / 60, 61));
    const at = (doc: OracleDocument, i: number): number | null => (doc.animations?.[0].samples[i].bones?.find((r) => r[0] === 'b')?.[1] ?? null) as number | null;
    const core = coreDump(readModel(pair.model), stepOptions(1 / 60, 61));
    if (at(fine, 1) !== gridRound(first) || at(core, 1) !== gridRound(first)) probes.push(`one step: spine-core ${at(fine, 1)}, the core ${at(core, 1)}, by hand ${gridRound(first)}`);
    if (at(fine, 2) !== gridRound(second) || at(core, 2) !== gridRound(second)) probes.push(`two steps: spine-core ${at(fine, 2)}, the core ${at(core, 2)}, by hand ${gridRound(second)}`);
    const trajectories: string[] = [];
    for (const dt of [1 / 60, 1 / 30, 0.025]) {
      const c = stepCompare(pair, stepOptions(dt));
      if (!c.identical) probes.push(`dt ${dt}: ${c.first}`);
      trajectories.push(String(at(stepSpine(pair, stepOptions(dt)), 1)));
    }
    if (new Set(trajectories).size !== 3) probes.push(`the three dt read [${trajectories.join(', ')}] at 0.125 s: the step's schedule did not move the pose`);
    const ok = probes.length === 0;
    say(
      'CK02_THE_SIMPLEST_SPRING_STEPS_AS_COMPUTED_BY_HAND_AND_AS_SPINE_CORE_STEPS_IT',
      ok,
      probeDetail(ok, probes, `an x spring under a parent moving sixty units a second: ${gridRound(first)} after one step and ${gridRound(second)} after two, by hand and in both dumps; at dt 1/60, 1/30 and 0.025 three trajectories (${trajectories.join(', ')} at 0.125 s), each exact`),
      'issue #956: the first rule to measure was the simplest spring, one flag at the parser\'s settings — its first two steps derive by hand from the header\'s rules, and dt decides how often the animated parent is re-posed under the integrator, so three dt must read three poses',
    );
  }

  // --- CK03: the schedule steps as the oracle walks it, counted by hand --
  if (parent) {
    const probes: string[] = [];
    // A one-second animation, nine grid samples an eighth apart: at dt 1/60 seven steps before each sample and one to it,
    // at 0.05 two and one, at 0.2 none and one; the first sample, at 0, is the reset pose and takes none.
    const cases: Array<[number, number[]]> = [[1 / 60, [0, 8, 8, 8, 8, 8, 8, 8, 8]], [0.05, [0, 3, 3, 3, 3, 3, 3, 3, 3]], [0.2, [0, 1, 1, 1, 1, 1, 1, 1, 1]]];
    for (const [dt, want] of cases) {
      const got = stepSchedule('grid', 1, 9, dt).map((x) => x.length);
      if (JSON.stringify(got) !== JSON.stringify(want)) probes.push(`dt ${dt}: [${got.join(', ')}], by hand [${want.join(', ')}]`);
    }
    const last = stepSchedule('grid', 1, 9, 0.05).map((x) => x[x.length - 1]);
    if (last.slice(1).some((t, i) => t !== sampleTime('grid', 1, i + 1, 9))) probes.push(`a sample's last step is not its own time: [${last.join(', ')}]`);
    const ok = probes.length === 0;
    say(
      'CK03_THE_SCHEDULE_STEPS_AS_THE_ORACLE_WALKS_IT_COUNTED_BY_HAND',
      ok,
      probeDetail(ok, probes, `${cases.length} dt over nine grid samples of one second, each count as by hand, every sample's last step its own time`),
      'issue #956: the gate states the steps between two samples, so the schedule that counts them is held to a count made by hand from the oracle\'s header',
    );
  }

  // --- CK04: each component steps as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const lines: string[] = [];
    let samples = 0;
    const shapes: Array<[string, Obj]> = [['x', { x: 1 }], ['y', { y: 1 }], ['rotate', { rotate: 1 }], ['scaleX', { scaleX: 1 }], ['shearX', { shearX: 1 }], ['rotate and shearX', { rotate: 0.7, shearX: 0.5 }], ['a negative shearX beside rotate', { rotate: 1, shearX: -0.4 }], ['scaleX under rotate', { scaleX: 1, rotate: 0.5 }], ['all five', { x: 1, y: 0.8, rotate: 1, scaleX: 0.6, shearX: 0.4 }]];
    const N = 30;
    for (const [label, comps] of shapes) {
      const run = stepPopulation(N, 95601 + shapes.findIndex((s) => s[0] === label), (rnd) => oneStepProbe(rnd, comps), plantedRecord((r) => ({ ...r, mix: r.mix * 0.9 })));
      samples += run.samples;
      if (run.exact !== N) probes.push(`${label}: ${run.exact} of ${N} exact — ${run.misses.join('; ')}`);
      if (run.planted === N) probes.push(`${label}: the mix scaled by 0.9 left every probe exact`);
      lines.push(`${label} ${run.exact}/${N} (${N - run.planted} red planted)`);
    }
    const ok = probes.length === 0;
    say(
      'CK04_EACH_COMPONENT_STEPS_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${lines.join(', ')} — parents reflecting and sheared, bones amplified, dt among 1/60, 1/30, 1/120 and one between 0.005 and 0.05, grid and irr (${samples} bone-samples)`),
      'issue #956: each component follows its own rule — the origin for x and y, the tip for the rotation, the shear and the scale, with the shown pose between two fixed steps — and a component read the wrong way reads a different pose',
    );
  }

  // --- CK05: a probe per setting: each steps as spine-core does, and scaled in a copy reads another pose --
  if (parent) {
    const probes: string[] = [];
    const lines: string[] = [];
    const SETTINGS: Array<[string, (r: CorePhysicsRecord) => CorePhysicsRecord]> = [
      ['inertia', (r) => ({ ...r, inertia: r.inertia * 0.9 })],
      ['strength', (r) => ({ ...r, strength: r.strength * 0.9 })],
      ['damping', (r) => ({ ...r, damping: r.damping * 0.9 })],
      ['mass', (r) => ({ ...r, massInverse: r.massInverse * 0.9 })],
      ['wind', (r) => ({ ...r, wind: r.wind * 0.9 })],
      ['gravity', (r) => ({ ...r, gravity: r.gravity * 0.9 })],
      ['mix', (r) => ({ ...r, mix: r.mix * 0.9 })],
      ['limit', (r) => ({ ...r, limit: r.limit * 0.9 })],
      ['fps', (r) => ({ ...r, step: r.step * 0.9 })],
    ];
    const N = 25;
    SETTINGS.forEach(([f, rewrite], i) => {
      const run = stepPopulation(N, 95611 + i, (rnd) => oneStepProbe(rnd, { ...someComponents(rnd), [f]: settingValue(rnd, f) }), plantedRecord(rewrite));
      if (run.exact !== N) probes.push(`${f}: ${run.exact} of ${N} exact — ${run.misses.join('; ')}`);
      if (run.planted === N) probes.push(`${f} scaled by 0.9: every probe still exact`);
      lines.push(`${f} ${run.exact}/${N} (${N - run.planted} red scaled)`);
    });
    const ok = probes.length === 0;
    say(
      'CK05_EACH_SETTING_STEPS_AS_SPINE_CORE_DOES_AND_SCALED_IN_A_COPY_READS_ANOTHER_POSE',
      ok,
      probeDetail(ok, probes, `a probe per setting, each varied alone over random components: ${lines.join(', ')}`),
      'issue #956: a probe per parameter at tolerance 0 — each setting enters the step at its own place (the spring, the decay, the clamp, the fixed step), and each scaled in a copy must be seen',
    );
  }

  // --- CK06: each physics timeline, the one naming no constraint and the reset, pose as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const lines: string[] = [];
    const KINDS = ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix'];
    const N = 20;
    const setupOf = new Map<string, CorePhysicsRecord>();
    const ignoreTimelines: TimelinePlant = { physicsStep: (r, w, length, ctx) => stepPhysics(setupOf.get(r.name) ?? r, w, length, ctx) };
    KINDS.forEach((f, i) => {
      const keys = (rnd: () => number): Obj[] => [{ time: within(rnd)(0, 0.4), value: settingValue(rnd, f === 'mix' ? 'mix' : f) }, { time: within(rnd)(0.5, 1), value: settingValue(rnd, f) }];
      let planted = 0;
      let exact = 0;
      const misses: string[] = [];
      const rnd = seededRandom(95621 + i);
      for (let k = 0; k < N; k++) {
        const global = rnd() < 0.3;
        const comps = someComponents(rnd);
        const { pair, options } = oneStepProbe(rnd, { ...comps, ...(global ? { [`${f}Global`]: true } : {}) }, global ? undefined : { [f]: keys(rnd) }, global ? { [f]: keys(rnd) } : undefined);
        ckModels.push(pair.model);
        const c = stepCompare(pair, options);
        if (c.identical) exact++;
        else if (misses.length < 3) misses.push(`probe ${k}: ${c.first}`);
        setupOf.clear();
        for (const x of readModel(pair.model).constraints) if (x.record?.kind === 'physics') setupOf.set(x.name, x.record);
        if (stepCompare(pair, options, ignoreTimelines).identical) planted++;
      }
      if (exact !== N) probes.push(`${f}: ${exact} of ${N} exact — ${misses.join('; ')}`);
      if (planted === N) probes.push(`${f}: the timelines ignored left every probe exact`);
      lines.push(`${f} ${exact}/${N}`);
    });
    // A mass key read directly rather than blended from setup: a parent thrown 3e11 units reads the last place.
    const thrown = stepPair([{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 10 }], [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, limit: 1e15, mass: 0.3 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0, curve: 'stepped' }, { time: 0.1, x: 3e11, y: -2e11 }] } }, physics: { k: { mass: [{ time: 0, value: 0.7 }, { time: 1, value: 0.91 }] } } } });
    ckModels.push(thrown.model);
    const t = stepCompare(thrown, stepOptions(1 / 60, 30, 'irr'));
    if (!t.identical) probes.push(`a mass key under a thrown parent: ${t.first}`);
    // reset (issue #960): the step that crosses the key resets, so at the key the bone shows no offset — its pose is the unstepped one; before it and after it, it jiggles.
    const bones = [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 40 }];
    const reset = stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, rotate: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { k: { reset: [{ time: 0.5 }] } } } });
    ckModels.push(reset.model);
    const stepped = stepSpine(reset, stepOptions(1 / 60));
    const none = stepSpine(reset, { phase: 'grid', samples: 9, skin: 'all', physics: 'none', dt: null });
    const bRow = (d: OracleDump, i: number): string => JSON.stringify(d.animations[0].samples[i].bones.find((r) => r[0] === 'b'));
    const held = bRow(stepped, 4) === bRow(none, 4);
    const moved = [1, 2, 3, 5, 6, 7, 8].every((i) => bRow(stepped, i) !== bRow(none, i));
    if (!held || !moved) probes.push(`a reset key at 0.5: the stepped bone ${held ? '' : 'moved at the key '}${moved ? '' : 'held still before or after it'}`);
    const rc = stepCompare(reset, stepOptions(1 / 60));
    if (!rc.identical) probes.push(`the reset probe: ${rc.first}`);
    const globalReset = stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, rotate: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { '': { reset: [{ time: 0.3 }] } } } });
    ckModels.push(globalReset.model);
    const gc = stepCompare(globalReset, stepOptions(1 / 30));
    if (!gc.identical) probes.push(`a reset naming no constraint: ${gc.first}`);
    // A constraint muted from 0 and keyed live at 0.3: at mix 0 it does nothing, its clock included, and it starts pending.
    const muted = stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, rotate: 1, mix: 0 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { k: { mix: [{ time: 0, value: 0, curve: 'stepped' }, { time: 0.3, value: 1 }] } } } });
    ckModels.push(muted.model);
    const MUTED_PLANTS: Array<[string, TimelinePlant]> = [
      ['a muted constraint reading its clock', { physicsStep: (r, w, length, ctx) => {
        if (r.mix === 0) {
          physicsState(ctx, r.name).lastTime = ctx.time;
          return false;
        }
        return stepPhysics(r, w, length, ctx);
      } }],
      ['a constraint never updated not pending', { physicsStep: (r, w, length, ctx) => {
        if (!ctx.states.has(r.name)) physicsState(ctx, r.name).pending = false;
        return stepPhysics(r, w, length, ctx);
      } }],
    ];
    const mc = stepCompare(muted, stepOptions(1 / 60, 12, 'irr'));
    if (!mc.identical) probes.push(`a constraint muted to 0.3: ${mc.first}`);
    for (const [label, plant] of MUTED_PLANTS) if (stepCompare(muted, stepOptions(1 / 60, 12, 'irr'), plant).identical) probes.push(`${label}, in a copy: still exact`);
    const ok = probes.length === 0;
    say(
      'CK06_EACH_PHYSICS_TIMELINE_THE_ONE_NAMING_NO_CONSTRAINT_AND_THE_RESET_POSE_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${lines.join(', ')} — each keyed on the constraint or, flagged global, on the timeline naming none, and each red with the timelines ignored in a copy; a mass key under a parent thrown 3e11 units exact; a reset key at 0.5 putting the bone at its unstepped pose at the key and at no other sample, exact, and one naming no constraint exact; a constraint muted to 0.3 exact, and red in a copy that lets it read its clock at mix 0 or starts it not pending`),
      'issue #956: a timeline blends from the setup value (the difference from the value itself is a unit in the last place, which a thrown parent reads), a mass key states the inverse\'s inverse, and a reset key resets on the one step that crosses it, as a player applies the animation (issue #960; until then the oracle applied it from 0 at every step and the key reset at every step from it on)',
    );
  }

  // --- CK07: a random population of physics constraints among ik and transform, skins and two animations, steps as spine-core does --
  unit('CK07', () => {
    const probes: string[] = [];
    const rnd = seededRandom(95631);
    const R = within(rnd);
    const pick = pickOf(rnd);
    const N = 150;
    let exact = 0;
    let planted = 0;
    let samples = 0;
    for (let i = 0; i < N; i++) {
      const bones: Obj[] = [{ name: 'root' }];
      for (let j = 1; j <= 6; j++) {
        const b: Obj = { name: `b${j}`, parent: j === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
        if (rnd() < 0.3) Object.assign(b, { scaleX: pick([1, -1]) * R(0.3, 2), scaleY: pick([1, -1]) * R(0.3, 2), shearX: R(-30, 30), shearY: R(-30, 30) });
        if (rnd() < 0.2) b.inherit = 'onlyTranslation';
        bones.push(b);
      }
      const names = bones.slice(1).map((b) => b.name as string);
      bones.push(...amplify(names[names.length - 1]), ...amplify(names[2]));
      const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
      const below = (top: string, n: string): boolean => {
        for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
        return false;
      };
      const constraints: Obj[] = [];
      const physics: Keyed = {};
      for (let k = 0, n = 1 + Math.floor(rnd() * 5); k < n; k++) {
        const kind = k === 0 ? 'physics' : pick(['physics', 'physics', 'ik', 'transform']);
        if (kind === 'physics') {
          const c: Obj = { type: 'physics', name: `k${k}`, bone: pick(names), ...someComponents(rnd) };
          for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'limit', 'fps']) if (rnd() < 0.4) c[f] = settingValue(rnd, f);
          for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix']) if (rnd() < 0.3) c[`${f}Global`] = true;
          if (rnd() < 0.1) c.skin = true;
          constraints.push(c);
          if (rnd() < 0.6) {
            const tl: Record<string, Obj[]> = {};
            for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'reset']) if (rnd() < 0.3) tl[f] = f === 'reset' ? [{ time: R(0.05, 0.95) }] : [{ time: R(0, 0.4), value: settingValue(rnd, f), ...(rnd() < 0.3 ? { curve: 'stepped' } : {}) }, { time: R(0.5, 1), value: settingValue(rnd, f) }];
            if (Object.keys(tl).length > 0) physics[c.name as string] = tl;
          }
        } else if (kind === 'ik') {
          const b = pick(names);
          const targets = names.filter((n) => n !== b && !below(b, n));
          if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
        } else {
          const b = pick(names);
          const sources = names.filter((n) => n !== b && !below(b, n));
          if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { rotate: { to: { rotate: {} } } }, ...(rnd() < 0.4 ? { localTarget: true } : {}) });
        }
      }
      if (rnd() < 0.5) physics[''] = { [pick(['inertia', 'strength', 'damping', 'wind', 'gravity', 'mix'])]: [{ time: R(0, 0.4), value: R(0.1, 1) }, { time: R(0.5, 1), value: R(0.1, 1) }] };
      const anims: Record<string, StepAnim> = {
        a: { bones: { [pick(names)]: { rotate: [{ time: 0, value: R(-90, 90) }, { time: 1, value: R(-90, 90) }] }, [pick(names)]: { translate: [{ time: 0, x: R(-30, 30), y: R(-30, 30) }, { time: R(0.2, 0.8), x: R(-30, 30), y: R(-30, 30) }, { time: 1, x: 0, y: 0 }] } }, ...(Object.keys(physics).length > 0 ? { physics } : {}) },
        b: { bones: { [pick(names)]: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: R(-50, 50), y: R(-50, 50) }] } } },
      };
      const pair = stepPair(bones, constraints, anims);
      ckModels.push(pair.model);
      const options = stepOptions(pick([...STEP_DTS, R(0.005, 0.05)]), 9, pick(['grid', 'irr']));
      const c = stepCompare(pair, options);
      samples += c.boneSamples;
      if (c.identical && posedSkips(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${posedSkips(c).join('; ') || c.first}`);
      if (stepCompare(pair, options, REMAINDER_DROPPED).identical) planted++;
    }
    if (planted === N) probes.push('the remainder dropped in a copy left every probe exact');
    const ok = probes.length === 0 && exact === N;
    say(
      'CK07_A_RANDOM_POPULATION_OF_PHYSICS_CONSTRAINTS_AMONG_IK_AND_TRANSFORM_STEPS_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} rigs exact at tolerance 0 (${samples} bone-samples) — one to five constraints each, physics with random components, settings, flags and timelines, some skin-required, ik and world- and local-space transforms among them, the timeline naming no constraint, two animations, parents reflecting and sheared, bones normal or onlyTranslation; ${N - planted} red with the remainder dropped in a copy`),
      'issue #956: the rules hold together in the update order, a physics constraint re-posing what later ones read. The bones are normal or onlyTranslation because the other three modes are posed by ./world.ts to the grid but not to the bit, and a step amplifies a last-bit difference (src/core/constraints_physics.ts, *What is not exact*)',
    );
  });

  if (parent) {
    const refusal = (run: () => unknown): string => {
      try {
        run();
        return 'accepted';
      } catch (err: unknown) {
        return err instanceof CoreInputError ? err.message : String(err);
      }
    };
    const bones = [{ name: 'root' }];
    const setup = (fields: Obj = {}) => stepPair(bones, [{ type: 'physics', name: 'spring', bone: 'root', x: 1, ...fields }], {});
    const parsed = readModel(setup().model).constraints[0].record;
    if (parsed?.kind !== 'physics') throw new Error('the physics refusal probe did not read its setup');
    const world = () => ({ a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 });

    const stepProbes: string[] = [];
    const checkSetup = (record: CorePhysicsRecord) => {
      const ctx = freshStepContext();
      const why = refusal(() => stepPhysics(record, world(), 1, ctx));
      const expected = `physics constraint "spring": step is ${record.step}, expected a finite number greater than 0`;
      if (!why.startsWith(expected) || ctx.states.size !== 0) stepProbes.push(expected + ', got ' + why + ' with ' + ctx.states.size + ' states');
    };
    for (const fps of [-60, 0]) {
      const record = readModel(setup({ fps }).model).constraints[0].record;
      if (record?.kind !== 'physics' || !Object.is(record.step, 1 / fps)) stepProbes.push(`setup reader lost step ${1 / fps} before A23 could read it`);
      else checkSetup(record);
    }
    checkSetup({ ...parsed, step: 0 });
    checkSetup({ ...parsed, step: NaN });
    const active = stepPhysics({ ...parsed, massInverse: -1 }, world(), 1, freshStepContext());
    const muted = freshStepContext();
    if (!active || stepPhysics({ ...parsed, mix: 0 }, world(), 1, muted) || muted.states.size !== 0) {
      stepProbes.push('finite signed inverse mass or the muted no-op changed');
    }

    for (const { step, remaining, x, scaleX, velocity } of [
      // The first subtraction progresses by one ulp and the second rounds away.
      { step: Number.EPSILON / 2, remaining: 1.5 + Number.EPSILON, x: 1, scaleX: 0, velocity: 'xVelocity' },
      { step: Number.MIN_VALUE, remaining: 1, x: 0, scaleX: 1, velocity: 'scaleVelocity' },
    ] as const) {
      const ctx = freshStepContext();
      ctx.phase = 'update';
      const state = physicsState(ctx, parsed.name);
      state.pending = false;
      state.remaining = remaining;
      // Stop a regressed loop before it can hang the suite.
      let writes = 0;
      let latest = state[velocity];
      Object.defineProperty(state, velocity, {
        get: () => latest,
        set: (value: number) => {
          if (++writes > 4) throw new Error('probe stopped a non-progressing integrator');
          latest = value;
        },
      });
      const stalled = x > 0 ? 1.5 : remaining;
      const why = refusal(() => stepPhysics({ ...parsed, step, x, scaleX }, world(), 1, ctx));
      const expected = 'physics constraint "spring": subtracting step ' + step + ' from remaining time ' + stalled + ' gave ' + stalled + ', expected a strictly smaller remainder';
      if (why !== expected) stepProbes.push(velocity + ' got ' + why + ', expected ' + expected);
    }
    say(
      'CK16_THE_PHYSICS_STEP_REFUSES_UNUSABLE_SETTINGS_AND_NONPROGRESS_BY_NAME',
      stepProbes.length === 0,
      probeDetail(stepProbes.length === 0, stepProbes, 'four invalid steps and stalled subtraction in both integrators refused by name, authored setup reciprocals still available to A23, finite signed inverse mass and valid muted pose accepted'),
      'issue #1956 protects integration at the step boundary, including a remainder that stalls after an earlier subtraction advanced it',
    );

    const scheduleProbes: string[] = [];
    for (const dt of [0, -0.125, Infinity, -Infinity, NaN]) {
      // An empty schedule lets a missing guard fail the assertion without spinning.
      const why = refusal(() => stepSchedule('grid', 1, 0, dt));
      const expected = 'physics step schedule: dt is ' + dt + ', expected a finite number greater than 0';
      if (why !== expected) scheduleProbes.push('dt ' + dt + ': ' + why);
    }
    const schedule = stepSchedule('grid', 0.5, 3, 0.1875);
    if (JSON.stringify(schedule) !== JSON.stringify([[], [0.1875, 0.25], [0.4375, 0.5]])) scheduleProbes.push('valid interval gave ' + JSON.stringify(schedule));
    say(
      'CK17_THE_PHYSICS_SCHEDULE_REFUSES_NONPOSITIVE_AND_NONFINITE_INTERVALS_BY_NAME',
      scheduleProbes.length === 0,
      probeDetail(scheduleProbes.length === 0, scheduleProbes, 'five invalid intervals refused even for an empty schedule, and a valid interval still reaches each sample with a short final step'),
      'issue #1956 requires a finite positive sampling interval before building a schedule',
    );

    const timelineProbes: string[] = [];
    const withKeys = (physics: Keyed) => stepPair(bones, [{ type: 'physics', name: 'spring', bone: 'root', x: 1 }], { a: { physics } }).model;
    const overflow = Number.MAX_VALUE;
    for (const { kind, key, field, value, rounded } of [
      { kind: 'reset', key: { time: overflow }, field: 'time', value: overflow, rounded: Infinity },
      { kind: 'wind', key: { time: overflow, value: 1 }, field: 'time', value: overflow, rounded: Infinity },
      { kind: 'wind', key: { time: 0, value: overflow }, field: 'value', value: overflow, rounded: Infinity },
      { kind: 'wind', key: { time: 0, value: -overflow }, field: 'value', value: -overflow, rounded: -Infinity },
    ]) {
      const why = coreRefusal(withKeys({ spring: { [kind]: [key] } }));
      const expected = '"' + kind + '".keys[0]: physics constraint "spring" ' + field + ' ' + value + ' rounds to ' + rounded + ', expected a finite float32 ' + field;
      if (!why.includes(expected)) timelineProbes.push('expected ' + expected + ', got ' + why);
    }
    const maxFloat32 = 2 ** 128 - 2 ** 104;
    const roundDown = maxFloat32 + 2 ** 102;
    const collision = 1 + Number.EPSILON;
    const legal = withKeys({
      spring: { wind: [{ time: 1, value: roundDown }, { time: collision, value: Number.MIN_VALUE }] },
      '': { wind: [{ time: 0, value: -roundDown }] },
    });
    const keyed = readModel(legal).animations[0].constraints.physicsKeyed ?? [];
    const [namedWind, globalWind] = keyed;
    if (keyed.length !== 2 || namedWind?.name !== 'spring' || globalWind?.name !== '*'
      || namedWind.keys.length !== 2 || namedWind.keys[0].time !== 1 || namedWind.keys[1].time !== 1
      || namedWind.keys[1].stated?.time !== collision || namedWind.keys[0].values[0] !== maxFloat32
      || namedWind.keys[1].values[0] !== 0 || globalWind.keys[0]?.values[0] !== -maxFloat32) {
      timelineProbes.push('legal wildcard overlap, rounded time collision or finite endpoint values changed');
    }
    say(
      'CK18_PHYSICS_TIMELINES_REFUSE_FLOAT32_OVERFLOW_AND_KEEP_FINITE_ROUNDINGS',
      timelineProbes.length === 0,
      probeDetail(timelineProbes.length === 0, timelineProbes, 'overflowing reset and parameter times and both signs of overflowing value refused by key path, finite saturation rounding, underflow, equal rounded times and wildcard overlap accepted'),
      'issue #1956 judges finiteness after float32 conversion and keeps the existing order rule on stated times',
    );
  }

  return { stepOptions, plantedRecord, REMAINDER_DROPPED, stepPair, ckModels, stepSpine, oneStepProbe, someComponents, stepCompare, settingValue, STEP_DTS };
}

export function runCkAfterCorpus(
  { unit, built, say, parent, rows, NOTHING_HELD, work }: CoreContext,
  { plantedRecord, REMAINDER_DROPPED, stepPair, ckModels, stepOptions, stepSpine }: ReturnType<typeof runCk>,
  { amplify }: ReturnType<typeof runCc>,
  { EMPTY_GROUPS }: ReturnType<typeof runClAfterCorpus>,
): void {

  // --- CK09: a setting scaled, or the remainder dropped, in a copy turns exactly the rows declaring physics red --
  unit('CK09', () => {
    const probes: string[] = [];
    const declares = (b: BuiltRow): boolean => existsSync(join(b.out, MODEL_DOCUMENT_FILE)) && readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).constraints.some((c) => c.kind === 'physics');
    const using = built.filter(declares).map((b) => b.name).sort();
    const PLANTS: Array<[string, TimelinePlant]> = [
      ['every strength × 0.9', plantedRecord((r) => ({ ...r, strength: r.strength * 0.9 }))],
      ['every inertia × 0.9', plantedRecord((r) => ({ ...r, inertia: r.inertia * 0.9 }))],
      ['the remainder dropped', REMAINDER_DROPPED],
    ];
    const lines: string[] = [];
    for (const [label, plant] of PLANTS) {
      const red = gateBuilt(built, plant).filter((r) => r.stepped?.verdict === 'DIFF').map((r) => r.name).sort();
      if (red.length === 0 || JSON.stringify(red) !== JSON.stringify(using)) probes.push(`${label}: red on [${red.join(', ')}], the rows declaring physics are [${using.join(', ')}]`);
      lines.push(`${label} ${red.length} of ${built.length} red`);
    }
    const ok = probes.length === 0;
    say(
      'CK09_A_SETTING_SCALED_OR_THE_REMAINDER_DROPPED_IN_A_COPY_TURNS_EXACTLY_THE_ROWS_DECLARING_PHYSICS_RED',
      ok,
      probeDetail(ok, probes, `over the ${built.length} tree rows, ${using.length} declaring physics: ${lines.join('; ')}`),
      'issue #380 §5: a construct is admitted when its planted difference turns the gate red on exactly the rows using it — one setting scaled, and the fixed step\'s remainder not carried from one update to the next',
    );
  });

  // --- CK10: the stepped census counts a hand-made document as computed by hand --
  if (parent) {
    const probes: string[] = [];
    const pair = stepPair([{ name: 'root' }, { name: 'a', parent: 'root' }, { name: 'b', parent: 'a' }], [
      { type: 'physics', name: 'one', bone: 'a', x: 1, rotate: -1, strength: 50, mass: 2 },
      { type: 'physics', name: 'two', bone: 'b', rotate: 1, scaleX: 1, mix: 0, fps: 30, skin: true },
      { type: 'physics', name: 'three', bone: 'b', shearX: 0.5, limit: 100, wind: 1 },
    ], { a: { physics: { one: { mix: [{ time: 0, value: 0 }, { time: 1, value: 1 }], reset: [{ time: 0.5 }] }, '': { gravity: [{ time: 0, value: 1 }] } } } });
    const c = steppedCensusOf(pair.model);
    // By hand: x once, rotate once (the negative one is off), scaleX once, shearX once, one negative component;
    // strength, mass, mix, fps, limit and wind each once off the parser's value; mix, reset and gravity keyed, the gravity
    // on the timeline naming none; a mix of 0 at rest (two) and keyed (one); "two" and "three" share b, which is below a.
    const expected: Partial<Record<SteppedCensusField, number>> = {
      x: 1, y: 0, rotate: 1, scaleX: 1, shearX: 1, componentNegative: 1, inertia: 0, strength: 1, damping: 0, mass: 1, wind: 1, gravity: 0, mix: 1, limit: 1, fps: 1,
      'timeline.mix': 1, 'timeline.reset': 1, 'timeline.gravity': 1, 'timeline.global': 1, 'timeline.inertia': 0, mixZero: 2, sameBone: 2, chain: 2, skin: 1,
    };
    for (const [f, n] of Object.entries(expected)) if (c[f as SteppedCensusField] !== n) probes.push(`${f}: counted ${c[f as SteppedCensusField]}, by hand ${n}`);
    const ok = probes.length === 0;
    say(
      'CK10_THE_STEPPED_CENSUS_COUNTS_A_HAND_MADE_DOCUMENT_AS_COMPUTED_BY_HAND',
      ok,
      probeDetail(ok, probes, `${Object.keys(expected).length} stepped census fields of a three-constraint document counted as by hand`),
      'issue #956: a census that miscounts turns a HOLE into a REACH in silence — held on a document whose every count is computed by hand',
    );
  }

  // --- CK11: every stepped field no compared row reaches is a HOLE by name, and a CK probe reaches it --
  if (parent) {
    const probes: string[] = [];
    const lines = steppedReachLines(rows);
    const holes = lines.filter((l) => l.startsWith('  HOLE')).map((l) => l.slice('  HOLE  stepped '.length).split(':')[0]);
    const reached = Object.fromEntries(STEPPED_CENSUS_FIELDS.map((f) => [f, 0])) as Record<SteppedCensusField, number>;
    for (const text of ckModels) {
      const c = steppedCensusOf(text);
      for (const f of STEPPED_CENSUS_FIELDS) reached[f] += c[f];
    }
    const unreached = holes.filter((h) => reached[h as SteppedCensusField] === 0);
    if (unreached.length > 0) probes.push(`HOLE(s) no CK probe reaches: ${unreached.join(', ')}`);
    if (lines.length !== STEPPED_CENSUS_FIELDS.length) probes.push(`${lines.length} reach line(s) for ${STEPPED_CENSUS_FIELDS.length} field(s)`);
    if (constraintReachLines(rows).some((l) => l.includes('physics.stepped'))) probes.push('the constraints\' census still names the stepped phase a HOLE');
    const ok = probes.length === 0;
    say(
      'CK11_EVERY_STEPPED_FIELD_NO_COMPARED_ROW_REACHES_IS_A_HOLE_BY_NAME_AND_A_CK_PROBE_REACHES_IT',
      ok,
      probeDetail(ok, probes, `${holes.length} HOLE(s) over the rows stepped — ${holes.join(', ') || 'none'} — each reached by the CK probes at tolerance 0; the probes' census: ${STEPPED_CENSUS_FIELDS.map((f) => `${f} ${reached[f]}`).join(', ')}`),
      'issue #956: the physics.stepped HOLE of issue #938 is replaced by a reach census per component, setting and timeline, and what the corpus does not reach is named and held by a probe instead',
    );
  }

  // --- CK12: the stepped core dump is written twice to the byte from the command line --
  if (parent) {
    const probes: string[] = [];
    let detail = NOTHING_HELD;
    const physicsRow = built.find((b) => existsSync(join(b.out, MODEL_DOCUMENT_FILE)) && readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).constraints.some((c) => c.kind === 'physics'));
    if (physicsRow !== undefined) {
      const outs = ['a', 'b'].map((x) => join(work, `stepped-core-${x}.json`));
      for (const out of outs) {
        const run = runOracle(['dump', '--core', join(physicsRow.out, MODEL_DOCUMENT_FILE), '--out', out, '--physics', 'step', '--dt', '1/30']);
        if (run.status !== 0) probes.push(`dump --core --physics step exited ${run.status}: ${run.stderr.trim().slice(0, 200)}`);
      }
      const same = outs.every((o) => existsSync(o)) && readFileSync(outs[0]).equals(readFileSync(outs[1]));
      if (!same) probes.push('two stepped core dumps of one document differ in their bytes, or one was not written');
      const doc = existsSync(outs[0]) ? asOracleDocument(JSON.parse(readFileSync(outs[0], 'utf8')), outs[0]) : null;
      if (doc !== null && (doc.options.physics !== 'step' || doc.options.dt !== 1 / 30)) probes.push(`options read ${JSON.stringify(doc.options)}`);
      if (doc !== null && (doc.physics === null || doc.physics.length === 0)) probes.push('the physics block is absent from the stepped dump');
      detail = `${physicsRow.name}: dumped twice under --physics step --dt 1/30 to the byte, options.dt 1/30 exactly, the physics block written`;
    }
    const ok = probes.length === 0;
    say(
      'CK12_THE_STEPPED_CORE_DUMP_IS_WRITTEN_TWICE_TO_THE_BYTE_FROM_THE_COMMAND_LINE',
      ok,
      probeDetail(ok, probes, detail),
      'issue #956: the core poses --physics step, which it refused by name before; determinism is a contract, and a walk that read a clock or an unordered state would differ between two runs',
    );
  }

  // --- CK13: a skin-required physics constraint steps exactly when a skin lists it, and the unlisted reading in a copy goes red --
  if (parent) {
    const probes: string[] = [];
    const KINDS = ['ik', 'transform', 'path', 'physics', 'slider'];
    const listed = (skins: Array<{ name: string; bones?: string[]; physics?: string[] }>, boneSkin: boolean): { spine: string; model: string } => {
      const bones = [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', x: 10, length: 40, ...(boneSkin ? { skin: true } : {}) }, ...amplify('b')];
      const keys = [{ time: 0, x: 0, y: 0 }, { time: 1, x: 60, y: 20 }];
      const c = { type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, rotate: 1, skin: true };
      const spine = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [], constraints: [c], skins: skins.map((k) => ({ name: k.name, ...(k.bones ? { bones: k.bones } : {}), ...(k.physics ? { physics: k.physics } : {}), attachments: {} })), animations: { a: { bones: { p: { translate: keys } } } } });
      const model = JSON.stringify({
        spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE,
        bones: bones.map(({ skin, ...b }) => ({ ...b, ...(skin === true ? { skinRequired: true } : {}) })),
        slots: [], skins: skins.map((k) => ({ name: k.name, bones: k.bones ?? [], constraints: Object.fromEntries(KINDS.map((x) => [x, x === 'physics' ? (k.physics ?? []) : []])), attachments: {} })),
        constraints: [{ kind: 'physics', name: 'k', declaredIn: 'rig', bone: 'b', x: 1, y: 1, rotate: 1, skin: true }], events: [],
        animations: [{ name: 'a', duration: 0, bones: [{ name: 'p', timelines: [{ name: 'translate', keys }] }], slots: [], ...EMPTY_GROUPS }],
        images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
      });
      return { spine, model };
    };
    const unlisted: TimelinePlant = { constraints: (rs) => rs.map((r) => (r.kind === 'physics' ? { ...r, listedBySkin: false } : r)) };
    const cases: Array<[string, Array<{ name: string; bones?: string[]; physics?: string[] }>, boolean, boolean]> = [
      ['named by no skin', [{ name: 'default' }, { name: 's1' }], false, false],
      ['named by a second skin', [{ name: 'default' }, { name: 's1', physics: ['k'] }], false, true],
      ['named by the default skin', [{ name: 'default', physics: ['k'] }], false, true],
      ['a skin naming its skin-required bone, not it', [{ name: 'default' }, { name: 's1', bones: ['b'] }], true, false],
      ['a skin naming its skin-required bone and it', [{ name: 'default' }, { name: 's1', bones: ['b'], physics: ['k'] }], true, true],
    ];
    const lines: string[] = [];
    for (const [label, skins, boneSkin, steps] of cases) {
      const pair = listed(skins, boneSkin);
      ckModels.push(pair.model);
      const options = stepOptions(1 / 60);
      const spine = stepSpine(pair, options);
      const still = stepSpine({ spine: pair.spine.replace('"rotate":1,"skin":true', '"rotate":1,"skin":true,"mix":0') }, options);
      const moved = JSON.stringify(spine.animations) !== JSON.stringify(still.animations);
      if (moved !== steps) probes.push(`${label}: spine-core ${moved ? 'stepped' : 'did not step'} it`);
      const c = compareDumps(spine, coreDump(readModel(pair.model), options), { xy: 0, m: 0 });
      if (!c.identical) probes.push(`${label}: ${c.first}`);
      const red = !compareDumps(spine, coreDump(readModel(pair.model), options, unlisted), { xy: 0, m: 0 }).identical;
      if (red !== steps) probes.push(`${label}: the unlisted reading in a copy ${red ? 'went red' : 'stayed exact'}`);
      lines.push(`${label} ${moved ? 'stepped' : 'inert'}`);
    }
    const ok = probes.length === 0;
    say(
      'CK13_A_SKIN_REQUIRED_PHYSICS_CONSTRAINT_STEPS_EXACTLY_WHEN_A_SKIN_LISTS_IT',
      ok,
      probeDetail(ok, probes, `under --skin all --physics step: ${lines.join(', ')} — each exact in the core, and the reading "skin: true never steps" planted in a copy red on exactly the listed probes`),
      'issue #956, the commander\'s private-corpus finding: two rows DIFF because the core left skin-required physics constraints inert; the rule inherited from issue #938 was measured under Physics.none, where a physics constraint applies nothing either way. Measured under the step, a skin\'s constraints list decides',
    );
  }
}
