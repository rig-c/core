import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnimationState, AnimationStateData, Physics, Skeleton } from '@esotericsoftware/spine-core';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleOptions,
  uvSourceOf,
  coreDump,
  compareWalkDocuments,
  coreWalkDocument,
  spineWalkDocument,
} from '../../../tools/pose_oracle.ts';
import { readModel, type CompiledDocument, underSkin, underNoSkin } from '../../../src/core/index.ts';
import {
  STEPPED_OPTIONS,
  type BuiltRow,
  walkBuilt,
  SLIDER_PHYSICS_PROBES,
  sliderPhysicsPair,
  sliderPhysicsShape,
  type SliderPhysicsShape,
  buildSpineSkeleton,
  noSkinClass,
  noSkinProbeBuilds,
  noSkinRun,
} from '../../../tools/core_gate.ts';
import { type TimelinePlant } from '../../../src/core/animation.ts';
import { physicsScopeCases } from '../../../tools/physics_scope_cases.ts';
import { type SolverRules } from '../../../src/core/constraints.ts';
import { poseRawAnimation } from '../../../src/core/raw.ts';
import { noSkinSeedSkeleton } from './co-additive.ts';
import { type CoreContext } from './context.ts';

export function runCoPhysics(
  { unit, work, NOSKIN_SEED_ATLAS, built, say }: CoreContext,
): void {

  unit('CO29+CO30', () => {
    // ===========================================================================
    // No skin set (issue #1051): what a fresh skeleton whose `setSkin` was never
    // called shows over a document with skins and no `default` one, and over a
    // `default` skin naming skin-required members — `underNoSkin`, posed through
    // `noSkinView` by `render`, A10's walk and the model side of `validate()`.
    // ===========================================================================
    const noSkinWork = join(work, 'noskin');
    const NOSKIN_MODES = ['none', 'plain', 'members'] as const;
    const NOSKIN_N = 90;
    const noSkinRnd = seededRandom(105101);
    const noSkinPopulation: BuiltRow[] = [
      ...noSkinProbeBuilds(join(noSkinWork, 'probes')),
      ...Array.from({ length: NOSKIN_N }, (_v, i) => buildSpineSkeleton(`noskin seed ${i} (${NOSKIN_MODES[i % 3]})`, noSkinSeedSkeleton(noSkinRnd, NOSKIN_MODES[i % 3]), NOSKIN_SEED_ATLAS, join(noSkinWork, `seed${i}`))),
    ];
    const noSkinDocs = new Map(noSkinPopulation.filter((b) => b.exits.every((e) => e === 0)).map((b) => [b.name, readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name)] as const));

    // --- CO29: the no-skin view poses the probes and a seeded population as spine-core does, grid, raw, stepped, unposed and walked --
    {
      const probes: string[] = [];
      for (const b of noSkinPopulation) if (b.exits.some((e) => e !== 0)) probes.push(`${b.name} did not build: ${readFileSync(join(b.out, '..', 'refused.txt'), 'utf8').trim().slice(0, 200)}`);
      const rows = [...noSkinPopulation.filter((b) => noSkinDocs.has(b.name)).map((b) => noSkinRun(b.name, b.out, true))];
      for (const r of rows) if (r.verdict !== 'IDENTICAL') probes.push(`${r.name}: ${r.verdict} — ${r.why}`);
      const walks = walkBuilt(noSkinPopulation.filter((b) => noSkinDocs.has(b.name)));
      for (const w of walks) if (w.verdict !== 'IDENTICAL') probes.push(`${w.name} walked: ${w.verdict} — ${w.why}`);
      // The tree's own rows in the class, posed the same way — none on a corpus whose every row has a plain default skin, which is said, not passed.
      const corpus = built.filter((r) => r.exits.every((e) => e === 0) && existsSync(join(r.out, MODEL_DOCUMENT_FILE))).filter((r) => noSkinClass(readModel(readFileSync(join(r.out, MODEL_DOCUMENT_FILE), 'utf8'))) !== null);
      for (const r of corpus.map((b) => noSkinRun(b.name, b.out, true))) if (r.verdict !== 'IDENTICAL') probes.push(`${r.name}: ${r.verdict} — ${r.why}`);
      // What the population reaches, off the documents: each class, and each construct the rule separates.
      const docs = [...noSkinDocs.values()];
      const byClass = (k: string | null): number => docs.filter((d) => noSkinClass(d) === k).length;
      const fallback = (d: CompiledDocument): CompiledDocument['skins'][number] | undefined => d.skins.find((k) => k.name === 'default');
      const writers = (d: CompiledDocument): Set<string> => new Set(d.constraints.flatMap((c) => (c.record !== undefined && 'bones' in c.record ? (c.record.bones as string[]) : [])));
      const reach = {
        defaultBones: docs.reduce((n, d) => n + (fallback(d)?.bones.length ?? 0), 0),
        defaultConstraints: docs.reduce((n, d) => n + Object.values(fallback(d)?.constraints ?? {}).reduce((m, l) => m + l.length, 0), 0),
        written: docs.reduce((n, d) => n + d.bones.filter((b) => b.skinRequired === true && writers(d).has(b.name)).length, 0),
        unwritten: docs.reduce((n, d) => n + d.bones.filter((b) => b.skinRequired === true && !writers(d).has(b.name)).length, 0),
        parents: docs.reduce((n, d) => n + d.bones.filter((b) => b.skinRequired !== true && d.bones.some((p) => p.name === b.parent && p.skinRequired === true)).length, 0),
        namedOnly: docs.reduce((n, d) => n + d.slots.filter((sl) => sl.setup !== null && fallback(d)?.attachments[sl.name]?.[sl.setup] === undefined && d.skins.some((k) => k.attachments[sl.name]?.[sl.setup as string] !== undefined)).length, 0),
      };
      const sum = (f: (r: (typeof rows)[number]) => number): number => rows.reduce((n, r) => n + f(r), 0);
      const walked = walks.reduce((n, w) => n + (w.comparison?.poses ?? 0), 0);
      const history = walks.reduce((n, w) => n + (w.comparison?.historyNumbers ?? 0), 0);
      probes.push(
        ...floorProbes(
          [
            [byClass('no default skin'), NOSKIN_N / 3, `${byClass('no default skin')} document(s) with skins and no default one`],
            [byClass('a default skin naming skin-required members'), NOSKIN_N / 3, `${byClass('a default skin naming skin-required members')} with a default skin naming skin-required members`],
            [byClass(null), NOSKIN_N / 3, `${byClass(null)} with a plain default skin`],
            [reach.defaultBones, 1, `${reach.defaultBones} skin-required bone(s) a default skin names`],
            [reach.defaultConstraints, 1, `${reach.defaultConstraints} skin-required constraint(s) a default skin lists`],
            [reach.written, 1, `${reach.written} skin-required bone(s) a constraint writes`],
            [reach.unwritten, 1, `${reach.unwritten} skin-required bone(s) no constraint writes`],
            [reach.parents, 1, `${reach.parents} bone(s) that are not skin-required under one that is`],
            [reach.namedOnly, 1, `${reach.namedOnly} slot(s) whose setup placeholder only a named skin fills`],
            [sum((r) => r.unposed?.boneSamples ?? 0), 1, 'unposed bone-samples compared to the bit'],
            [history, 1, `${history} HISTORY number(s) on the walk (issue #979's class, counted apart)`],
          ],
          'so the no-skin rule was not held where it separates one reading from another',
        ),
      );
      const ok = probes.length === 0;
      say(
        'CO29_THE_NO_SKIN_VIEW_POSES_THE_PROBES_AND_A_SEEDED_POPULATION_AS_SPINE_CORE_DOES_WITH_NO_SKIN_SET',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${rows.length} build(s) — the three probes and ${NOSKIN_N} seeded skeletons rebuilt through ingest and compile, ${byClass('no default skin')} with skins and no default one, ${byClass('a default skin naming skin-required members')} whose default names skin-required members, ${byClass(null)} with a plain default — ` +
            `posed with no skin set by both dumpers under --raw at tolerance 0: every block, the stepped run and the unposed bones IDENTICAL over ${sum((r) => r.boneSamples)} bone-sample(s), ${sum((r) => r.slotRows)} slot row(s), ${sum((r) => r.attachmentRows)} setup attachment row(s), ${sum((r) => r.unposed?.boneSamples ?? 0)} unposed bone-sample(s) to the bit (${sum((r) => r.inactive)} bone(s) inactive at setup); ` +
            `A10's walk identical on every one over ${walked} pose(s), ${history} HISTORY number(s) counted apart; reached: ${reach.defaultBones} skin-required bone(s) and ${reach.defaultConstraints} constraint(s) a default skin names, ${reach.written} skin-required bone(s) a constraint writes and ${reach.unwritten} none does, ${reach.parents} bone(s) under a skin-required one, ${reach.namedOnly} slot(s) only a named skin fills; ` +
            `${corpus.length} tree row(s) in the class${corpus.length === 0 ? ' (every tree row has a plain default skin, so the probes and the seeds are the reading)' : ''}`,
        ),
        'issue #1051: the core refused to pose with no skin set over a document with skins and no default one, and over a default skin naming skin-required members, because that view was not measured; measured, a fresh skeleton applies no skin\'s bones or constraints — the default skin\'s included — and resolves every slot through the default skin alone, or through nothing',
      );
    }

    // --- CO30: each reading the no-skin measurement rejected, planted in the view, turns exactly the builds it reads red --
    {
      const probes: string[] = [];
      const read: string[] = [];
      const emptied = (k: CompiledDocument['skins'][number], what: 'bones' | 'constraints' | 'both'): CompiledDocument['skins'][number] => ({
        ...k,
        bones: what === 'constraints' ? k.bones : [],
        constraints: what === 'bones' ? k.constraints : { ik: [], transform: [], path: [], physics: [], slider: [] },
      });
      const fallbackOf = (m: CompiledDocument): CompiledDocument['skins'][number] | undefined => m.skins.find((k) => k.name === 'default');
      /** The document's default skin with `what` kept and the rest emptied, posed as the named skin it is — or the measured view where there is no default skin. */
      const asDefault = (what: 'bones' | 'constraints' | 'both') => (m: CompiledDocument): CompiledDocument => {
        if (fallbackOf(m) === undefined) return underNoSkin(m);
        const keep = what === 'both' ? null : what === 'bones' ? 'constraints' : 'bones';
        return underSkin({ ...m, skins: m.skins.map((k) => (k.name === 'default' && keep !== null ? emptied(k, keep) : k)) }, 'default');
      };
      const firstNamed = (m: CompiledDocument): CompiledDocument['skins'][number] | undefined => m.skins.find((k) => k.name !== 'default');
      const plants: Array<[string, (m: CompiledDocument) => CompiledDocument, (d: CompiledDocument) => boolean, boolean]> = [
        // Every skin-required bone posed as active, as if the flag were not read with no skin set.
        ['a skin-required bone posed as active', (m) => underNoSkin({ ...m, bones: m.bones.map(({ skinRequired: _flag, ...b }) => b) }), (d) => d.bones.some((b) => b.skinRequired === true), true],
        // The default skin's bones applied with no skin set, its constraints not.
        ["the default skin's bones activated", asDefault('bones'), (d) => (fallbackOf(d)?.bones.length ?? 0) > 0, true],
        // The default skin's constraints applied with no skin set, its bones not — red only where an applied one moves the pose.
        ["the default skin's constraints applied", asDefault('constraints'), (d) => Object.values(fallbackOf(d)?.constraints ?? {}).some((l) => l.length > 0), false],
        // The reading the refusal stood in for: no skin set read as the default skin, both lists applied.
        ['no skin set read as the default skin', asDefault('both'), (d) => noSkinClass(d) === 'a default skin naming skin-required members', true],
        // A slot resolved through the first named skin as well, as if the runtime fell back to the first skin where there is no default.
        ['a slot showing what the first named skin gives it', (m) => {
          const first = firstNamed(m);
          return first === undefined ? underNoSkin(m) : underSkin({ ...m, skins: m.skins.map((k) => (k === first ? emptied(k, 'both') : k)) }, first.name);
        }, (d) => {
          const first = firstNamed(d);
          return first !== undefined && d.slots.some((sl) => sl.setup !== null && first.attachments[sl.name]?.[sl.setup] !== undefined);
        }, true],
      ];
      const population = noSkinPopulation.filter((b) => noSkinDocs.has(b.name));
      for (const [label, view, reads, exact] of plants) {
        const red: string[] = [];
        const predicted = population.filter((b) => reads(noSkinDocs.get(b.name) as CompiledDocument)).map((b) => b.name);
        for (const b of population) {
          const r = noSkinRun(b.name, b.out, true, (m) => view(m));
          if (r.verdict !== 'IDENTICAL') red.push(b.name);
        }
        const outside = red.filter((n) => !predicted.includes(n));
        const quiet = predicted.filter((n) => !red.includes(n));
        if (red.length === 0) probes.push(`${label}: no build turned red`);
        if (outside.length > 0) probes.push(`${label}: red on [${outside.slice(0, 4).join(', ')}], which do not read it`);
        if (exact && quiet.length > 0) probes.push(`${label}: [${quiet.slice(0, 4).join(', ')}] read it and stayed green`);
        read.push(`${label} → ${red.length} of ${predicted.length} reading it red`);
      }
      // The walk under the reading the refusal stood in for: red only on the documents whose default skin names members.
      const walkRed: string[] = [];
      for (const b of population) {
        const pair = ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE].map((f) => readFileSync(join(b.out, f), 'utf8'));
        const c = compareWalkDocuments(spineWalkDocument(loadOracleData(pair[0], pair[1], b.name)), coreWalkDocument(readModel(pair[2], b.name), undefined, {}, {}, asDefault('both')));
        if (c.first !== null) walkRed.push(b.name);
      }
      const walkOutside = walkRed.filter((n) => noSkinClass(noSkinDocs.get(n) as CompiledDocument) !== 'a default skin naming skin-required members');
      if (walkRed.length === 0) probes.push('no skin set read as the default skin, on the walk: no walk turned red');
      if (walkOutside.length > 0) probes.push(`no skin set read as the default skin, on the walk: red on [${walkOutside.slice(0, 4).join(', ')}], whose default skin names nothing`);
      read.push(`the same on A10's walk → ${walkRed.length} walk(s) red, every one a default skin naming members`);
      const ok = probes.length === 0;
      say(
        'CO30_EACH_NO_SKIN_READING_THE_MEASUREMENT_REJECTED_PLANTED_IN_THE_VIEW_TURNS_ONLY_THE_BUILDS_READING_IT_RED',
        ok,
        probeDetail(ok, probes, `over ${population.length} build(s) — CO29's probes and seeds, posed with no skin set under --raw at tolerance 0: ${read.join('; ')}; each red only where the document reads what the plant changes (a skin-required bone, a default skin naming one or a constraint, a slot only the first named skin fills), and every one reading it red but the applied constraints, which are red only where one moves the pose`),
        'issue #1051: a view held equal on a population is a measurement only while each wrong reading is seen to differ on it — the bones a skin-required flag switches off, the default skin\'s two lists, and the skins a slot is resolved through are each one plant',
      );
    }
  });

  unit('CO31+CO32', () => {
    // --- CO31 and CO32: a slider's physics keys under the step (issue #1049) --
    //
    // Until issue #1049 the core applied none of a slider's physics keys, and on the selftest's own
    // builds where a dial's animation keys `wind` or `gravity` of a constraint after it the bones left
    // spine-core from the third step; a probe with a slot on the physics bone drew wrong frames through
    // `render` with no refusal. The rule (`./src/core/constraints_slider.ts`, *Its physics timelines*)
    // is held here on the core_gate probe rows and a seeded population, on all three stepped entries:
    // A10's looping walk, `render`'s recipe on the raw entry (60 and 12 fps), and the oracle's stepped
    // grid under `--raw`, every number at tolerance 0.
    const SLIDER_PHYSICS_N = 150;
    const sliderPhysicsRigs = (() => {
      const rnd = seededRandom(104901);
      return [
        ...SLIDER_PHYSICS_PROBES.map(([label, shape]) => ({ where: `probe "${label}"`, shape })),
        ...Array.from({ length: SLIDER_PHYSICS_N }, (_v, i) => ({ where: `slider-physics rig ${i}`, shape: sliderPhysicsShape(rnd) })),
      ].map((r) => ({ ...r, pair: sliderPhysicsPair(r.shape) }));
    })();
    /** Every key a slider's animation holds on a physics timeline, with the slider's own flags. */
    const sliderPhysicsKeys = (shape: SliderPhysicsShape): Array<{ slider: string; additive: boolean; kind: string; target: string; before: boolean }> =>
      shape.sliders.flatMap((s) =>
        (shape.animations.find((a) => a.name === s.animation)?.physics ?? []).map((k) => ({
          slider: s.name,
          additive: s.fields.additive === true,
          kind: k.kind,
          target: k.name,
          // A named constraint updating before the slider: what the slider writes is not read this pass.
          before: k.name !== '*' && shape.order.indexOf(k.name) < shape.order.indexOf(s.name),
        })),
      );
    const STEPPED_RAW: OracleOptions = { ...STEPPED_OPTIONS, raw: true };
    const PHYSICS_FIELDS = ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const;
    /** spine-core's side of one rig on the three entries, taken once: the walk, each render frame's bones, the stepped grid. */
    const sliderPhysicsSpine = sliderPhysicsRigs.map((r) => {
      const data = loadOracleData(r.pair.spine, '', r.where);
      const frames: Array<{ animation: string; fps: number; bones: number[][] }> = [];
      for (const fps of [60, 12]) {
        for (const anim of data.animations) {
          const n = Math.round(anim.duration * fps) + 3;
          const skeleton = new Skeleton(data);
          const state = new AnimationState(new AnimationStateData(data));
          state.setAnimation(0, anim.name, false);
          skeleton.setupPose();
          const bones: number[][] = [];
          for (let i = 0; i <= n; i++) {
            if (i > 0) {
              state.update(1 / fps);
              state.apply(skeleton);
              skeleton.update(1 / fps);
              skeleton.updateWorldTransform(Physics.update);
            } else {
              state.apply(skeleton);
              skeleton.update(0);
              skeleton.updateWorldTransform(Physics.reset);
            }
            bones.push(skeleton.bones.flatMap((b) => PHYSICS_FIELDS.map((f) => b.appliedPose[f])));
          }
          frames.push({ animation: anim.name, fps, bones });
        }
      }
      return { walk: spineWalkDocument(data), frames, grid: dumpSkeleton(data, STEPPED_RAW) };
    });
    /** The core's side of rig `k` against spine-core's, under `plant`: the first difference on any entry, or null, with what was compared. */
    const sliderPhysicsRun = (k: number, plant: TimelinePlant = {}): { first: string | null; walkPoses: number; frames: number; numbers: number } => {
      const r = sliderPhysicsRigs[k];
      const spine = sliderPhysicsSpine[k];
      const model = readModel(r.pair.model, r.where);
      const walk = compareWalkDocuments(spine.walk, coreWalkDocument(model, undefined, plant));
      let first = walk.first === null ? null : `${r.where} walk: ${walk.first}`;
      let numbers = walk.numbers;
      const doc = underSkin(model, 'default');
      for (const f of spine.frames) {
        const poses = poseRawAnimation(doc, f.animation, new Array<number>(f.bones.length - 1).fill(1 / f.fps), plant);
        poses.forEach((p, i) => {
          const ours = p.bones.flatMap((b) => PHYSICS_FIELDS.map((x) => b[x]));
          numbers += ours.length;
          const at = ours.findIndex((v, j) => !Object.is(v, f.bones[i][j]));
          if (at >= 0) first ??= `${r.where} render ${f.fps} fps "${f.animation}" frame ${i}: bone "${p.bones[Math.floor(at / 6)].name}" ${PHYSICS_FIELDS[at % 6]} ${f.bones[i][at]} in spine-core, ${ours[at]} in the core`;
        });
      }
      const grid = compareDumps(spine.grid, coreDump(model, STEPPED_RAW, plant, uvSourceOf('', r.pair.model)), { xy: 0, m: 0 });
      if (!grid.identical) first ??= `${r.where} stepped grid: ${grid.first}`;
      return { first, walkPoses: walk.poses, frames: spine.frames.reduce((n, f) => n + f.bones.length, 0), numbers };
    };
    const sliderPhysicsClean = sliderPhysicsRigs.map((_r, k) => sliderPhysicsRun(k));
    {
      const probes: string[] = [];
      let exact = 0;
      const sum = { walkPoses: 0, frames: 0, numbers: 0 };
      sliderPhysicsClean.forEach((c) => {
        for (const key of Object.keys(sum) as Array<keyof typeof sum>) sum[key] += c[key];
        if (c.first === null) exact++;
        else if (probes.length < 12) probes.push(c.first);
      });
      const keys = sliderPhysicsRigs.map((r) => sliderPhysicsKeys(r.shape));
      const rigsWith = (f: (k: ReturnType<typeof sliderPhysicsKeys>[number], shape: SliderPhysicsShape) => boolean): number => keys.filter((list, i) => list.some((k) => f(k, sliderPhysicsRigs[i].shape))).length;
      const reach: Array<[number, string]> = [
        [rigsWith((k) => k.kind !== 'reset' && !k.before), 'a slider keying a constraint that updates after it'],
        [rigsWith((k) => k.kind !== 'reset' && k.before), 'a slider keying a constraint that updates before it'],
        [rigsWith((k) => k.additive && (k.kind === 'wind' || k.kind === 'gravity')), 'an additive slider keying wind or gravity'],
        [rigsWith((k) => k.additive && !['wind', 'gravity', 'reset'].includes(k.kind)), 'an additive slider keying a value that does not add'],
        [rigsWith((k) => !k.additive && k.kind !== 'reset'), 'a slider that is not additive'],
        [rigsWith((k) => k.kind === 'mass'), 'a mass key'],
        [rigsWith((k) => k.kind === 'mix'), 'a mix key'],
        [rigsWith((k) => k.kind === 'reset'), 'a reset key'],
        [rigsWith((k) => k.target === '*'), 'the timeline naming no constraint'],
        [rigsWith((_k, s) => s.sliders.some((x) => x.fields.mix !== undefined)), 'a slider at a mix other than 1'],
        [rigsWith((_k, s) => s.sliders.some((x) => x.fields.loop === true)), 'a looping slider'],
        [rigsWith((_k, s) => s.sliders.some((x) => x.fields.bone === undefined)), 'a bone-less slider'],
        [rigsWith((_k, s) => s.animations.some((a) => a.name === 'sway' && a.sliders.length > 0)), 'a track keying a slider\'s time or mix'],
      ];
      probes.push(...floorProbes(reach.map(([n, what]): [number, number, string] => [n, 1, `${n} rig(s) with ${what}`]), 'so the population does not reach every part of the rule'));
      const ok = probes.length === 0;
      say(
        'CO31_A_SLIDERS_PHYSICS_KEYS_POSE_UNDER_THE_STEP_AS_SPINE_CORE_POSES_THEM_ON_THE_WALK_THE_RAW_ENTRY_AND_THE_STEPPED_GRID',
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${exact} of ${sliderPhysicsRigs.length} rig(s) exact — the ${SLIDER_PHYSICS_PROBES.length} core_gate probe rows and ${SLIDER_PHYSICS_N} seeded — on A10's looping walk (${sum.walkPoses} pose(s)), render's recipe on the raw entry at 60 and 12 fps (${sum.frames} frame(s)) and the oracle's stepped grid under --raw: ${sum.numbers} walk and frame number(s) at tolerance 0; the population reaches ${reach.map(([n, what]) => `${what} (${n})`).join(', ')}`,
        ),
        'issue #1049: a slider applies its animation\'s physics keys to the pass\'s physics records at its place in the update order — the core applied none of them, and a constraint after the slider integrated without the wind or gravity it wrote: render drew a wrong frame with no refusal and A10\'s walk refused the class by name',
      );
    }
    {
      const probes: string[] = [];
      const read: string[] = [];
      const keysOf = sliderPhysicsRigs.map((r) => sliderPhysicsKeys(r.shape));
      const plants: Array<[string, Partial<SolverRules>, (keys: ReturnType<typeof sliderPhysicsKeys>) => boolean]> = [
        ['a slider\'s physics keys write nothing (the core before issue #1049)', { sliderWritesPhysics: false }, (keys) => keys.some((k) => k.kind !== 'reset' && !k.before)],
        ['a key that does not add blends from the setup value, not the current one', { sliderPhysicsFromCurrent: false }, (keys) => keys.some((k) => k.kind !== 'reset' && !k.before && !(k.additive && (k.kind === 'wind' || k.kind === 'gravity')))],
        ['every value kind adds under an additive slider', { sliderPhysicsAddsWindGravityOnly: false }, (keys) => keys.some((k) => k.additive && !k.before && !['wind', 'gravity', 'reset'].includes(k.kind))],
        ['a mass key blends the inverse mass', { sliderPhysicsBlendsMass: false }, (keys) => keys.some((k) => k.kind === 'mass' && !k.before)],
        // A write that outlasts its pass reaches a constraint before the slider too, on the next step.
        ['what a slider wrote stands on the next step', { sliderPhysicsLastsOnePass: false }, (keys) => keys.some((k) => k.kind !== 'reset')],
        ['a reset key at or before the slider\'s time fires on every pass', { sliderPhysicsResetIsDead: false }, (keys) => keys.some((k) => k.kind === 'reset')],
      ];
      for (const [label, solver, reads] of plants) {
        const red: string[] = [];
        const outside: string[] = [];
        sliderPhysicsRigs.forEach((r, k) => {
          if (sliderPhysicsClean[k].first !== null || sliderPhysicsRun(k, { solver }).first === null) return;
          red.push(r.where);
          if (!reads(keysOf[k])) outside.push(r.where);
        });
        if (red.length === 0) probes.push(`${label}: no rig turned red`);
        if (outside.length > 0) probes.push(`${label}: red on [${outside.slice(0, 4).join(', ')}], which key nothing it reads`);
        read.push(`${label} → ${red.length} rig(s) red${red.some((w) => w.startsWith('probe')) ? ` (${red.filter((w) => w.startsWith('probe')).length} probe row(s))` : ''}`);
      }
      const ok = probes.length === 0;
      say(
        'CO32_EACH_READING_A_SLIDERS_PHYSICS_KEYS_REJECTED_PLANTED_IN_A_COPY_TURNS_ONLY_THE_RIGS_KEYING_WHAT_IT_CHANGES_RED',
        ok,
        probeDetail(ok, probes, `over ${sliderPhysicsRigs.length} rig(s) — the probe rows and the seeded population of CO31: ${read.join('; ')}; each red only on a rig whose sliders key what the plant changes on a constraint that updates after them (a reset key, and a write that outlasts its pass, wherever the constraint stands)`),
        'issue #1049: the rule held on a population is a measurement only while each reading it rejected is seen to differ there — that the keys write, from which value, which kinds add, how a mass blends, how long a write lasts and whether a reset key fires',
      );
    }
  });

  unit('CO64', () => {
    const result = physicsScopeCases();
    say(
      'CO64_SCOPED_PHYSICS_MOVEMENT_IS_NAMED_ATOMIC_AND_LEAVES_INDEPENDENT_STATES_IDENTICAL',
      result.ok,
      probeDetail(result.ok, result.problems, `${result.checks} checks on single/composed tracks under both resets: selected origins match native translate/rotate; independent states stay identical; absent/all/empty/duplicate scopes and named atomic refusals; whole-context movement plant detected`),
      'play #197: explicit constraint scope changes only the selected remembered origins before evaluation; no scope keeps whole-rig movement, and selection is not a solver dependency barrier',
    );
  });
}
