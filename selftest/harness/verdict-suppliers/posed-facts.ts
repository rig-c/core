import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import {
  linesOfCode,
  modelInputOf,
  SUPPLIERS,
  threadedModel,
  validate,
} from '../../support/supplier-journal.ts';
import { plantScaleChain, SETUP_FROM_THE_BREAK } from '../fixture-mutants.ts';
import type { Options } from '../../support/legacy-fixtures.ts';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { validate as validateOverSpine } from '../../../src/validate.ts';
import { MODEL_SUPPLY, validateModel, type ModelSupply } from '../../../src/assertions/model/index.ts';
import {
  verdictLines,
  verdictRow,
  compareCut4c5Facts,
  comparePosedFacts,
  CUT_4C5_FAMILIES,
  POSED_FACT_FAMILIES,
  type Cut4c5Family,
  type PosedFactFamily,
  type PosedFactTally,
  compareSteppedPoses,
  STEPPED_FACT_FAMILIES,
  type SteppedFactFamily,
} from '../../../tools/verdict_gate.ts';
import { inactiveHistoryProbe } from '../../../tools/core_gate.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import { turnRow, buildTurnRig } from '../../support/weighted-turn-probes.ts';
import type { Say } from './verdict-lines.ts';
import type { SupplierFixture, IntegerNamedBuilds, Cut4c5Builds } from './fixture-builds.ts';
import { walkFaults } from './fact-walk.ts';

