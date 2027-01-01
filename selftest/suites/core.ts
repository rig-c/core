import { readTallyHarnessSources } from '../support/harness-sources.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { coreRefusal } from '../support/model-probes.ts';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE, type ModelSlot } from '../../src/model.ts';
import { compareDumps, dumpSkeleton, loadOracleData, type OracleDump, uvSourceOf, coreDump } from '../../tools/pose_oracle.ts';
import { galleryRecipe, treeRecipes, runRecipe } from '../../tools/emit_hashes.ts';
import {
  foldInheritMode,
  readBlend,
  readModel,
  type CompiledDocument,
  type CoreBlendMode,
  type SetupEvaluator,
} from '../../src/core/index.ts';
import { clipTriangles, type TriangleClipper } from '../../src/core/clipping.ts';
import {
  buildRecipes,
  CLIPPED_CENSUS_FIELDS,
  clippedReachLines,
  GATE_BLOCKS,
  timelineKindLines,
  constraintKindLines,
  GATE_OPTIONS,
  gateBuilt,
  gateVerdict,
  slotCensusOf,
  slotReachLines,
  STEPPED_OPTIONS,
  type BuiltRow,
  skinReachLines,
} from '../../tools/core_gate.ts';
import { modeMatrix, worldTransforms, type CoreInheritMode } from '../../src/core/world.ts';
import {
  ADMITTED_CONSTRAINT_KINDS,
  type ConstraintPlant,
  type CoreConstraintRecord,
  type CoreTransformRecord,
} from '../../src/core/constraints.ts';
import { ROOT } from '../support/root.ts';
import type { CoreUnitChild, CoreUnitInput, CoreUnitList, CoreUnitName, CoreUnitResult } from '../support/core-unit.ts';
import { dependencies, type GalleryContext, type CoreContext } from './core/context.ts';
import { checkReaderBoundaries } from './core/reader-boundaries.ts';
import { runCoRead } from './core/co-read.ts';
import { runCoSetup } from './core/co-setup.ts';
import { runCl, runClAfterCorpus } from './core/cl.ts';
import { runCa } from './core/ca.ts';
import { runCc, runCcAfterCorpus } from './core/cc.ts';
import { runCq, runCqAfterCorpus } from './core/cq.ts';
import { runCk, runCkAfterCorpus } from './core/ck.ts';
import { runCp } from './core/cp.ts';
import { runCkPath } from './core/ck-path.ts';
import { runSc, runScAfterCorpus } from './core/sc.ts';
import { runCd, runCdAfterCorpus } from './core/cd.ts';
import { runCu } from './core/cu.ts';
import { runCn, runCnAfterCorpus } from './core/cn.ts';
import { runCcUnposed } from './core/cc-unposed.ts';
import { runCoUnposed } from './core/co-unposed.ts';
import { runCr } from './core/cr.ts';
import { runCw } from './core/cw.ts';
import { runCy } from './core/cy.ts';
import { runCz } from './core/cz.ts';
import { runCoAdditive } from './core/co-additive.ts';
import { runCoTracks } from './core/co-tracks.ts';
import { runCoClock } from './core/co-clock.ts';
import { runCoPhysics } from './core/co-physics.ts';
import { runCoSliders } from './core/co-sliders.ts';
import { runCoOrder } from './core/co-order.ts';

export { initializeCoreSuite, type CorpusCaseVerdict } from './core/context.ts';
export { sliderCombinationFixture } from './core/co-sliders.ts';

