/**
 * Runtime poser selftest case suite (`RP01`–`RP09`, `RP11`, `RP12`) for `tools/runtime_poser_cases.ts`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readModel, underNoSkin } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import {
  compileRuntime,
  L_ROTATION,
  RUNTIME_FEATURES,
  RuntimeInputError,
  RuntimePose,
  RuntimeRefusal,
  WORLDS,
  type RuntimeAttachment,
  type RuntimeFeature,
  type RuntimePlant,
} from '../../src/runtime/index.ts';
import { runtimeLines, runtimeOfTexts, runtimeRow } from '../core_gate.ts';
import {
  allocationPerFrame,
  buildGallery,
  freeBone,
  population,
  refusalOf,
  stepAgainstTrack,
  sum,
  type Built,
} from './helpers.ts';
import { MODES5, probeModel, rect, type Obj, type ProbeSpec, type RuntimeCasesInput, type Say } from './probes.ts';

/** Exact attachment identity even when display names collide (issue #1596). */
export function runtimeAttachmentIdentityCase(): { problems: string[]; detail: string } {
  const mesh = (x: number): Obj => ({ kind: 'mesh', name: 'shared', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], vertices: { weighted: false, xy: [x, 0, x + 10, 0, x, 10] } });
  const doc = underNoSkin(readModel(probeModel({
    bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', setup: 'first' }],
    attachments: { s: { first: mesh(0), second: mesh(20) } },
    animations: [{ name: 'switch', duration: 1, slots: [{ name: 's', timelines: [{ name: 'attachment', keys: [{ time: 0, name: 'first' }, { time: 0.5, name: 'second' }] }] }] }],
  })));
  const model = compileRuntime(doc);
  const problems: string[] = [];
  const validate = (attachments: readonly RuntimeAttachment[]): string[] => {
    const errors: string[] = [];
    for (const attachment of attachments) {
      const slot = model.slots[attachment.slot].name;
      const table = doc.skins.find(skin => skin.name === attachment.skin)?.attachments[slot];
      const record = table !== undefined && Object.hasOwn(table, attachment.placeholder) ? table[attachment.placeholder] : undefined;
      const where = `attachment "${attachment.name}" of slot "${slot}" at ${attachment.skin}/${attachment.placeholder}`;
      if (!record) { errors.push(`${where}: no source record`); continue; }
      const geometry = record.geometry;
      if (geometry?.kind !== 'mesh' || geometry.vertices.weighted) { errors.push(`${where}: expected unweighted mesh source`); continue; }
      if (geometry.vertices.xy.length !== attachment.count || geometry.vertices.xy.some((value, i) => !Object.is(Math.fround(value), attachment.local[i]))) errors.push(`${where}: source geometry differs from compiled attachment`);
    }
    return errors;
  };
  if (model.attachments.length !== 2 || model.attachments.some(attachment => attachment.name !== 'shared')) problems.push(`expected two compiled attachments named shared; found ${model.attachments.map(attachment => attachment.name).join(', ')}`);
  if (new Set(model.attachments.map(attachment => attachment.placeholder)).size !== 2) problems.push('the two display-name twins lost their distinct table placeholders');
  problems.push(...validate(model.attachments));
  const plants: Array<[string, readonly RuntimeAttachment[]]> = [
    ['name-as-placeholder', model.attachments.map(attachment => ({ ...attachment, placeholder: attachment.name }))],
    ['wrong-skin', model.attachments.map(attachment => ({ ...attachment, skin: 'absent' }))],
    ['swapped-placeholder', model.attachments.map(attachment => ({ ...attachment, placeholder: attachment.placeholder === 'first' ? 'second' : 'first' }))],
  ];
  const red: string[] = [];
  for (const [name, attachments] of plants) {
    const errors = validate(attachments);
    if (errors.length === 0 || errors.some(error => !error.includes('attachment "shared" of slot "s"'))) problems.push(`${name}: mutant survived or failed without naming attachment and slot`);
    else red.push(`${name}: ${errors[0]}`);
  }
  return { problems, detail: `two placeholders first/second share display name shared; both resolve by skin/slot/placeholder to their own compiled mesh values; ${red.join('; ')}` };
}