// VF12: cut 4c-3's posed facts, question by question, at tolerance 0
export function checkPosedFacts(say: Say, overlay: SupplierFixture, integerNamed: IntegerNamedBuilds): void {
  const probes: string[] = [];
  // This suite's own builds, one per family's subject, each gated so the supplier check asks its questions under `--only`
  // too: the overlay probe (durations, a numbered series), a tint probe (a dark slot and an rgba2 key off the key grid)
  // and the turn probe past its fold angle (a deform survey with refusals in it).
  const tintDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block', dark: '204060' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
  });
  const tintMotionPath = join(tintDirs.dir, 'probe.motion.json');
  writeFileSync(
    tintMotionPath,
    `${JSON.stringify({ ...STATIC_MOTION, animations: { flash: { duration: 0.7, loop: false, tracks: [{ slot: 'block', property: 'rgba2', keys: [{ t: 0.1, v: [1, 1, 1, 1, 0, 0, 0] }, { t: 0.7, v: [1, 0.8, 0.6, 1, 1, 0.4, 0.2] }] }] } } }, null, 2)}\n`,
  );
  const tintOpts: Options = { rigPath: tintDirs.rigPath, motionPath: tintMotionPath, outDir: tintDirs.outDir, imagesDir: tintDirs.dir };
  const tint = compile(tintOpts);
  const turn = buildTurnRig(turnRow(40));
  const builds = [
    { label: 'the overlay probe', result: overlay.result, outDir: overlay.opts.outDir },
    { label: 'the tint probe', result: tint, outDir: tintOpts.outDir },
    { label: 'the turn probe at 40°', result: turn.result, outDir: turn.opts.outDir },
  ];
  for (const b of builds) {
    validate({ skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, atlasDir: b.outDir, declaredDurations: b.result.declaredDurations, rig: b.result.rig, modelText: threadedModel(b.result, b.result.atlasText), profile: 'rig-play' });
  }
  const c = SUPPLIERS;
  probes.push(...walkFaults(c, '4c-3'));
  // Issue #1034's probe — names a JSON object lists first (`integerNamedBuilds`) — asked the same questions on each build's /3
  // document (the stated order) and its /2 one (the derived order), which no call of the run hands the model side.
  const probeRows: string[] = [];
  if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so issue #1034\'s probe was not asked');
  else {
    for (const b of integerNamed.builds) {
      for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
        const asked = comparePosedFacts(b.result.skeletonText, b.result.atlasText, text, b.result.rig, b.result.declaredDurations);
        if (asked === null) {
          probes.push(`${b.name} ${spec}: a side refused the build`);
          continue;
        }
        for (const t of asked) {
          for (const d of t.differing) probes.push(`${b.name} ${spec}: the posed facts "${t.family}" differ at ${d.question.slice(0, 120)} — spine-core ${d.spine.slice(0, 160)}; model ${d.model.slice(0, 160)}`);
          for (const r of t.refused) probes.push(`${b.name} ${spec}: the core refused "${t.family}" ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`);
        }
        probeRows.push(`${b.name} ${spec} ${asked.map((t) => `${t.family} ${t.equal}/${t.questions} over ${t.values}`).join(', ')}`);
      }
    }
    probes.push(...floorProbes([[probeRows.length, 6, `${probeRows.length} probe document(s) asked`]], "so the file's order on integer-like names was not put to these families"));
  }
  // Every family asked something is the one floor's (VF09, issue #1054), over every cut's families at once.
  // The plants: one value off in each family, on the build that reaches it, moves that family's tally alone.
  const ulp = (v: number): number => (v === 0 ? Number.MIN_VALUE : v + Math.abs(v) * 2 ** -52);
  const plants: Array<[PosedFactFamily, string, (typeof builds)[number], Partial<ModelSupply>]> = [
    ['deform survey', 'a survey one triangle more measured', builds[2], { deformSurvey: (read) => {
      const facts = MODEL_SUPPLY.deformSurvey(read);
      return { survey: (exempt) => ({ ...facts.survey(exempt), trianglesMeasured: facts.survey(exempt).trianglesMeasured + 1 }) };
    } }],
    ['animation durations', 'a timeline\'s duration one ulp later', builds[0], { animationDurations: (read) => ({
      animations: MODEL_SUPPLY.animationDurations(read).animations.map((a, i) => (i === 0 ? { ...a, timelineDurations: a.timelineDurations.map((d, k) => (k === 0 ? ulp(d) : d)) } : a)),
    }) }],
    ['two-colour tint', 'a posed light red one ulp up', builds[1], { twoColour: (read) => {
      const facts = MODEL_SUPPLY.twoColour(read);
      return { ...facts, posedTint: (animation, slot, time) => {
        const posed = facts.posedTint(animation, slot, time);
        return posed === undefined ? posed : { ...posed, light: { ...posed.light, r: ulp(posed.light.r) } };
      } };
    } }],
    ['sequences', 'a posed frame playing as another entry than the one it plays as', builds[0], { sequences: (read) => {
      const facts = MODEL_SUPPLY.sequences(read);
      return { ...facts, posedFrame: (animation, slot, time) => {
        const posed = facts.posedFrame(animation, slot, time);
        return posed === null ? posed : { ...posed, playsAs: `${posed.playsAs}\u0000vf12` };
      } };
    } }],
  ];
  const named: string[] = [];
  for (const [family, label, b, supply] of plants) {
    const planted = comparePosedFacts(b.result.skeletonText, b.result.atlasText, threadedModel(b.result, b.result.atlasText) ?? '', b.result.rig, b.result.declaredDurations, supply);
    const moved = (planted ?? []).filter((t) => t.differing.length > 0).map((t) => t.family);
    if (moved.length !== 1 || moved[0] !== family) probes.push(`${label} on ${b.label}: the comparison moved [${moved.join(', ')}], not "${family}" alone`);
    else named.push(`${label} → "${family}" (${(planted ?? []).find((t) => t.family === family)?.differing.length} question(s))`);
  }
  const tallies = POSED_FACT_FAMILIES.map((family) => {
    const t = c.families.get(family);
    return `${family} ${t?.equal ?? 0} of ${t?.questions ?? 0} question(s) alike over ${t?.values ?? 0} number(s), ${t?.refused.length ?? 0} refused by the core by name`;
  });
  const refusals = [...c.families.values()].filter((t) => t.cut === '4c-3').flatMap((t) => t.refused.map((r) => `${t.family} ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`));
  const held = probes.length === 0;
  say(
    'VF12_CUT_4C3S_POSED_FACTS_ARE_THE_SAME_ON_BOTH_SIDES_AT_EVERY_QUESTION_THE_BODIES_ASK',
    held,
    probeDetail(
      held,
      probes,
      `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk: ${tallies.join('; ')}; issue #1034's probe at /3 and /2, every answer alike: ${probeRows.join('; ')}` +
        `${refusals.length > 0 ? ` — the refusals: ${refusals.slice(0, 6).join(' | ')}` : ''}; one value off in each family moves that family alone: ${named.join('; ')}`,
      (count) => `${count} difference(s) between the suppliers' answers:`,
    ),
    'issue #1025, cut 4c-3: A43 and A46 pose at times no gate samples — a key\'s own stored time, half a delay into a frame — and A39 reads ' +
      'a survey whose every number a line folds into a count, so each body runs over spine-core\'s facts and every question it asks is put ' +
      'to the model side\'s supplier too, the answers compared exactly',
  );
}