export function runCoreSuite(child: CoreUnitChild | null = null): number {
  const {
    LATER_KINDS,
    corpusCaseVerdict,
    corpusHoleLines,
    CORE_CORPUS_CASES,
    JOBS,
    CORE_UNITS,
    CORE_UNITS_HEAVIEST_FIRST,
    CORE_UNIT_LISTS,
    coreUnitBatch,
    runStates,
    sameLeaves,
    corpusControlOrder,
    coreSuiteSourcePlant,
    coreCorpusReading,
  } = dependencies;
  /** Issue #1133: false in a core unit's own process, which runs that unit alone and skips every control kept in the parent. */
  const parent = child === null;
  if (parent) console.log('\n── core: rigc\'s own core reads rigc-compiled/1 and dumps the setup bones, slots, draw order and attachments\' world vertices, and every animation\'s bones, slots, draw order, attachments and events at its samples, every constraint kind applied in their order, and the triangles drawn under a clip, as pose-oracle/3 (issues #925, #928, #931, #936, #938, #955, #964) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const root = ROOT;
  const work = mkdtempSync(join(harnessTemp(), 'rigc-core-'));
  // Gallery builds chosen off what their models declare rather than by name:
  // the first with no constraint (the core poses its bones) and, while a
  // constraint kind is left to a later cut (LATER_KINDS), the first declaring
  // one (it leaves its bones out). Since issue #938's path cut every kind is
  // admitted, so no rig is held back and the controls that read one say so
  // (NOTHING_HELD).
  const galleryRoot = join(root, 'gallery');
  const names = parent && existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().filter((n) => existsSync(join(galleryRoot, n, 'rig.json'))) : [];
  const builds: Array<{ name: string; out: string; model: CompiledDocument; text: string }> = [];
  const buildProblems: string[] = child?.input.buildProblems.slice() ?? [];
  // A unit's process reads the gallery builds the parent made, rather than building them again.
  for (const b of child?.input.builds ?? []) builds.push({ ...b, model: readModel(b.text, join(b.out, MODEL_DOCUMENT_FILE)) });
  for (const [i, name] of names.entries()) {
    const built = runRecipe(galleryRecipe(root, name).recipe, join(work, `g${i}`), root);
    const modelPath = join(work, `g${i}`, 'out', MODEL_DOCUMENT_FILE);
    if (built.exits.some((e) => e !== 0) || !existsSync(modelPath)) {
      buildProblems.push(`gallery/${name} built with exits ${JSON.stringify(built.exits)} and ${existsSync(modelPath) ? 'a' : 'no'} model document`);
      continue;
    }
    const text = readFileSync(modelPath, 'utf8');
    builds.push({ name: `gallery/${name}`, out: join(work, `g${i}`, 'out'), model: readModel(text, modelPath), text });
    if (builds.some((b) => b.model.constraints.length === 0) && (LATER_KINDS.length === 0 || builds.some((b) => b.model.constraints.some((c) => !ADMITTED_CONSTRAINT_KINDS.includes(c.kind))))) break;
  }
  const free = builds.find((b) => b.model.constraints.length === 0) ?? null;
  // The rig held back is one declaring a later kind — and only while a later kind exists.
  const held = LATER_KINDS.length === 0 ? null : builds.find((b) => b.model.constraints.some((c) => !ADMITTED_CONSTRAINT_KINDS.includes(c.kind))) ?? null;
  if (parent && free === null) buildProblems.push('no gallery rig built a model that declares no constraint');
  if (parent && LATER_KINDS.length > 0 && held === null) buildProblems.push(`no gallery rig built a model that declares a ${LATER_KINDS.join(', ')} constraint`);
  /** What a control that reads the held-back rig says when there is none to read. */
  const NOTHING_HELD = LATER_KINDS.length === 0 ? '; no later kind: nothing is held back' : '';

  const gallery: GalleryContext = {
    ...dependencies, parent, work, root, names, galleryRoot, buildProblems, free, held, NOTHING_HELD, say,
  };

  runCoRead(gallery);

  // The equivalence gate (issue #925): the tree's recipes built once, then
  // gated with the core's evaluator and with each plant.
  const notes: string[] = child?.input.notes.slice() ?? [];
  const recipes = parent ? treeRecipes(root, (line) => notes.push(line)) : [];
  const built = child?.input.built ?? buildRecipes(recipes, join(work, 'gate'), root);
  const rows = child?.input.rows ?? gateBuilt(built);
  const examplesHole = notes.find((l) => l.startsWith('HOLE')) ?? null;
  // Issue #1004: a floor only a corpus row can clear is written through
  // `corpusFloor` and its control reports through `sayCorpus`, so an absent
  // corpus prints a HOLE by name, as every other corpus suite does, while the
  // same floor unmet with the corpus present stays a FAIL. `TY22` holds both
  // halves and scans this suite for a floor written any other way.
  const corpusFloors = new Set<string>();
  /** A probe only a corpus row can clear, carrying the hole note when the corpus is absent. */
  const corpusFloor = (text: string): string => {
    const line = `${text}${examplesHole === null ? '' : ` (${examplesHole})`}`;
    corpusFloors.add(line);
    return line;
  };
  /** `say` for a control holding a corpus floor: it takes the probes rather than a boolean, so the verdict can read who is absent. */
  const sayCorpus = (name: string, probes: readonly string[], clean: string, why: string): void => {
    const verdict = corpusCaseVerdict(probes, corpusFloors, examplesHole);
    CORE_CORPUS_CASES.push({ name, verdict, absent: examplesHole !== null });
    if (verdict === 'HOLE') {
      for (const line of corpusHoleLines(name, probes)) console.log(line);
      return;
    }
    say(name, verdict === 'PASS', probeDetail(verdict === 'PASS', probes, clean), why);
  };
  const compared = rows.filter((r) => r.blocks !== null && r.blocks['setup.bones'].verdict !== 'SKIP');
  /** A non-root bone of `mode` in a built row's model — the rows a plant in that mode must turn red. */
  const usesMode = (r: BuiltRow, mode: CoreInheritMode): boolean => {
    const path = join(r.out, MODEL_DOCUMENT_FILE);
    if (!existsSync(path)) return false;
    return readModel(readFileSync(path, 'utf8')).bones.some((b) => b.parent !== undefined && (b.inheritMode === undefined ? 'normal' : foldInheritMode(b.inheritMode)) === mode);
  };
  /** The core's evaluator with one mode's y axis turned over — the plant, in a copy, never in `src/`. */
  const planted = (mode: CoreInheritMode): SetupEvaluator => (bones, active) =>
    worldTransforms(bones, active, (m, parent, bone) => {
      const out = modeMatrix(m, parent, bone);
      return m === mode ? [out[0], -out[1], out[2], -out[3]] : out;
    });

  // ⚡ Issue #1133: the units. Above `--jobs 1` the controls `CORE_UNITS` names
  // run in `--unit` processes, all started here — the first place every object
  // they read exists — in one batch the suite waits on. Each control's lines and
  // shares are then printed and applied at its own position below (`unit`), so
  // the log and the run state are what `--jobs 1` leaves. In a unit's own
  // process (`child`) this suite runs that unit alone: every control kept in the
  // parent is skipped (`if (parent)`), and the unit's lines are taken, not printed.
  const unitLists: Record<CoreUnitList, string[]> = { probeModels: [], cqModels: [], ckModels: [], pathProbeModels: [], cdModels: [] };
  const unitInput = (name: CoreUnitName): CoreUnitInput => ({ unit: name, builds: builds.map((b) => ({ name: b.name, out: b.out, text: b.text })), buildProblems, notes, built, rows });
  /** Where this suite's corpus cases begin in the run's list (`CO42`). */
  const corpusMark = CORE_CORPUS_CASES.length;
  const batch = parent && JOBS > 1 ? coreUnitBatch(CORE_UNITS.map(unitInput), JOBS) : null;
  const dispatched = new Map((batch ?? []).map((r) => [r.unit, r] as const));
  /** The units this process printed from the batch, in the order it printed them (`CO41`). */
  const replayed: CoreUnitName[] = [];
  /** At `--jobs 1`, what each unit's controls printed and left here, run in this process (`CO41`). */
  const inline = new Map<CoreUnitName, CoreUnitResult>();
  /** Every argument of a `console.log` call as the run's own wrapper joins it into a line. */
  const lineOf = (args: unknown[]): string => args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
  /** Run one unit's controls here and take what they printed and left, printing it too when `forward` (`--jobs 1`), or not (a unit's own process). */
  const taken = (name: CoreUnitName, body: () => void, forward: boolean): CoreUnitResult => {
    const print = console.log;
    const states = runStates();
    const marks = states.map((s) => s.mark());
    const listMarks = CORE_UNIT_LISTS.map((l) => unitLists[l].length);
    const floorsBefore = new Set(corpusFloors);
    const badBefore = bad;
    const lines: string[] = [];
    console.log = (...args: unknown[]): void => {
      lines.push(lineOf(args));
      if (forward) print(...args);
    };
    try {
      body();
    } finally {
      console.log = print;
    }
    return {
      unit: name,
      lines,
      bad: bad - badBefore,
      states: states.map((s, k) => s.since(marks[k])),
      lists: CORE_UNIT_LISTS.map((l, k) => unitLists[l].slice(listMarks[k])),
      floors: [...corpusFloors].filter((f) => !floorsBefore.has(f)),
    };
  };
  /** Run one unit's controls, or print and apply what its process handed back, at their own position. */
  const unit = (name: CoreUnitName, body: () => void): void => {
    if (child !== null) {
      if (child.input.unit === name) child.result = taken(name, body, false);
      return;
    }
    const result = dispatched.get(name);
    if (result === undefined) {
      // As JSON would carry it, so `CO41` compares like with like.
      inline.set(name, JSON.parse(JSON.stringify(taken(name, body, true))) as CoreUnitResult);
      return;
    }
    // The order one process makes them in: the shares, then the lines that report on them.
    runStates().forEach((s, k) => s.apply(result.states[k]));
    CORE_UNIT_LISTS.forEach((l, k) => unitLists[l].push(...result.lists[k]));
    for (const f of result.floors) corpusFloors.add(f);
    for (const line of result.lines) console.log(line);
    bad += result.bad;
    replayed.push(name);
  };

  // TY22 and CO42 inspect the actual corpus floors and sayCorpus calls in
  // this function. Keep those controls here, between their family runners.
  const context: CoreContext = { ...gallery, rows, built, examplesHole, unitLists, unit };

  const coSetup = runCoSetup(context, { compared, usesMode, planted });

  const cl = runCl(context);

  // --- CL04: every row drawing under a clip reads IDENTICAL, and a moved vertex and a flipped winding turn exactly those rows red --
  unit('CL04', () => {
    const probes: string[] = [];
    const judged = built.filter((b) => rows.some((r) => r.name === b.name && r.blocks !== null));
    const drawing = rows.filter((r) => (r.clippedCensus?.drawn ?? 0) > 0);
    for (const r of drawing) for (const block of ['setup.clipped', 'animations.clipped'] as const) if (r.blocks?.[block].verdict !== 'IDENTICAL') probes.push(`${r.name}: ${block} ${r.blocks?.[block].verdict} — ${r.blocks?.[block].why}`);
    if (drawing.length === 0) probes.push(corpusFloor('no compared row draws under a clip, so the gate held nothing'));
    const using = drawing.map((r) => r.name).sort();
    const moved: TriangleClipper = (p, v, t, u) => {
      const r = clipTriangles(p, v, t, u);
      return r.vertices.length === 0 ? r : { ...r, vertices: [r.vertices[0] + 0.001, ...r.vertices.slice(1)] };
    };
    const reached: string[] = [];
    for (const [label, plant] of [['one clipped vertex moved 0.001', moved], ['the winding flipped', (p: readonly number[], v: readonly number[], t: readonly number[], u: readonly number[]) => clipTriangles(p, v, t, u, { flippedWinding: true })]] as Array<[string, TriangleClipper]>) {
      const red = gateBuilt(judged, { clip: plant });
      const turned = red.filter((r) => r.blocks?.['setup.clipped'].verdict === 'DIFF' || r.blocks?.['animations.clipped'].verdict === 'DIFF').map((r) => r.name).sort();
      const others = red.filter((r) => r.blocks !== null && GATE_BLOCKS.some((b) => b !== 'setup.clipped' && b !== 'animations.clipped' && r.blocks?.[b].verdict === 'DIFF')).map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`${label} turned [${turned.join(', ')}] red on the clipped blocks; the rows drawing under a clip are [${using.join(', ')}]`);
      if (others.length > 0) probes.push(`${label} turned another block red on [${others.join(', ')}]`);
      reached.push(`${label} ${turned.length}/${judged.length}`);
    }
    const census = drawing.map((r) => `${r.name} (${CLIPPED_CENSUS_FIELDS.map((f) => `${f} ${r.clippedCensus?.[f]}`).join(', ')})`).join('; ');
    sayCorpus(
      'CL04_EVERY_ROW_DRAWING_UNDER_A_CLIP_READS_IDENTICAL_AND_A_MOVED_VERTEX_AND_A_FLIPPED_WINDING_TURN_EXACTLY_THOSE_ROWS_RED',
      probes,
      `${gateVerdict(rows).line}: the rows drawing under a clip — ${census} — IDENTICAL on setup.clipped and animations.clipped; each plant passed as a copy, never in src/: ${reached.join(', ')} red, exactly those rows, and no other block`,
      'issue #964, construct 6 of #380 §5 admitted: the triangles every region and mesh draws under a strictly convex clip, as spine-core\'s clipper returns them, on the corpus rows that draw under one — the step src/render.ts needs before it can clip through the core (step 3)',
    );
    for (const line of clippedReachLines(rows)) if (line.startsWith('  HOLE')) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  });

  const clAfterCorpus = runClAfterCorpus(context, cl);
  const { DENSE, GRID9 } = clAfterCorpus;

  const ca = runCa(coSetup, clAfterCorpus, context);
  const { timelinePair, exactly } = ca;

  // --- CO19: the blend mode — a probe stating every mode posed as spine-core does, a bad spelling refused, the plant named on exactly the rows stating it --
  unit('CO19', () => {
    const probes: string[] = [];
    let detail = '';
    const MODES: Array<[string, string | undefined, string]> = [
      ['unstated', undefined, 'Normal'], ['normal', 'normal', 'Normal'], ['additive', 'additive', 'Additive'],
      ['multiply', 'multiply', 'Multiply'], ['screen', 'screen', 'Screen'], ['upperFirst', 'Additive', 'Additive'],
    ];
    const blendPair = (extra: Record<string, unknown> = {}): { spine: string; model: string; atlas: string } => timelinePair({
      bones: [{ name: 'root' }],
      slots: MODES.map(([name, blend], i) => ({ name, bone: 'root', attachment: 'r', ...(blend === undefined ? {} : { blend }), ...(i === 0 ? extra : {}) })),
      regions: Object.fromEntries(MODES.map(([name]) => [name, ['r']])),
      slotKeys: Object.fromEntries(MODES.map(([name]) => [name, { rgba: [{ time: 0, color: 'ff000080' }, { time: 1, color: '00ff00ff' }] }])),
    });
    /** The core's blend reading, planted: `Additive` read as `Screen`. */
    const additiveAsScreen = (slot: ModelSlot): CoreBlendMode => (readBlend(slot) === 'Additive' ? 'Screen' : readBlend(slot));
    const pair = blendPair();
    const c = exactly(pair, GRID9);
    const skippedSlots = c.skipped.filter((x) => x.startsWith('setup.slots') || x.startsWith('animations.slots'));
    if (!c.identical || skippedSlots.length > 0) probes.push(`the blend probe read ${c.identical ? `IDENTICAL skipping ${skippedSlots.join(', ')}` : `DIFF — ${c.first}`}`);
    const core = coreDump(readModel(pair.model, 'the blend probe'), GRID9);
    const read = MODES.map(([name]) => core.setup.slots?.find((x) => x[0] === name)?.[8] ?? null);
    if (JSON.stringify(read) !== JSON.stringify(MODES.map((m) => m[2]))) probes.push(`the core read [${read.join(', ')}], not [${MODES.map((m) => m[2]).join(', ')}]`);
    const planted = exactly(pair, GRID9, { blend: additiveAsScreen });
    if (planted.identical || !(planted.first ?? '').includes('slot "additive" blend "Additive" vs "Screen"')) probes.push(`Additive read as Screen, planted in the probe, read ${planted.identical ? 'IDENTICAL' : planted.first}`);
    // The reader: the runtime reads ADDITIVE as no mode and throws on an empty one, so the core refuses both by name.
    for (const [label, blend, expected] of [
      ['all upper case', 'ADDITIVE', 'blend is "ADDITIVE", which the runtime reads as no mode'],
      ['empty', '', 'blend is "", which the runtime reads as no mode'],
      ['a number', 1, 'blend is 1, not a string'],
    ] as Array<[string, unknown, string]>) {
      const refusal = coreRefusal(blendPair({ blend }).model);
      if (!refusal.includes(expected)) probes.push(`a blend ${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming ${JSON.stringify(expected)}`);
    }
    // The corpus: the plant turns exactly the rows stating an additive slot red, on each slot block, and no other block.
    const judged = built.filter((b) => rows.some((r) => r.name === b.name && r.blocks !== null && (r.blocks['setup.slots'].verdict !== 'SKIP' || r.blocks['animations.slots'].verdict !== 'SKIP')));
    const red = gateBuilt(judged, { blend: additiveAsScreen });
    const reached: string[] = [];
    for (const block of ['setup.slots', 'animations.slots'] as const) {
      const using = judged.filter((b) => {
        const row = rows.find((r) => r.name === b.name);
        return row?.blocks?.[block].verdict !== 'SKIP' && (row?.slotCensus?.blendAdditive ?? 0) > 0;
      }).map((b) => b.name);
      const turned = red.filter((r) => r.blocks?.[block].verdict === 'DIFF').map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`the plant turned [${turned.join(', ')}] red on ${block}; the rows stating an additive slot are [${using.join(', ')}]`);
      if (using.length === 0) probes.push(corpusFloor(`no compared row states an additive slot on ${block}, so the plant had no corpus row to turn red`));
      reached.push(`${block} ${turned.length}/${judged.length}`);
    }
    const elsewhere = red.filter((r) => (['setup.bones', 'setup.attachments', 'setup.clips', 'animations.bones'] as const).some((b) => r.blocks?.[b].verdict === 'DIFF')).map((r) => r.name);
    if (elsewhere.length > 0) probes.push(`the plant turned a block other than the slots red on [${elsewhere.join(', ')}]`);
    // The census counts the modes, and every mode no compared row states is a HOLE the probe above covers.
    const total = (f: 'blendNormal' | 'blendAdditive' | 'blendMultiply' | 'blendScreen'): number => rows.reduce((sum, r) => sum + (r.slotCensus?.[f] ?? 0), 0);
    const holes = slotReachLines(rows).filter((l) => l.startsWith('  HOLE  slots blend')).map((l) => /slots (\S+):/.exec(l)?.[1] ?? l);
    const probeCensus = slotCensusOf(pair.model);
    const uncovered = holes.filter((f) => (probeCensus[f as 'blendNormal'] ?? 0) === 0);
    if (uncovered.length > 0) probes.push(`no compared row and not the probe states ${uncovered.join(', ')}`);
    if (slotReachLines(rows).some((l) => l.includes('no blend field'))) probes.push('the slots\' reach still says the row has no blend field');
    detail = `${MODES.length} slots stating none, the four modes and one upper-cased first letter, under an animation keying their colour, exact at tolerance 0 against spine-core on setup.slots and animations.slots; ADDITIVE, an empty blend and a number refused by name; Additive read as Screen, planted, named at "additive" and red on exactly the compared rows stating an additive slot — ${reached.join(', ')} — no other block moved; the corpus states ${total('blendAdditive')} additive, ${total('blendMultiply')} multiply, ${total('blendScreen')} screen and ${total('blendNormal')} normal slot(s), the HOLE(s) [${holes.join(', ')}] each stated by the probe`;
    sayCorpus(
      'CO19_THE_BLEND_MODE_IS_POSED_AS_SPINE_CORE_DOES_AND_A_PLANT_TURNS_EXACTLY_THE_ROWS_STATING_IT_RED',
      probes,
      detail,
      'issue #933: the slot row gained the blend mode, so the 36 corpus slots stating one are judged; the reader takes the eight spellings the runtime was measured to read as a mode and refuses the rest, and a plant that reddened every row would not show the gate reads the mode at all',
    );
  });

  const cc = runCc(clAfterCorpus, context);

  // --- CC09: every row declaring only ik and transform poses its bones, vertices and samples as spine-core does --
  unit('CC09', () => {
    const probes: string[] = [];
    const admittedOnly = (b: BuiltRow): CompiledDocument | null => {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (!existsSync(path)) return null;
      const m = readModel(readFileSync(path, 'utf8'), path);
      // Only ik and transform, as the name says: the rows declaring a path are CP09's, the physics and slider rows CQ09's.
      return m.constraints.length > 0 && m.constraints.every((c) => c.kind === 'ik' || c.kind === 'transform') ? m : null;
    };
    let judged = 0;
    let denseSamples = 0;
    const kinds = new Set<string>();
    for (const b of built) {
      const model = admittedOnly(b);
      const row = rows.find((r) => r.name === b.name);
      if (model === null || row === undefined || row.blocks === null) continue;
      judged++;
      for (const c of model.constraints) kinds.add(c.kind);
      for (const block of ['setup.bones', 'setup.attachments', 'setup.clips', 'animations.bones'] as const) {
        if (row.blocks[block].verdict !== 'IDENTICAL') probes.push(`${b.name}: ${block} ${row.blocks[block].verdict} — ${row.blocks[block].why}`);
      }
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), DENSE);
      const c = compareDumps(spine, coreDump(model, DENSE), { xy: 0, m: 0 });
      if (!c.identical) probes.push(`${b.name} at 200 dense samples: ${c.first}`);
      denseSamples += c.boneSamples;
    }
    for (const r of rows) {
      if (r.blocks === null || r.blocks['setup.bones'].verdict !== 'SKIP') continue;
      const why = r.blocks['setup.bones'].why ?? '';
      if (!new RegExp(`(${LATER_KINDS.join('|')})[^;]*constraints are not admitted`).test(why)) probes.push(`${r.name}: skipped without naming a later kind — ${why}`);
    }
    if (judged === 0 || !kinds.has('ik') || !kinds.has('transform')) probes.push(corpusFloor(`${judged} row(s) declare only ik and transform (kinds ${[...kinds].join(', ')}), so the corpus held ${judged === 0 ? 'nothing' : 'one kind only'}`));
    sayCorpus(
      'CC09_EVERY_ROW_DECLARING_ONLY_IK_AND_TRANSFORM_POSES_ITS_BONES_VERTICES_AND_SAMPLES_AS_SPINE_CORE_DOES',
      probes,
      `${gateVerdict(rows).line}: ${judged} row(s) declaring only ik and transform IDENTICAL on setup.bones, setup.attachments, setup.clips and animations.bones, and again at 200 dense samples at tolerance 0 (${denseSamples} bone-samples); ${LATER_KINDS.length === 0 ? 'no row skipped, since no kind is left to a later cut' : `every row still skipped names ${LATER_KINDS.join(', ')}`}`,
      'issue #938, construct 5\'s first cut admitted: the rows whose constraints are all ik and transform are judged on every block the core poses, and a row carrying a later kind stays SKIP naming it (#380 §4 — a construct not admitted is SKIP by name, never a pass)',
    );
  });

  // --- CC10: a mix scaled, a bend flipped and two constraints swapped in a copy each turn exactly the rows using them red --
  unit('CC10', () => {
    const probes: string[] = [];
    const targets = built.filter((b) => {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (!existsSync(path)) return false;
      const m = readModel(readFileSync(path, 'utf8'), path);
      // Only ik and transform, as the detail says: the rows declaring a path are CP10's, the physics and slider rows CQ10's.
      return m.constraints.length > 0 && m.constraints.every((c) => c.kind === 'ik' || c.kind === 'transform');
    });
    const declares = (b: BuiltRow, test: (records: CoreConstraintRecord[]) => boolean): boolean => test(readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).constraints.flatMap((c) => (c.record === undefined ? [] : [c.record])));
    const swapFirstChain = (records: CoreConstraintRecord[]): CoreConstraintRecord[] => {
      // The first two constraints where the later one reads a bone the earlier one moves: swapping them changes what it reads.
      for (let i = 0; i + 1 < records.length; i++) {
        const [a, b] = [records[i], records[i + 1]];
        if ((a.kind !== 'ik' && a.kind !== 'transform') || (b.kind !== 'ik' && b.kind !== 'transform')) continue;
        const moves = new Set(a.bones);
        const reads = b.kind === 'ik' ? b.target : b.source;
        if (moves.has(reads) || b.bones.some((x) => moves.has(x))) return [...records.slice(0, i), b, a, ...records.slice(i + 2)];
      }
      return records;
    };
    const PLANTS: Array<[string, ConstraintPlant, (records: CoreConstraintRecord[]) => boolean]> = [
      ['every ik mix × 0.9', (rs) => rs.map((r) => (r.kind === 'ik' ? { ...r, mix: r.mix * 0.9 } : r)), (rs) => rs.some((r) => r.kind === 'ik' && r.mix !== 0)],
      ['every two-bone bend flipped', (rs) => rs.map((r) => (r.kind === 'ik' && r.bones.length === 2 ? { ...r, bendPositive: !r.bendPositive } : r)), (rs) => rs.some((r) => r.kind === 'ik' && r.bones.length === 2)],
      ['every transform mix × 0.9', (rs) => rs.map((r) => (r.kind === 'transform' ? { ...r, mixes: Object.fromEntries(Object.entries(r.mixes).map(([k, v]) => [k, v * 0.9])) as CoreTransformRecord['mixes'] } : r)), (rs) => rs.some((r) => r.kind === 'transform')],
      ['the first two constraints of a chain swapped', swapFirstChain, (rs) => swapFirstChain(rs) !== rs],
    ];
    const lines: string[] = [];
    for (const [label, plant, uses] of PLANTS) {
      const planted = gateBuilt(targets, { constraints: plant });
      const red = planted.filter((r) => r.blocks !== null && (r.blocks['setup.bones'].verdict === 'DIFF' || r.blocks['animations.bones'].verdict === 'DIFF')).map((r) => r.name);
      const using = targets.filter((b) => declares(b, uses)).map((b) => b.name);
      // A plant no row uses is a floor; a plant a row uses that turns nothing red is a fault on any machine.
      if (red.length === 0) probes.push(using.length === 0 ? corpusFloor(`${label}: no row went red`) : `${label}: no row went red`);
      if (red.some((n) => !using.includes(n))) probes.push(`${label}: red on ${red.filter((n) => !using.includes(n)).join(', ')}, which do not use it`);
      if (planted.some((r) => r.blocks !== null && r.blocks['setup.slots'].verdict === 'DIFF')) probes.push(`${label}: turned a slot row red`);
      lines.push(`${label} ${red.length} of ${targets.length} red (${using.length} using it)`);
    }
    sayCorpus(
      'CC10_A_MIX_SCALED_A_BEND_FLIPPED_AND_TWO_CONSTRAINTS_SWAPPED_IN_A_COPY_EACH_TURN_ONLY_ROWS_USING_THEM_RED',
      probes,
      `over the ${targets.length} rows declaring only ik and transform: ${lines.join('; ')}; no slot row moved`,
      'issue #380 §5: a construct is admitted when its planted difference turns the gate red on the rows using it — a gate nobody has seen fail is not a gate. The plant is a copy passed through the core\'s `constraints` hook, never a change in src/',
    );
  });

  runCcAfterCorpus(context, cc);

  if (parent) checkReaderBoundaries(say);
  const cq = runCq(coSetup, cc, context, clAfterCorpus);

  // --- CQ09: every row declaring a physics or slider constraint poses every block as spine-core does, or leaves one out by name --
  if (parent) {
    const probes: string[] = [];
    let judged = 0;
    let denseSamples = 0;
    const kinds = new Set<string>();
    for (const b of built) {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      const row = rows.find((r) => r.name === b.name);
      if (!existsSync(path) || row === undefined || row.blocks === null) continue;
      const model = readModel(readFileSync(path, 'utf8'), path);
      if (!model.constraints.some((c) => c.kind === 'physics' || c.kind === 'slider') || !model.constraints.every((c) => ADMITTED_CONSTRAINT_KINDS.includes(c.kind))) continue;
      judged++;
      for (const c of model.constraints) kinds.add(c.kind);
      // Every block the gate judges; since issue #955 a slider's deform at setup is posed, so none is left out.
      for (const block of GATE_BLOCKS) {
        const v = row.blocks[block];
        if (v.verdict !== 'IDENTICAL') probes.push(`${b.name}: ${block} ${v.verdict} — ${v.why}`);
      }
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), DENSE);
      const c = compareDumps(spine, coreDump(model, DENSE), { xy: 0, m: 0 });
      if (!c.identical) probes.push(`${b.name} at 200 dense samples: ${c.first}`);
      denseSamples += c.boneSamples;
    }
    if (!kinds.has('physics') || !kinds.has('slider')) probes.push(corpusFloor(`the rows judged declare ${[...kinds].join(', ') || 'nothing'}, so the corpus held ${kinds.has('physics') ? 'no slider' : 'no physics constraint'}`));
    const kindLines = constraintKindLines(rows, new Map(built.map((b) => [b.name, existsSync(join(b.out, MODEL_DOCUMENT_FILE)) ? readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).constraints.map((x) => x.kind) : []])));
    for (const line of kindLines.filter((l) => /KIND {2}(physics|slider):/.test(l))) if (!/ 0 SKIP$/.test(line)) probes.push(`a kind line still names a SKIP: ${line.trim()}`);
    sayCorpus(
      'CQ09_EVERY_ROW_DECLARING_A_PHYSICS_OR_SLIDER_CONSTRAINT_POSES_EVERY_BLOCK_AS_SPINE_CORE_DOES',
      probes,
      `${gateVerdict(rows).line}: ${judged} row(s) declaring a physics or slider constraint IDENTICAL on every block the gate judges, and again at 200 dense samples at tolerance 0 (${denseSamples} bone-samples); the physics and slider kind lines name no SKIP`,
      'issue #938, construct 5\'s third cut admitted: the physics constraint under Physics.none and the slider, on the rows that declare them. A slider\'s deform at setup stayed absent by name until issue #955 posed deform timelines (src/core/deform.ts); gallery/look\'s setup.attachments, the one block it held back, is judged now',
    );
  }

  runCqAfterCorpus(context, cq);

  const ck = runCk(cc, cq, context);
  const { stepOptions, ckModels } = ck;

  // --- CK08: every row stepped poses its bones as spine-core does, and every row declaring physics is among them --
  if (parent) {
    const probes: string[] = [];
    const declaring: string[] = [];
    let dense = 0;
    for (const b of built) {
      const row = rows.find((r) => r.name === b.name);
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (row === undefined || !existsSync(path)) continue;
      if (row.stepped === undefined || row.stepped.verdict !== 'IDENTICAL') probes.push(`${b.name}: stepped ${row.stepped?.verdict ?? 'not run'} — ${row.stepped?.why ?? row.why}`);
      if (row.stepped !== undefined && row.stepped.dt !== STEPPED_OPTIONS.dt) probes.push(`${b.name}: the documents state dt ${row.stepped.dt}, the gate's is ${STEPPED_OPTIONS.dt}`);
      const model = readModel(readFileSync(path, 'utf8'), path);
      if (!model.constraints.some((c) => c.kind === 'physics')) continue;
      declaring.push(b.name);
      // Again at another dt, not a multiple of the fixed step, over sixty irr samples.
      const options = stepOptions(0.013, 60, 'irr');
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), options);
      const c = compareDumps(spine, coreDump(model, options), { xy: 0, m: 0 });
      if (!c.identical) probes.push(`${b.name} at dt 0.013, sixty irr samples: ${c.first}`);
      dense += c.boneSamples;
    }
    if (declaring.length === 0) probes.push(corpusFloor(`no row declares a physics constraint`));
    sayCorpus(
      'CK08_EVERY_ROW_STEPPED_POSES_ITS_BONES_AS_SPINE_CORE_DOES_AND_THE_PHYSICS_ROWS_AGAIN_AT_ANOTHER_DT',
      probes,
      `${gateVerdict(rows).line}: every row IDENTICAL on setup.bones and animations.bones under --physics step --dt 1/60, both documents stating that dt; the ${declaring.length} row(s) declaring a physics constraint (${declaring.join(', ')}) again at dt 0.013 over sixty irr samples, exact (${dense} bone-samples)`,
      'issue #956\'s admission: the rows declaring physics identical with the step on — and every other row too, since a stepped walk re-poses every animated bone at every step',
    );
  }

  runCkAfterCorpus(context, ck, cc, clAfterCorpus);

  const cp = runCp(cc, context, clAfterCorpus);

  runCkPath(context, cp, cc, ck, cq, clAfterCorpus);

  const sc = runSc(ck, context);
  const { scPair, scOff, scSpineWalk, SC_OPTIONS, SC_RAW, FROM_ZERO, scRows, scList } = sc;

  // --- SC02: without a reset key the schedule change moves nothing — the probe and every tree row stepped read the same bytes under either reading --
  if (parent) {
    const probes: string[] = [];
    const bare = scPair([]);
    ckModels.push(bare.model);
    const bareModel = readModel(bare.model, 'the #960 probe without its key');
    if (scOff(scSpineWalk(bare.spine, '', 'player', SC_OPTIONS), scSpineWalk(bare.spine, '', 'from0', SC_OPTIONS)).length > 0) probes.push('the probe without its key: spine-core moves between the two readings');
    if (JSON.stringify(coreDump(bareModel, SC_RAW)) !== JSON.stringify(coreDump(bareModel, SC_RAW, FROM_ZERO))) probes.push('the probe without its key: the core\'s dump moves under the old schedule');
    const keyed = rows.filter((r) => (r.stepped?.census['timeline.reset'] ?? 0) > 0).map((r) => r.name);
    const physicsRows: string[] = [];
    let animations = 0;
    for (const b of built) {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (!existsSync(path)) continue;
      const model = readModel(readFileSync(path, 'utf8'), path);
      if (!model.constraints.some((c) => c.kind === 'physics') || keyed.includes(b.name)) continue;
      physicsRows.push(b.name);
      for (const options of [{ ...STEPPED_OPTIONS, raw: true }, STEPPED_OPTIONS]) {
        if (JSON.stringify(coreDump(model, options)) !== JSON.stringify(coreDump(model, options, FROM_ZERO))) probes.push(`${b.name}${options.raw === true ? ' under --raw' : ''}: the core's stepped dump moves under the old schedule`);
      }
      const spine = readFileSync(join(b.out, 'skeleton.json'), 'utf8');
      const atlas = readFileSync(join(b.out, 'skeleton.atlas'), 'utf8');
      const oracle = scRows(dumpSkeleton(loadOracleData(spine, atlas, b.out), { ...STEPPED_OPTIONS, raw: true }));
      const from0 = scSpineWalk(spine, atlas, 'from0', STEPPED_OPTIONS);
      oracle.forEach((_a, ai) => {
        animations++;
        const off = scOff(oracle, from0, ai);
        if (off.length > 0) probes.push(`${b.name} animation ${ai}: the oracle's stepped dump off the old schedule at samples ${scList(off)}`);
      });
    }
    if (physicsRows.length === 0) probes.push(corpusFloor(`no tree row declares a physics constraint without a reset key`));
    sayCorpus(
      'SC02_WITHOUT_A_RESET_KEY_THE_SCHEDULE_CHANGE_MOVES_NOTHING_ON_THE_PROBE_OR_A_TREE_ROW',
      probes,
      `the probe without its key: spine-core and the core read the same bytes under both readings; ${keyed.length} of ${built.length} tree rows key a physics reset${keyed.length === 0 ? ' (the stepped census\'s timeline.reset HOLE: SC01\'s probe is the only reading of a crossed key)' : ` (${keyed.join(', ')})`}; the ${physicsRows.length} row(s) declaring physics without one (${physicsRows.join(', ')}): the core's stepped dump the same bytes under the old schedule, grid and --raw, and the oracle's --raw bones equal to the old schedule's to the bit over ${animations} animation(s)`,
      'issue #960: the schedule change decides only when a reset key fires, so a row keying none must read the same bytes before and after it — the stepped gate\'s rows moved by it are exactly the rows keying a reset',
    );
  }

  runScAfterCorpus(context, sc);

  const cd = runCd(cc, context, clAfterCorpus);
  const { blocksSkipped } = cd;

  // --- CD06: every row carrying a deform, sequence, draw-order or event timeline reads IDENTICAL on the block it changes, at 200 dense samples too --
  unit('CD06', () => {
    const probes: string[] = [];
    const kindLines = timelineKindLines(rows);
    for (const line of kindLines) if (!/ 0 SKIP$/.test(line) || / DIFF/.test(line)) probes.push(`a kind line names a SKIP or a DIFF: ${line.trim()}`);
    let dense = 0;
    let vertexSamples = 0;
    const carrying: string[] = [];
    for (const b of built) {
      const row = rows.find((r) => r.name === b.name);
      const census = row?.animationCensus;
      if (row === undefined || census === null || census === undefined || (census.deform + census.sequence + census.drawOrder + census.events) === 0) continue;
      carrying.push(b.name);
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), DENSE);
      const modelText = readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8');
      const c = compareDumps(spine, coreDump(readModel(modelText), DENSE, {}, uvSourceOf(readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), modelText)), { xy: 0, m: 0 });
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${b.name} at 200 dense samples: ${blocksSkipped(c).join('; ') || c.first}`);
      else dense++;
      vertexSamples += c.rows.reduce((n, r) => n + r.vertices, 0);
    }
    // gallery/look's setup.attachments: the one public SKIP #938 left, a slider applying its deform at setup — judged now.
    const look = rows.find((r) => r.name === 'gallery/look');
    if (look === undefined) probes.push('gallery/look was not gated, so the block #938 left out was not judged');
    else if (look.blocks?.['setup.attachments'].verdict !== 'IDENTICAL') probes.push(`gallery/look setup.attachments ${look.blocks?.['setup.attachments'].verdict ?? look.verdict} — ${look.blocks?.['setup.attachments'].why ?? look.why}`);
    if (carrying.length === 0) probes.push(corpusFloor(`no row carries a timeline of construct 4's remainder`));
    sayCorpus(
      'CD06_EVERY_ROW_CARRYING_A_DEFORM_SEQUENCE_DRAW_ORDER_OR_EVENT_TIMELINE_READS_IDENTICAL_ON_THE_BLOCK_IT_CHANGES',
      probes,
      `${gateVerdict(rows).line}; ${kindLines.map((l) => l.trim().replace(/ \(.*?\)/g, '')).join(' | ')}; ${dense} of ${carrying.length} row(s) carrying one exact on every block at 200 dense samples, tolerance 0 (${vertexSamples} vertex-samples); gallery/look's setup.attachments IDENTICAL`,
      'issue #955, the remainder of construct 4 admitted per kind: the block each kind changes IDENTICAL on every corpus row carrying it — a deform the attachments (and gallery/look\'s setup, where a slider applies one), a draw-order key the draw order, an event key the events. No public row keys a sequence: CD08\'s probe is its only reading',
    );
    for (const line of kindLines) console.log(`          ${line.trim()}`);
  });

  runCdAfterCorpus(context, cd, clAfterCorpus, cc);

  runCu(context, cd);

  const cn = runCn(cc, cd, context);

  // --- CN05: on a row declaring one skin, that skin's dump is the merged dump, so the gate does not run it twice --
  if (parent) {
    const probes: string[] = [];
    let one = 0;
    let dumps = 0;
    for (const b of built) {
      const skeleton = join(b.out, 'skeleton.json');
      if (b.exits.some((e) => e !== 0) || !existsSync(skeleton)) continue;
      const data = loadOracleData(readFileSync(skeleton, 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.name);
      if (data.skins.length !== 1) continue;
      one++;
      for (const physics of ['none', 'step'] as const) {
        const strip = (d: OracleDump): string => JSON.stringify({ ...d, options: null });
        const merged = strip(dumpSkeleton(data, { ...GATE_OPTIONS, physics, dt: physics === 'step' ? 1 / 60 : null }));
        const named = strip(dumpSkeleton(data, { ...GATE_OPTIONS, skin: data.skins[0].name, physics, dt: physics === 'step' ? 1 / 60 : null }));
        dumps += 2;
        if (named !== merged) probes.push(`${b.name}: under --physics ${physics}, --skin ${data.skins[0].name} and --skin all differ`);
      }
      const row = rows.find((r) => r.name === b.name);
      if (row !== undefined && (row.perSkin ?? []).length !== 0) probes.push(`${b.name}: the gate ran ${(row.perSkin ?? []).length} per-skin run(s) on a one-skin row`);
    }
    if (one === 0) probes.push(corpusFloor(`no built row declares exactly one skin`));
    const several = rows.filter((r) => (r.perSkin ?? []).length > 0).length;
    const hole = skinReachLines(rows);
    if (several === 0 && !hole[0].startsWith('  HOLE  per skin: no row declares several skins')) probes.push(`no row declares several skins and the reach line reads ${JSON.stringify(hole[0])}`);
    sayCorpus(
      'CN05_ON_A_ONE_SKIN_ROW_THAT_SKINS_DUMP_IS_THE_MERGED_DUMP_SO_THE_GATE_RUNS_IT_ONCE',
      probes,
      `${one} one-skin row(s), ${dumps} spine-core dumps: under --physics none and step, --skin <its skin> equals --skin all in every block; the gate ran no per-skin run on any of them, and with ${several} row(s) declaring several skins the reach line ${several === 0 ? 'names the HOLE' : 'names them'}`,
      'issue #932: on a one-skin row the per-skin run would repeat the merged one, so the gate does not pay for it — the measurement that licenses that is re-taken on every run rather than asserted',
    );
    if (several === 0) console.log(`          ⚠️ HOLE: no tree row declares several skins, so the per-skin runs judge nothing here; CN01–CN04's probes are the reading of the rule`);
  }

  runCnAfterCorpus(context, cd, cn);

  const ccUnposed = runCcUnposed(cn, cc, cd, context);

  runCoUnposed(context, ccUnposed, cd);

  const cr = runCr(cc, context, coSetup, ck, cd, clAfterCorpus, ccUnposed, cq, cp);

  runCw(context, cr, cc, ccUnposed);

  runCy(context, cp, cc);

  runCz(context, cq, cr);

  runCoAdditive(context);

  runCoTracks(context, cl);

  runCoClock(context);

  runCoPhysics(context);

  runCoSliders(context);

  runCoOrder(context);

  // --- CO41: a unit's lines are the lines --jobs 1 prints, in the units' order (issue #1133) --
  // The units above ran at this run's --jobs, and the log is one text at any
  // --jobs exactly when each unit hands back what its controls print in this
  // process and the parent prints the units in their order. Held on the two
  // cheapest units, in `RH08`'s shape: run here at --jobs 1 against the same
  // two in `--unit` processes, or, above it, one process after another against
  // the batch's, to every leaf — lines, FAIL count and every share. Planted: a
  // parent that interleaves the two units' lines, which must be read.
  if (parent) {
    const probes: string[] = [];
    const cheap: CoreUnitName[] = ['CQ10', 'CK07'];
    const alone = coreUnitBatch(cheap.map(unitInput), 1);
    const compared: string[] = [];
    cheap.forEach((name, k) => {
      const ran = inline.get(name) ?? dispatched.get(name);
      if (ran === undefined) {
        probes.push(`${name} neither ran here nor came back from the batch`);
        return;
      }
      const differ = sameLeaves(alone[k], ran, name);
      if (differ.length > 0) probes.push(`${name} alone in a --unit process and in this run: ${differ.slice(0, 3).join('; ')}`);
      compared.push(`${name} (${ran.lines.length} line(s))`);
    });
    const printed = batch === null ? [...inline.keys()] : replayed;
    if (JSON.stringify(printed) !== JSON.stringify(CORE_UNITS)) probes.push(`the units printed in the order [${printed.join(', ')}], not [${CORE_UNITS.join(', ')}]`);
    if (JSON.stringify([...CORE_UNITS_HEAVIEST_FIRST].sort()) !== JSON.stringify([...CORE_UNITS].sort())) probes.push(`the claim order [${CORE_UNITS_HEAVIEST_FIRST.join(', ')}] is not the units [${CORE_UNITS.join(', ')}], each once`);
    // The plant: the two units' lines interleaved, as a parent printing each line when it arrived would.
    const inOrder = [...alone[0].lines, ...alone[1].lines];
    const interleaved = alone[0].lines.flatMap((line, k) => [line, ...(k < alone[1].lines.length ? [alone[1].lines[k]] : [])]).concat(alone[1].lines.slice(alone[0].lines.length));
    const plantAt = inOrder.findIndex((line, k) => line !== interleaved[k]);
    if (plantAt < 0) probes.push('the interleaved plant printed the units\' lines in their order, so it cannot be told apart');
    const sent = JSON.stringify(unitInput(cheap[0])).length;
    const back = alone.reduce((n, r) => n + JSON.stringify(r).length, 0);
    const held = probes.length === 0;
    say(
      'CO41_A_CORE_UNITS_LINES_AND_SHARES_ARE_WHAT_JOBS_1_LEAVES_IN_THE_UNITS_ORDER',
      held,
      probeDetail(
        held,
        probes,
        `${CORE_UNITS.length} unit(s), printed in the units' order; ${compared.join(' and ')}, each run alone in a --unit process, against this run's — in this process at --jobs 1, the batch's above it: equal at every leaf of the lines, the FAIL count and every share — ` +
          `${sent} character(s) of input per unit crossed as JSON, ${back} came back from the two; the plant (their lines interleaved) is read at line ${plantAt + 1}`,
      ),
      'issue #1133: --jobs decides when a core unit runs and never what the suite prints, which holds only while a unit hands back what its controls print in one process and the parent prints the units in their order',
    );
  }

  // --- CO42: a unit's corpus cases are applied at its own position (issue #1133) --
  // `TY22` reads every core control's corpus verdict, and a shard or a merge
  // reads the run state in order. The cases this suite left are its `sayCorpus`
  // controls in source order exactly when each unit's share was applied at its
  // control's position. Planted: a unit's cases dropped, which `TY22`'s reading
  // counts, and the units' cases applied at the end, which it does not — its
  // reading is a count, so the order is read here, by name.
  if (parent) {
    const probes: string[] = [];
    const order = corpusControlOrder(readTallyHarnessSources(root));
    const orderPlant = (names: readonly string[]): string[] => corpusControlOrder(coreSuiteSourcePlant(
      names.map((name) => `    sayCorpus(${JSON.stringify(name)});`).join('\n'),
    ));
    const movedOrder = orderPlant(['ZZ01_A', 'ZZ02_B']);
    const reversedOrder = orderPlant(['ZZ02_B', 'ZZ01_A']);
    const cases = CORE_CORPUS_CASES.slice(corpusMark);
    const firstApart = (list: ReadonlyArray<{ name: string }>, expected: readonly string[] = order): string | null => {
      const at = expected.findIndex((name, k) => list[k]?.name !== name);
      return at < 0 && list.length === expected.length ? null : `case ${at < 0 ? expected.length + 1 : at + 1}: ${list[at < 0 ? expected.length : at]?.name ?? 'nothing'} where ${expected[at] ?? 'nothing'} belongs`;
    };
    const movedCases = [{ name: 'ZZ01_A' }, { name: 'ZZ02_B' }];
    const reversedRead = firstApart(movedCases, reversedOrder);
    if (firstApart(movedCases, movedOrder) !== null || reversedRead !== 'case 1: ZZ01_A where ZZ02_B belongs') {
      probes.push(`a moved core suite read [${movedOrder}] before reversal and [${reversedOrder}] after: ${reversedRead ?? 'no mismatch'}`);
    }
    const unitOf = (name: string): CoreUnitName | undefined => CORE_UNITS.find((u) => u.split('+').includes(name.split('_')[0]));
    const fromUnits = cases.filter((c) => unitOf(c.name) !== undefined);
    const real = firstApart(cases);
    if (order.length === 0) probes.push('no sayCorpus control was read off runCoreSuite, so the order holds nothing');
    if (real !== null) probes.push(`the corpus cases this suite left are not its sayCorpus controls in source order — ${real}`);
    const dropUnit = fromUnits.length === 0 ? undefined : unitOf(fromUnits[0].name);
    const dropped = cases.filter((c) => unitOf(c.name) !== dropUnit);
    const atEnd = [...cases.filter((c) => unitOf(c.name) === undefined), ...fromUnits];
    const reading = coreCorpusReading(cases);
    const droppedRead = firstApart(dropped);
    const atEndRead = firstApart(atEnd);
    if (dropUnit === undefined) probes.push('no corpus case is a unit\'s, so the plants move nothing');
    if (coreCorpusReading(dropped) === reading) probes.push(`${dropUnit ?? 'a unit'}'s cases dropped left TY22's reading as it was: ${reading}`);
    if (droppedRead === null) probes.push(`${dropUnit ?? 'a unit'}'s cases dropped read in source order`);
    if (atEndRead === null) probes.push('the units\' cases applied at the end read in source order');
    const held = probes.length === 0;
    say(
      'CO42_A_CORE_UNITS_CORPUS_CASES_ARE_APPLIED_AT_ITS_OWN_POSITION',
      held,
      probeDetail(
        held,
        probes,
        `${cases.length} corpus case(s), ${fromUnits.length} of them a unit's, in the order of the ${order.length} sayCorpus control(s) in runCoreSuite; ` +
          `planted, ${dropUnit ?? 'a unit'}'s dropped: TY22 reads "${coreCorpusReading(dropped)}" for "${reading}", and the order is read at ${droppedRead ?? 'nothing'}; ` +
          `the units' cases applied at the end: TY22 reads "${coreCorpusReading(atEnd)}", a count, and the order is read at ${atEndRead ?? 'nothing'}; ` +
          `reversing the moved suite with the runner and recorded cases fixed was refused at ${reversedRead ?? 'nothing'}`,
      ),
      'issue #1133: a unit\'s run state crosses as a share the parent applies at the control\'s own position, so TY22, RG01 and a merge read the run one process leaves; applied anywhere else the share is the same rows in another order, which only the order can show',
    );
  }

  rmSync(work, { recursive: true, force: true });
  return bad;
}