/** The runtime poser's controls (the suite's `runtime-poser`). */
export function runtimePoserCases(say: Say, input: RuntimeCasesInput): void {
  const identity = runtimeAttachmentIdentityCase();
  say('RP12_ATTACHMENT_SOURCE_IDENTITY_SURVIVES_SHARED_DISPLAY_NAMES', identity.problems, identity.detail);
  const { built, problems: buildProblems } = buildGallery(input.root, join(input.work, 'gallery'));
  const gallery = built.map((b) => runtimeRow(b.name, b.out));

  // --- RP01: the gallery through the third dumper — every covered model equal at 0, every other one SKIP by name --
  {
    const probes = [...buildProblems];
    const whole = gallery.filter((r) => r.verdict === 'IDENTICAL');
    for (const r of gallery) if (r.verdict === 'DIFF' || r.verdict === 'REFUSED') probes.push(`${r.name}: ${r.verdict} — ${r.why}`);
    for (const r of gallery) if (r.verdict === 'SKIP' && (r.why === null || !RUNTIME_FEATURES.some((f) => (r.why ?? '').includes(f)) && !(r.why ?? '').includes('events'))) probes.push(`${r.name}: SKIP naming no feature — ${r.why}`);
    if (whole.length === 0) probes.push('no gallery rig is posed whole by the runtime poser, so the positive control compared no model in full');
    for (const r of whole) if (r.poses < 2 || r.values === 0) probes.push(`${r.name}: IDENTICAL over ${r.poses} pose(s) and ${r.values} value(s)`);
    const lines = runtimeLines(gallery);
    if (!lines.ok || !lines.lines[lines.lines.length - 1].startsWith('RUNTIME GREEN')) probes.push(`the verdict line reads ${lines.lines[lines.lines.length - 1]}`);
    say(
      'RP01_A_COVERED_GALLERY_MODEL_POSES_EQUAL_TO_THE_ORACLE_AT_TOLERANCE_0_AND_EVERY_OTHER_ONE_SKIPS_BY_NAME',
      probes,
      `${gallery.length} gallery rig(s) through the third dumper: ${whole.length} covered whole and IDENTICAL [${whole.map((r) => `${r.name}: ${r.poses} pose(s), ${r.values} value(s)`).join('; ')}], ${gallery.filter((r) => r.verdict === 'SKIP').length} SKIP each naming what it misses, ${sum(gallery, 'values')} value(s) compared at tolerance 0 in all; the verdict line GREEN`,
    );
  }

  // --- RP02: the population — every construct stage 0 poses, equal at 0 --
  const N = 240;
  const pop = population(N, 15911, input);
  {
    const probes: string[] = [];
    const exact = pop.rows.filter((r) => r.verdict === 'IDENTICAL');
    for (const r of pop.rows) if (r.verdict !== 'IDENTICAL' && probes.length < 3) probes.push(`${r.name}: ${r.verdict} — ${r.why}`);
    const reach = { modes: new Set<string>(), ik2: 0, ik1: 0, transform: 0, repeated: 0, longer: 0 };
    for (const text of pop.texts) {
      const doc = readModel(text);
      for (const b of doc.bones) reach.modes.add(b.inheritMode ?? 'normal');
      for (const c of doc.constraints) {
        if (c.record?.kind === 'ik') reach[c.record.bones.length === 2 ? 'ik2' : 'ik1']++;
        if (c.record?.kind === 'transform') {
          reach.transform++;
          if (new Set(c.record.bones).size < c.record.bones.length) reach.repeated++;
          if (c.record.bones.length > doc.bones.length) reach.longer++;
        }
      }
    }
    if (reach.modes.size < MODES5.length) probes.push(`the population reaches the modes [${[...reach.modes].join(', ')}], not all five`);
    if (reach.repeated === 0 || reach.longer === 0) probes.push(`the population reaches ${reach.repeated} transform(s) naming a bone twice and ${reach.longer} naming more entries than the skeleton has bones; both are required`);
    say(
      'RP02_A_SEEDED_POPULATION_OF_EVERY_CONSTRUCT_STAGE_0_POSES_IS_EQUAL_TO_THE_ORACLE_AT_TOLERANCE_0',
      probes,
      `${exact.length} of ${N} probes IDENTICAL, ${sum(pop.rows, 'poses')} pose(s) and ${sum(pop.rows, 'values')} value(s) at tolerance 0: all five inherit modes, ${reach.ik1} one-bone and ${reach.ik2} two-bone ik and ${reach.transform} world transform constraint(s) — ${reach.repeated} naming a bone more than once, ${reach.longer} of them with more entries than the skeleton has bones — each probe's two animations posed on one pose in turn`,
    );
  }

  // --- RP03: a 1e-6 perturbation of one bone's setup rotation is caught by name --
  {
    const probes: string[] = [];
    const targets = gallery.filter((r) => r.verdict === 'IDENTICAL');
    const caught: string[] = [];
    for (const r of targets) {
      const b = built.find((x) => x.name === r.name) as Built;
      const doc = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'));
      const bone = freeBone(doc);
      const red = runtimeRow(r.name, b.out, { setupNudge: { bone, field: L_ROTATION, delta: 1e-6 } });
      if (red.verdict !== 'DIFF' || !(red.why ?? '').includes(`"${bone}"`)) probes.push(`${r.name}: bone "${bone}" turned 1e-6° read ${red.verdict} — ${red.why}`);
      else caught.push(`${r.name} at bone "${bone}"`);
    }
    const planted = pop.texts.slice(0, 40).map((text, i) => runtimeOfTexts(`probe ${i}`, text, '', { setupNudge: { bone: freeBone(readModel(text)), field: L_ROTATION, delta: 1e-6 } }));
    const missed = planted.filter((r) => r.verdict !== 'DIFF');
    if (missed.length > 0) probes.push(`${missed.length} of ${planted.length} probes turned 1e-6° read ${missed.map((r) => `${r.name} ${r.verdict}`).slice(0, 3).join(', ')}`);
    if (targets.length === 0) probes.push('no gallery rig is covered whole, so the plant had no corpus row to turn red');
    say(
      'RP03_A_1E_6_PERTURBATION_OF_ONE_BONE_IS_CAUGHT_BY_NAME',
      probes,
      `one bone's setup rotation +1e-6° at load: DIFF naming the bone on [${caught.join(', ')}], and on ${planted.length - missed.length} of ${planted.length} probes`,
    );
  }

  // --- RP04: a weighted binding rebound to the next bone's index is caught --
  {
    const probes: string[] = [];
    const rebind: RuntimePlant = { bindingIndex: (i, n) => (i + 1) % n };
    let weighted = 0;
    let red = 0;
    pop.texts.slice(0, 60).forEach((text, i) => {
      weighted++;
      const r = runtimeOfTexts(`probe ${i}`, text, '', rebind);
      if (r.verdict === 'DIFF' && (r.why ?? '').includes('attachment')) red++;
      else if (probes.length < 3) probes.push(`probe ${i}, whose slot s2 shows a weighted mesh: ${r.verdict} — ${r.why}`);
    });
    say(
      'RP04_A_WEIGHTED_BINDING_BOUND_TO_THE_WRONG_BONE_INDEX_IS_CAUGHT',
      probes,
      `every binding of every weighted mesh rebound to the next bone's index at load: ${red} of ${weighted} probes DIFF on their attachments`,
    );
  }

  // --- RP05: a refused feature smuggled through is a DIFF, never a pass --
  {
    const probes: string[] = [];
    const deformed = built.filter(b => { const row = gallery.find(r => r.name === b.name)!; return row.refusedAtLoad === null && readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).animations.some(a => row.covered.includes(a.name) && a.timelines.attachments.some(t => t.deform !== null)); });
    const turned: string[] = [];
    for (const b of deformed) {
      const smuggled = runtimeRow(b.name, b.out, { omitDeform: true });
      if (smuggled.verdict !== 'DIFF' || !(smuggled.why ?? '').includes('attachment')) probes.push(`${b.name}: omitted deform read ${smuggled.verdict} — ${smuggled.why}`);
      else turned.push(b.name);
    }
    if (deformed.length === 0) probes.push('no gallery rig keys a deform timeline, so nothing was omitted');
    say(
      'RP05_AN_OMITTED_DEFORM_IS_A_DIFF_NEVER_A_PASS',
      probes,
      `deform timelines omitted by a plant: DIFF on the attachments of [${turned.join(', ')}], every gallery rig that keys one`,
    );
  }

  // --- RP06: a steady-state frame allocates nothing --
  {
    const probes: string[] = [];
    const target = gallery.filter((r) => r.covered.length > 0).sort((x, y) => y.values - x.values)[0];
    let said = 'no covered gallery animation to measure';
    if (target === undefined) probes.push(said);
    else {
      const b = built.find((x) => x.name === target.name) as Built;
      const model = join(b.out, MODEL_DOCUMENT_FILE);
      const clean = allocationPerFrame(input.root, model, target.covered[0], 'none');
      const planted = allocationPerFrame(input.root, model, target.covered[0], 'object');
      said = `${target.name} "${target.covered[0]}", stepped and its vertices computed under BUN_JSC_useGC=0: ${clean.said}; with one small object allocated per frame planted beside it: ${planted.said}`;
      if (clean.bytes === null || !Number.isFinite(clean.bytes) || clean.bytes >= 1) probes.push(`the runtime poser: ${clean.said}`);
      if (planted.bytes === null || !Number.isFinite(planted.bytes) || planted.bytes < 16) probes.push(`the planted allocation read ${planted.said}, so the instrument would not see one`);
    }
    say('RP06_A_STEADY_STATE_FRAME_ALLOCATES_NOTHING_AND_THE_INSTRUMENT_SEES_ONE_OBJECT', probes, said);
  }

  // --- RP07: a looping walk stepped by the runtime is the core's live track, value for value --
  {
    const probes: string[] = [];
    const steps = Array.from({ length: 240 }, (_, f) => 0.004 + ((f * 7919) % 97) / 2000);
    const walked: string[] = [];
    for (const r of gallery.filter((x) => x.covered.length > 0 && x.refusedAtLoad === null)) {
      const b = built.find((x) => x.name === r.name) as Built;
      const text = readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8');
      for (const animation of r.covered) {
        const w = stepAgainstTrack(text, animation, steps);
        if (w.first !== null) probes.push(`${r.name} "${animation}": ${w.first}`);
        else walked.push(`${r.name} "${animation}" ${w.poses} pose(s), ${w.values} value(s)`);
      }
    }
    pop.texts.slice(0, 20).forEach((text, i) => {
      const w = stepAgainstTrack(text, 'a', steps);
      if (w.first !== null && probes.length < 4) probes.push(`probe ${i}: ${w.first}`);
    });
    if (walked.length === 0) probes.push('no covered gallery animation was walked');
    say(
      'RP07_A_LOOPING_WALK_STEPPED_BY_THE_RUNTIME_IS_THE_LIVE_TRACK_VALUE_FOR_VALUE',
      probes,
      `240 irregular steps of 4–52 ms across the wrap, the runtime's step against openTrack's, bones, colours and drawn vertices by Object.is: [${walked.join('; ')}] and 20 probes`,
    );
  }

  // --- RP08: every construct stage 0 does not pose is refused by name, the model's at load and an animation's alone --
  {
    const probes: string[] = [];
    const base: ProbeSpec = {
      bones: [{ name: 'root' }, { name: 'a', parent: 'root', x: 10, length: 20 }, { name: 'b', parent: 'a', x: 20, length: 20 }, { name: 't', parent: 'root', x: 30, y: 30 }],
      slots: [{ name: 's', bone: 'b', setup: 'p' }, { name: 'm', bone: 'a', setup: 'mesh' }],
      attachments: { s: { p: { kind: 'region', width: 10, height: 10, atlas: rect(10, 10) } }, m: { mesh: { kind: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 10, 0, 0, 10] } } } },
      constraints: [{ kind: 'ik', name: 'k', bones: ['a', 'b'], target: 't' }],
      animations: [{ name: 'idle', bones: [{ name: 'a', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 0 }, { time: 1, value: 30 }] }] }] }],
    };
    const fired = new Set<RuntimeFeature>();
    const plain = refusalOf(probeModel(base));
    if (plain.model === null) probes.push(`the base probe was refused: ${plain.message}`);
    // The model's own constructs: each refuses the whole model, naming itself.
    const modelProbes: Array<[RuntimeFeature, ProbeSpec]> = [
      ['inactive-constrained-bone', { ...base, bones: base.bones.map((b) => (b.name === 'b' ? { ...b, skinRequired: true } : b)) }],
      ['null-atlas-region', { ...base, attachments: { ...base.attachments, s: { p: { kind: 'region', width: 10, height: 10, atlas: null } } } }],
      ['skin-conflict', { ...base, skins: [{ name: 'extra', bones: [], constraints: {}, attachments: { s: { p: { kind: 'region', name: 'other', width: 10, height: 10, atlas: rect(10, 10) } } } }] }],
      // A transform writing into an inactive bone, and a second reading the active bone below it while it moves a posed one: the oracle refuses the pose (`unposedLeakWhy`).
      ['oracle-absent', { ...base, bones: [...base.bones, { name: 'h', parent: 'root', skinRequired: true }, { name: 'hc', parent: 'h', x: 3 }, { name: 'r', parent: 'root', x: 5 }], constraints: [{ kind: 'transform', name: 'w', bones: ['h'], source: 't', properties: { x: { to: { x: {} } } } }, { kind: 'transform', name: 'rd', bones: ['r'], source: 'hc', properties: { x: { to: { x: {} } } } }] }],
    ];
    for (const [feature, spec] of modelProbes) {
      const r = refusalOf(probeModel(spec));
      if (r.model !== null || !r.features.includes(feature)) probes.push(`${feature}: ${r.model !== null ? 'compiled' : `refused naming [${r.features.join(', ')}]`}`);
      else fired.add(feature);
    }
    // An animation's own constructs: the model compiles, the animation is refused and `animation(name)` throws naming it; `idle` is posed.
    const seqRegion = { kind: 'region', width: 10, height: 10, sequence: { count: 2, start: 0, digits: 0, setup: 0, atlas: [rect(10, 10), rect(8, 8)] } };
    const animationProbes: Array<[RuntimeFeature, ProbeSpec, Obj]> = [
      ['inherit-timeline', base, { name: 'x', bones: [{ name: 'b', timelines: [{ name: 'inherit', keys: [{ time: 0, inherit: 'onlyTranslation' }] }] }] }],
      ['sequence-timeline', { ...base, attachments: { ...base.attachments, s: { p: seqRegion } } }, { name: 'x', attachments: [{ name: 'default', slots: [{ name: 's', attachments: [{ name: 'p', sequence: [{ time: 0, mode: 'loop', index: 0, delay: 0.1 }] }] }] }] }],
    ];
    for (const [feature, spec, animation] of animationProbes) {
      const text = probeModel({ ...spec, animations: [...(spec.animations ?? []), animation] });
      const r = refusalOf(text);
      const refusal = r.model?.refused.find((x) => x.animation === 'x');
      let thrown = '';
      try {
        r.model?.animation('x');
      } catch (err) {
        if (err instanceof RuntimeRefusal) thrown = err.message;
      }
      if (r.model === null || refusal === undefined || !refusal.missing.some((m) => m.feature === feature) || !thrown.includes(feature) || !r.model.animations.has('idle')) probes.push(`${feature}: ${r.model === null ? `the model was refused [${r.features.join(', ')}]` : `refused [${refusal?.missing.map((m) => m.feature).join(', ') ?? 'nothing'}], animation("x") threw ${JSON.stringify(thrown.slice(0, 120))}, idle ${r.model.animations.has('idle') ? 'posed' : 'not posed'}`}`);
      else fired.add(feature);

    }
    const unfired = RUNTIME_FEATURES.filter((f) => !fired.has(f));
    if (unfired.length > 0) probes.push(`no probe refused by [${unfired.join(', ')}]`);
    // A call the runtime cannot answer is refused by name too.
    const pose = plain.model === null ? null : new RuntimePose(plain.model);
    const inputError = (f: () => void, expected: string): void => {
      try {
        f();
        probes.push(`${expected}: no refusal`);
      } catch (err) {
        if (!(err instanceof RuntimeInputError) || !err.message.includes(expected)) probes.push(`${expected}: refused as ${(err as Error).message}`);
      }
    };
    if (pose !== null) {
      inputError(() => pose.apply(0), 'no animation is set');
      inputError(() => pose.setAnimation('nosuch'), '"nosuch" is not one of');
      pose.setAnimation('idle');
      inputError(() => pose.apply(Number.NaN), 'is not finite');
    }
    say(
      'RP08_EVERY_CONSTRUCT_STAGE_0_DOES_NOT_POSE_IS_REFUSED_BY_NAME_THE_MODELS_AT_LOAD_AND_AN_ANIMATIONS_ALONE',
      probes,
      `each of the ${RUNTIME_FEATURES.length} features refused by a probe naming it — ${modelProbes.length} hand-written models refused at load, ${animationProbes.length} animations refused alone while the model's other animation is posed; skin views and event delivery are covered by stage-one controls; no animation set, an unknown animation and a time that is not finite refused by name`,
    );
  }

  // --- RP09: SKIP is never a pass — a corpus the runtime poses none of is a HOLE, a DIFF is RED --
  {
    const probes: string[] = [];
    const galleryRefused = gallery.filter((r) => r.refusedAtLoad !== null);
    if (galleryRefused.length > 0) probes.push(`gallery rig(s) still refused at load: ${galleryRefused.map((r) => r.name).join(', ')}`);
    const refusedOnly = [runtimeOfTexts('refused probe', probeModel({ bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', setup: 'r' }], attachments: { s: { r: { kind: 'region', width: 8, height: 8, atlas: null } } } }), '')];
    const hole = runtimeLines(refusedOnly);
    if (!hole.lines.some((l) => l.startsWith('  HOLE  runtime: the runtime poser posed nothing'))) probes.push(`a corpus of refused rows printed no HOLE: ${hole.lines.join(' | ')}`);
    if (!hole.lines[hole.lines.length - 1].includes(' 0 covered whole')) probes.push(`a corpus of refused rows counted a covered row: ${hole.lines[hole.lines.length - 1]}`);
    if (gallery.length === 0) probes.push('no gallery rows available to plant a DIFF');
    else {
      const red = runtimeLines([...gallery, { ...gallery[0], verdict: 'DIFF', why: 'planted' }]);
      if (red.ok || !red.lines[red.lines.length - 1].startsWith('RUNTIME RED')) probes.push(`a DIFF row read ${red.lines[red.lines.length - 1]}`);
    }
    say(
      'RP09_A_SKIP_IS_NEVER_A_PASS_A_CORPUS_POSED_BY_NONE_IS_A_HOLE_AND_A_DIFF_IS_RED',
      probes,
      `all ${gallery.length} gallery rig(s) admitted at load; a probe refused at load, alone: a HOLE line and 0 covered whole; a DIFF row among the gallery's: RUNTIME RED`,
    );
  }

  // --- RP11: a transform naming a bone more times than the skeleton has bones reposes every bone below the last (issue #1591's review) --
  {
    const probes: string[] = [];
    // The review's rig: a, b under the root, c under b; the transform names a four times and then b, five entries over four bones, and moves b from x 10 to 40.
    const text = probeModel({
      bones: [{ name: 'root' }, { name: 'a', parent: 'root' }, { name: 'b', parent: 'root', x: 10 }, { name: 'c', parent: 'b', x: 5 }],
      constraints: [{ kind: 'transform', name: 'move', bones: ['a', 'a', 'a', 'a', 'b'], source: 'root', properties: { x: { to: { x: { offset: 40 } } } } }],
      animations: [{ name: 'idle', bones: [{ name: 'root', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 0 }, { time: 1, value: 30 }] }] }] }],
    });
    const live = runtimeOfTexts('repeated targets', text, '');
    if (live.verdict !== 'IDENTICAL') probes.push(`the rig read ${live.verdict} — ${live.why}`);
    const model = compileRuntime(readModel(text));
    const pose = new RuntimePose(model);
    pose.setupPose();
    const c = model.boneNames.indexOf('c');
    const cx = pose.world[c * WORLDS + 4];
    if (cx !== 45) probes.push(`c sits at x ${cx} at setup; the oracle puts it at 45 (b moved to 40, c 5 beyond)`);
    const short = runtimeOfTexts('repeated targets, scratch by bone count', text, '', { scratchByBones: true });
    if (short.verdict !== 'DIFF' || !(short.why ?? '').includes('"c"')) probes.push(`the scratch sized by the bone count, planted, read ${short.verdict} — ${short.why}`);
    const shortPop = pop.texts.map((t, i) => ({ t, i })).filter(({ t }) => readModel(t).constraints.some((x) => x.record?.kind === 'transform' && x.record.bones.length > readModel(t).bones.length));
    const reddened = shortPop.filter(({ t, i }) => runtimeOfTexts(`probe ${i}`, t, '', { scratchByBones: true }).verdict === 'DIFF');
    if (shortPop.length === 0) probes.push('no population probe names more targets than it has bones');
    else if (reddened.length === 0) probes.push(`the plant turned none of the ${shortPop.length} population probe(s) naming more targets than bones red`);
    say(
      'RP11_A_TRANSFORM_NAMING_A_BONE_MORE_TIMES_THAN_THE_SKELETON_HAS_BONES_REPOSES_EVERY_BONE_BELOW_THE_LAST',
      probes,
      `the review's rig — bones root, a, b, c under b; targets [a, a, a, a, b], b moved from x 10 to 40 — IDENTICAL to the oracle at tolerance 0 over ${live.poses} pose(s), c at x ${cx}; the update order's scratch sized by the bone count instead, planted: ${short.verdict} — ${short.why ?? ''}; on the ${shortPop.length} population probe(s) naming more targets than bones, ${reddened.length} red under the plant`,
    );
  }
}