// VF14: cut 4c-5's facts, question by question
export function checkCut4c5Facts(say: Say, cut4c5: Cut4c5Builds): void {
  const probes: string[] = [];
  // This suite's own two builds, gated so the supplier check asks their questions under `--only` too.
  for (const b of cut4c5) {
    validate({ skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, atlasDir: b.outDir, declaredDurations: b.result.declaredDurations, rig: b.result.rig, modelText: threadedModel(b.result, b.result.atlasText), profile: 'rig-play' });
  }
  const c = SUPPLIERS;
  probes.push(...walkFaults(c, '4c-5'));
  // A family whose posed half nothing asked about is held by nothing: the one floor's clause (VF09, issue #1054) — called, where its facts answer calls.
  // The plants: one answer off in each family, on the build that asks it, moves that family's tally alone.
  const plants: Array<[Cut4c5Family, string, (typeof cut4c5)[number], Partial<ModelSupply>]> = [
    ['slider composition', 'a timeline\'s additive behaviour answered as the other of accumulates and overwrites', cut4c5[0], { sliderComposition: (read) => {
      const facts = MODEL_SUPPLY.sliderComposition(read);
      return { ...facts, behaviour: (animation, at) => (facts.behaviour(animation, at) === 'accumulates' ? 'overwrites' : 'accumulates') };
    } }],
    ['constraint targets', 'a physics timeline naming no constraint reaching none', cut4c5[1], { constraintTargets: (read) => {
      const facts = MODEL_SUPPLY.constraintTargets(read);
      return { ...facts, reach: (timeline) => {
        const reach = facts.reach(timeline);
        return reach === null ? reach : { ...reach, reached: [] };
      } };
    } }],
  ];
  const named: string[] = [];
  for (const [family, label, b, supply] of plants) {
    const planted = compareCut4c5Facts(b.result.skeletonText, b.result.atlasText, threadedModel(b.result, b.result.atlasText) ?? '', supply);
    const moved = (planted ?? []).filter((t) => t.differing.length > 0).map((t) => t.family);
    if (moved.length !== 1 || moved[0] !== family) probes.push(`${label} on ${b.label}: the comparison moved [${moved.join(', ')}], not "${family}" alone`);
    else named.push(`${label} → "${family}" (${(planted ?? []).find((t) => t.family === family)?.differing.length} question(s))`);
  }
  const tallies = CUT_4C5_FAMILIES.map((family) => {
    const t = c.families.get(family);
    return `${family} ${t?.equal ?? 0} of ${t?.questions ?? 0} question(s) alike, ${t?.calls ?? 0} of them posed, over ${t?.values ?? 0} number(s), ${t?.refused.length ?? 0} refused by the core by name`;
  });
  const refusals = [...c.families.values()].filter((t) => t.cut === '4c-5').flatMap((t) => t.refused.map((r) => `${t.family} ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`));
  const held = probes.length === 0;
  say(
    'VF14_CUT_4C5S_FACTS_ARE_THE_SAME_ON_BOTH_SIDES_AT_EVERY_QUESTION_THE_BODIES_ASK',
    held,
    probeDetail(
      held,
      probes,
      `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk: ${tallies.join('; ')}` +
        `${refusals.length > 0 ? ` — the refusals: ${refusals.slice(0, 6).join(' | ')}` : ''}; one answer off in each family moves that family alone: ${named.join('; ')}`,
      (count) => `${count} difference(s) between the suppliers' answers:`,
    ),
    'issue #1025, cut 4c-5: what a timeline does when two sliders apply it additively, and whom a physics timeline naming no constraint ' +
      'reaches, are behaviour only the runtime had — A40 poses the first, A34 asks the second — so each body runs over spine-core\'s facts and ' +
      'every question it asks is put to the core\'s answer too, beside the sliders, the constraints and the groups compared whole',
  );
}

// VF13: cut 4c-5a's stepped poses, question by question, at tolerance 0
export function checkSteppedPoses(say: Say, overlay: SupplierFixture, integerNamed: IntegerNamedBuilds): void {
  const probes: string[] = [];
  const c = SUPPLIERS;
  probes.push(...walkFaults(c, '4c-5a'));
  const family: SteppedFactFamily = STEPPED_FACT_FAMILIES[0];
  const ask = (label: string, skeletonText: string, atlasText: string, modelText: string, supply: Partial<ModelSupply> = {}): PosedFactTally | null => {
    const asked = compareSteppedPoses(skeletonText, atlasText, modelText, supply);
    if (asked === null) {
      probes.push(`${label}: a side refused the build`);
      return null;
    }
    return asked.find((t) => t.family === family) ?? null;
  };
  const unplanted = (label: string, t: PosedFactTally | null): void => {
    if (t === null) return;
    for (const d of t.differing) probes.push(`${label}: the stepped poses differ at ${d.question.slice(0, 120)} — spine-core ${d.spine.slice(0, 160)}; model ${d.model.slice(0, 160)}`);
    for (const r of t.refused) probes.push(`${label}: the core refused ${r.question.slice(0, 80)}: ${r.why.slice(0, 160)}`);
  };
  // Issue #1034's probe — names a JSON object lists first — asked at each build's /3 document and its /2 one, as VF12 asks them.
  const probeRows: string[] = [];
  if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so issue #1034\'s probe was not asked');
  else {
    for (const b of integerNamed.builds) {
      for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
        const t = ask(`${b.name} ${spec}`, b.result.skeletonText, b.result.atlasText, text);
        unplanted(`${b.name} ${spec}`, t);
        if (t !== null) probeRows.push(`${b.name} ${spec} ${t.equal}/${t.questions} over ${t.values}`);
      }
    }
    probes.push(...floorProbes([[probeRows.length, 6, `${probeRows.length} probe document(s) asked`]], "so the file's order on integer-like names was not put to the walk"));
  }
  // A pose that is not finite, on both sides: the overlay probe with M96's scale chain planted into its Spine file and its
  // document alike (`SETUP_FROM_THE_BREAK`) — every vertex of the leaf's region past the largest double — whose walk wraps
  // (its `shut_once` is shorter than a second) and steps its physics constraint.
  const overlayModel = threadedModel(overlay.result, overlay.result.atlasText) ?? '';
  const brokenSkeleton = plantScaleChain(overlay.result.skeletonText, 0.9 * Math.sqrt(Number.MAX_VALUE));
  const brokenDoc = JSON.parse(overlayModel) as Record<string, unknown>;
  if ('forge' in SETUP_FROM_THE_BREAK) SETUP_FROM_THE_BREAK.forge(brokenDoc, { skeletonText: brokenSkeleton, atlasText: overlay.result.atlasText });
  const brokenModel = `${JSON.stringify(brokenDoc, null, 2)}\n`;
  const nonFinite = ask('the overlay probe with a scale chain past the largest double', brokenSkeleton, overlay.result.atlasText, brokenModel);
  unplanted('the overlay probe with a scale chain past the largest double', nonFinite);
  const brokenInput = { skeletonText: brokenSkeleton, atlasText: overlay.result.atlasText, atlasDir: overlay.opts.outDir, declaredDurations: overlay.result.declaredDurations, rig: overlay.result.rig, profile: 'spine' as const };
  const brokenSpine = linesOfCode(validateOverSpine(brokenInput), 'A10_NO_NAN_AFTER_STEPPING');
  const brokenModelLines = linesOfCode(validateModel(modelInputOf(brokenInput, brokenModel)), 'A10_NO_NAN_AFTER_STEPPING');
  if (!brokenSpine.some((l) => l.startsWith('  FAIL')) || brokenSpine.join('\n') !== brokenModelLines.join('\n')) probes.push(`the non-finite pair's A10 lines — spine-core ${JSON.stringify(brokenSpine)}; model ${JSON.stringify(brokenModelLines)}`);
  const wrapping = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(overlay.result.atlasText))).readSkeletonData(overlay.result.skeletonText).animations.filter((a) => a.duration < 1).map((a) => a.name);
  probes.push(
    ...floorProbes(
      [
        [wrapping.length, 1, `${wrapping.length} animation(s) of the overlay probe shorter than a second`],
      ],
      'and a walk nothing asked about, or one that never wraps, is held by nothing here',
    ),
  );
  // The plants: one value off moves this family's tally — on the overlay probe's own pair, and on the non-finite one.
  const ulp = (v: number): number => (v === 0 ? Number.MIN_VALUE : v + Math.abs(v) * 2 ** -52);
  const lastFrameOff: Partial<ModelSupply> = { steppedPoses: (read) => {
    const facts = MODEL_SUPPLY.steppedPoses(read);
    return { ...facts, walk: (animation, step, frames) => {
      const walked = facts.walk(animation, step, frames);
      return walked.map((f, i) => (i === walked.length - 1 && wrapping.includes(animation) ? { ...f, bones: f.bones.map((b, k) => (k === 0 ? { ...b, worldX: ulp(b.worldX) } : b)) } : f));
    } };
  } };
  const swallowed: Partial<ModelSupply> = { steppedPoses: (read) => {
    const facts = MODEL_SUPPLY.steppedPoses(read);
    const finite = (v: number): number => (Number.isFinite(v) ? v : 0);
    const clean = (f: ReturnType<typeof facts.setup>): ReturnType<typeof facts.setup> => ({ ...f, drawn: f.drawn.map((d) => ({ ...d, vertices: d.vertices.map(finite) })) });
    return { ...facts, setup: () => clean(facts.setup()), walk: (animation, step, frames) => facts.walk(animation, step, frames).map(clean) };
  } };
  const plants: Array<[string, string, string, string, Partial<ModelSupply>]> = [
    ['the last step of a wrapping walk one ulp off in the first bone\'s worldX', overlay.result.skeletonText, overlay.result.atlasText, overlayModel, lastFrameOff],
    ['a non-finite vertex swallowed as 0', brokenSkeleton, overlay.result.atlasText, brokenModel, swallowed],
  ];
  const named: string[] = [];
  for (const [label, skeletonText, atlasText, modelText, supply] of plants) {
    const planted = compareSteppedPoses(skeletonText, atlasText, modelText, supply);
    const moved = (planted ?? []).filter((t) => t.differing.length > 0);
    if (moved.length !== 1 || moved[0].family !== family) probes.push(`${label}: the comparison moved [${moved.map((t) => t.family).join(', ')}], not "${family}" alone`);
    else named.push(`${label} → ${moved[0].differing.length} question(s), the first ${moved[0].differing[0].question.slice(0, 60)}`);
  }
  // The production corpus's sign-of-zero rig, rebuilt in public: four bones the view leaves inactive that a transform constraint
  // writes into hold the runtime's previous step — HISTORY (issue #979) — and their numbers are spelled by name, compared with nothing.
  const inactive = inactiveHistoryProbe(-150, 1, false);
  const inactiveAsked = ask('the inactive-bone probe', inactive.spine, '', inactive.model);
  unplanted('the inactive-bone probe', inactiveAsked);
  // Issue #1051's class through the instrument's own row function: a rig whose skins name no `default`. Until #1051 the model
  // side's A10 was the core's refusal by name, counted apart as a documented class; posed now with no skin set, every cell is compared.
  const noDefaultDirs = writeProbeRig({ skins: { base: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'marker.png' } } }, alt: { marker: { marker: { image: 'marker.png', x: 2 } } } } });
  const noDefaultMotion = join(noDefaultDirs.dir, 'probe.motion.json');
  writeFileSync(noDefaultMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const noDefault = compile({ rigPath: noDefaultDirs.rigPath, motionPath: noDefaultMotion, outDir: noDefaultDirs.outDir, imagesDir: noDefaultDirs.dir });
  mkdirSync(noDefaultDirs.outDir, { recursive: true });
  writeFileSync(join(noDefaultDirs.outDir, 'skeleton.json'), noDefault.skeletonText);
  writeFileSync(join(noDefaultDirs.outDir, 'skeleton.atlas'), noDefault.atlasText);
  writeFileSync(join(noDefaultDirs.outDir, MODEL_DOCUMENT_FILE), threadedModel(noDefault, noDefault.atlasText) ?? '');
  const noDefaultRow = verdictRow('the no-default-skin probe', noDefaultDirs.outDir);
  const a10Cells = noDefaultRow.cells.filter((cell) => cell.code === 'A10_NO_NAN_AFTER_STEPPING');
  const otherDiffering = noDefaultRow.cells.filter((cell) => !cell.identical);
  const noDefaultLines = verdictLines([noDefaultRow]);
  const noDefaultLast = noDefaultLines.lines[noDefaultLines.lines.length - 1] ?? '';
  if (a10Cells.length === 0 || a10Cells.some((cell) => !cell.identical || cell.refused !== undefined)) probes.push(`the no-default-skin probe's A10 cells read ${JSON.stringify(a10Cells.map((cell) => ({ identical: cell.identical, refused: cell.refused?.route ?? null, model: cell.model })))}, not compared identical (issue #1051)`);
  if (otherDiffering.length > 0) probes.push(`the no-default-skin probe differs on [${otherDiffering.map((cell) => `${cell.code} [${cell.profile}]`).join(', ')}]`);
  if (!noDefaultLines.ok || noDefaultLines.refusedByCore !== 0 || !noDefaultLast.startsWith('IDENTICAL —')) probes.push(`the no-default-skin probe's verdict line read ${JSON.stringify(noDefaultLast.slice(0, 200))} (ok ${noDefaultLines.ok}, ${noDefaultLines.refusedByCore} refused)`);
  // Its plant: the same row with one A10 cell read as differing is DIFFERING, so the comparison is what holds it.
  const forgotten = verdictLines([{ ...noDefaultRow, cells: noDefaultRow.cells.map((cell, i) => (i === noDefaultRow.cells.indexOf(a10Cells[0]) ? { ...cell, identical: false } : cell)) }]);
  if (forgotten.ok) probes.push('the no-default-skin probe with an A10 cell read as differing still read ok');
  rmSync(noDefaultDirs.dir, { recursive: true, force: true });
  const t = c.families.get(family);
  const held = probes.length === 0;
  say(
    'VF13_CUT_4C5AS_STEPPED_POSES_ARE_THE_SAME_ON_BOTH_SIDES_AT_EVERY_POSE_A10_ASKS_FOR',
    held,
    probeDetail(
      held,
      probes,
      `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk: ${family} ${t?.equal ?? 0} of ${t?.questions ?? 0} question(s) alike over ${t?.values ?? 0} number(s), ${t?.refused.length ?? 0} refused by the core by name; ` +
        `issue #1034's probe at /3 and /2, every answer alike: ${probeRows.join('; ')}; the overlay probe with a scale chain past the largest double, its walk wrapping [${wrapping.join(', ')}] and stepping its physics: ${nonFinite?.equal ?? 0} of ${nonFinite?.questions ?? 0} alike over ${nonFinite?.values ?? 0} number(s), A10 ${JSON.stringify(brokenSpine[0] ?? '').slice(0, 140)} on both sides; ` +
        `one value off moves the family: ${named.join('; ')}; the inactive-bone probe (HISTORY bones spelled by name) ${inactiveAsked?.equal ?? 0} of ${inactiveAsked?.questions ?? 0} alike; ` +
        `issue #1051's class through verdictRow, posed with no skin set: ${a10Cells.length} A10 line set(s) compared identical, the verdict ${JSON.stringify(noDefaultLast.split(' — ')[0])}, and with one A10 cell read as differing ${forgotten.ok ? 'ok' : 'DIFFERING'}`,
      (count) => `${count} difference(s) between the suppliers' stepped poses:`,
    ),
    'issue #1025, cut 4c-5a: A10 reads every pose of a looping walk and the first number of one that is not finite, and no other gate held the core\'s walk at the poses A10 asks for — so A10 runs over spine-core\'s poses and every pose it asks for is asked of the model side too, NaN and Infinity spelled as what they are',
  );
}
