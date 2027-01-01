import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { SupplierCheck, FACT_FAULT, SUPPLIERS, threadedModel } from '../../support/supplier-journal.ts';
import { runtimeRigFacts, validate as validateOverSpine, type ValidateInput } from '../../../src/validate.ts';
import { MODEL_SUPPLY, type ModelSupply } from '../../../src/assertions/model/index.ts';
import { fileOrderedEntries, modelSkinEntries } from '../../../src/assertions/model/skin_entries.ts';
import { modelMeshFacts } from '../../../src/assertions/model/mesh_attachments.ts';
import { modelPolygonFacts } from '../../../src/assertions/model/vertex_polygons.ts';
import { modelLinkFacts } from '../../../src/assertions/model/linked_meshes.ts';
import { modelConstraintFacts } from '../../../src/assertions/model/constraints.ts';
import { FACT_CUTS, FAMILIES_BY_CUT, type FactCut, type FamilyTally } from '../../../tools/verdict_gate.ts';
import { modelSkeletonRoster } from '../../../src/assertions/model/skeleton_roster.ts';
import { modelBoneTimelines } from '../../../src/assertions/model/bone_timelines.ts';
import { modelEventKeys } from '../../../src/assertions/model/event_keys.ts';
import {
  modelRigFacts,
  RIG_FACT_FAMILIES,
  rigFactsDerivations,
  rigFactsSpelling,
  type DerivationTally,
  type RigFactFamily,
  type RigFacts,
} from '../../../tools/rig_facts.ts';
import type { Say } from './verdict-lines.ts';
import type { SupplierFixture, Cut4c5Builds } from './fixture-builds.ts';

/** The one walk's faults of one cut, each named with its case. */
export function walkFaults(c: SupplierCheck, cut: FactCut): string[] {
  return c.faults.filter((f) => f.fault.startsWith(`${FACT_FAULT} "`) && f.fault.includes(`(cut ${cut}) differ`)).map((f) => `${f.case}: ${f.fault}`);
}

/**
 * The one floor (issue #1054): every family of every cut asked on the walk,
 * with a leaf value in spine-core's answers, and — where its facts answer
 * calls — called at least once. Before it the cuts held five floors of four
 * kinds (builds compared, numbers, posed calls, values); a family nothing asked
 * about is held by nothing whichever cut added it.
 */
function familyFloor(c: SupplierCheck): { probes: string[]; rows: string[] } {
  const probes: string[] = [];
  const rows: string[] = [];
  for (const cut of FACT_CUTS) {
    for (const family of FAMILIES_BY_CUT[cut]) {
      const t = c.families.get(family);
      if (t === undefined || t.questions === 0) {
        probes.push(`the family "${family}" (cut ${cut}) was asked nothing on this run`);
        continue;
      }
      if ((t.leaves ?? 0) === 0) probes.push(`the family "${family}" (cut ${cut}) was asked ${t.questions} question(s) and spine-core's answers held no value`);
      if ((t.methods ?? 0) > 0 && (t.calls ?? 0) === 0) probes.push(`the family "${family}" (cut ${cut}) answers ${t.methods} method(s) and was called 0 times`);
      rows.push(`${family} ${t.equal}/${t.questions} over ${t.leaves ?? 0} value(s), ${t.values} number(s)${(t.methods ?? 0) > 0 ? `, ${t.calls ?? 0} call(s)` : ''}`);
    }
  }
  return { probes, rows };
}

// VF04: a model supplier one value off turns a named case red
export function checkSupplierPlants(say: Say, overlay: SupplierFixture, fixtures: readonly SupplierFixture[], cut4c5: Cut4c5Builds): void {
  const probes: string[] = [];
  // The rig info and the declared durations ride along since cut 4c-3: A39 and A09 skip without them, on both sides alike.
  const input: ValidateInput = {
    skeletonText: overlay.result.skeletonText,
    atlasText: overlay.result.atlasText,
    atlasDir: overlay.opts.outDir,
    modelText: threadedModel(overlay.result, overlay.result.atlasText),
    rig: overlay.result.rig,
    declaredDurations: overlay.result.declaredDurations,
    profile: 'rig-play',
  };
  const spine = validateOverSpine(input);
  const plants: Array<[string, Partial<ModelSupply>, string]> = [
    ['the first region one width below zero', { skinEntries: (read) => {
      const facts = modelSkinEntries(read);
      return { ...facts, regionAttachments: facts.regionAttachments.map((r, i) => (i === 0 ? { ...r, width: -r.width } : r)) };
    } }, 'A03_REGION_WIDTH_HEIGHT_FINITE'],
    ['a page under a neighbouring name', { atlasPages: (read) => ({ atlas: { pages: (read.doc.pages ?? []).map((p, i) => ({ name: i === 0 ? `${p.name}x` : p.name })) } }) }, 'A17_ATLAS_PAGE_FILES_EXIST'],
    // Cut 4c-1's families, one neighbouring value each.
    ['the first mesh\'s first uv half past the unit square', { meshes: (read) => ({ ...modelMeshFacts(read), meshes: modelMeshFacts(read).meshes.map((m, i) => (i === 0 ? { ...m, regionUVs: [1.5, ...m.regionUVs.slice(1)] } : m)) }) }, 'A22_MESH_UVS_IN_UNIT_RANGE'],
    ['no animation of any name', { animatedBones: () => ({ bonesKeyedBy: () => undefined }) }, 'A15_IDLE_NO_MESH_BONE_KEYS'],
    ['the first bone skin-required', { skinMembers: (read) => {
      const facts = MODEL_SUPPLY.skinMembers(read);
      return { ...facts, bones: facts.bones.map((b, i) => (i === 0 ? { ...b, skinRequired: true } : b)) };
    } }, 'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED'],
    ['the atlas\'s first region under a neighbouring name', { regionJoins: (read) => {
      const facts = MODEL_SUPPLY.regionJoins(read);
      return { ...facts, regionNames: (facts.regionNames ?? []).map((name, i) => (i === 0 ? `${name}x` : name)) };
    } }, 'A08_REGION_NAMES_MATCH_ATTACHMENTS'],
    ['the first page claiming premultiplied alpha', { atlasRegions: (read, given) => {
      const facts = MODEL_SUPPLY.atlasRegions(read, given);
      return facts.atlas === null ? facts : { atlas: { ...facts.atlas, pages: facts.atlas.pages.map((p, i) => (i === 0 ? { ...p, pma: true } : p)) } };
    } }, 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG'],
    ['a one-pixel stage', { stage: () => ({ width: 1, height: 1 }) }, 'A14_NO_FULL_FRAME_MESH'],
    // Cut 4c-2's four families (issue #1025), one neighbouring value each.
    ['the first weighted binding a quarter heavier', { meshes: (read) => {
      const facts = modelMeshFacts(read);
      let done = false;
      const meshes = facts.meshes.map((m) => (m.weights === null || done ? m : ((done = true), { ...m, weights: m.weights.map((v, i) => (i === 0 ? v.map((b, k) => (k === 0 ? { ...b, weight: b.weight + 0.25 } : b)) : v)) })));
      return { ...facts, meshes };
    } }, 'A20_MESH_WEIGHTS_COHERENT'],
    ['a polygon of one vertex the skins do not hold', { polygons: (read) => {
      const facts = modelPolygonFacts(read);
      return { ...facts, polygons: [...facts.polygons, { what: 'bounding box "vf04_box"', worldVerticesLength: 2, path: null, encoding: [] }] };
    } }, 'A33_VERTEX_ATTACHMENT_GEOMETRY'],
    ['a link the skins do not declare', { links: (read) => ({ links: [...modelLinkFacts(read).links, { skin: 'default', slot: 'vf04', placeholder: 'vf04', source: 'vf04', encoding: [] }] }) }, 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN'],
    ['a physics constraint resting at a damping of 2', { constraints: (read) => {
      const facts = modelConstraintFacts(read);
      return { ...facts, constraints: facts.constraints.map((c) => (c.physics === undefined ? c : { ...c, physics: { ...c.physics, setup: { ...c.physics.setup, damping: 2 } } })) };
    } }, 'A23_PHYSICS_CONSTRAINT_EFFECTIVE'],
    // Cut 4c-3's four families (issue #1025), one neighbouring value each.
    ['a survey counting one deform timeline the animations do not carry', { deformSurvey: (read) => {
      const facts = MODEL_SUPPLY.deformSurvey(read);
      return { survey: (exempt) => ({ ...facts.survey(exempt), timelines: facts.survey(exempt).timelines + 1 }) };
    } }, 'A39_DEFORM_KEEPS_TRIANGLE_WINDING'],
    ['the first animation a second longer than its keys', { animationDurations: (read) => ({
      animations: MODEL_SUPPLY.animationDurations(read).animations.map((a, i) => (i === 0 ? { ...a, duration: a.duration + 1 } : a)),
    }) }, 'A09_ANIMATION_DURATION_MATCHES_SPEC'],
    ['a dark colour stated on the first slot that holds none', { twoColour: (read) => ({
      ...MODEL_SUPPLY.twoColour(read),
      slotDarks: [{ slot: read.doc.slots[0].name, dark: '000000' }],
    }) }, 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN'],
    ['every posed frame resolving to a neighbouring region name', { sequences: (read) => {
      const facts = MODEL_SUPPLY.sequences(read);
      return { ...facts, posedFrame: (animation, slot, time) => {
        const posed = facts.posedFrame(animation, slot, time);
        return posed === null || posed.region === null ? posed : { ...posed, region: `${posed.region}x` };
      } };
    } }, 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES'],
    // Cut 4c-5a's family (issue #1025), one neighbouring value.
    ['the setup pose holding a NaN in the first bone\'s a', { steppedPoses: (read) => {
      const facts = MODEL_SUPPLY.steppedPoses(read);
      return { ...facts, setup: () => {
        const frame = facts.setup();
        return { ...frame, bones: frame.bones.map((b, i) => (i === 0 ? { ...b, a: Number.NaN } : b)) };
      } };
    } }, 'A10_NO_NAN_AFTER_STEPPING'],
  ];
  const named: string[] = [];
  for (const [label, supply, code] of plants) {
    const check = new SupplierCheck(supply);
    check.observe(input, spine, undefined);
    check.caseLine('VF04_PLANTED_CASE');
    const fault = check.faults.find((f) => f.case === 'VF04_PLANTED_CASE' && f.fault.startsWith(`${code} differs`));
    if (fault === undefined) probes.push(`${label}: the check named [${check.faults.map((f) => f.fault).join('; ') || 'nothing'}], not ${code} on the planted case`);
    else named.push(`${label} → ${fault.fault.slice(0, 160)}`);
  }
  // Cut 4c-4's three families (issue #1025), one neighbouring value each — over the articulated probe with its rig
  // info, because the rules over the bone timelines and the slot table are archetype rules and read nothing without it.
  const articulated = fixtures[1];
  const rigInput: ValidateInput = {
    skeletonText: articulated.result.skeletonText,
    atlasText: articulated.result.atlasText,
    atlasDir: articulated.opts.outDir,
    modelText: threadedModel(articulated.result, articulated.result.atlasText),
    rig: articulated.result.rig,
    profile: 'rig-play',
  };
  const rigSpine = validateOverSpine(rigInput);
  const axisBone = articulated.result.rig.axisBone ?? '(the articulated probe declares no axis bone)';
  const rigPlants: Array<[string, Partial<ModelSupply>, string]> = [
    ['the first slot declaring a dark colour', { skeletonRoster: (read) => {
      const facts = modelSkeletonRoster(read);
      return { ...facts, slots: facts.slots.map((s, i) => (i === 0 ? { ...s, dark: true } : s)) };
    } }, 'A12_NO_DARK_COLOR'],
    ['an animation keying the axis bone', { boneTimelines: (read) => ({ boneTimelines: [...modelBoneTimelines(read).boneTimelines, { animation: 'vf04', bone: axisBone, timelines: {} }] }) }, 'A24_AXIS_SPACE_STROKE'],
    ['an event key setting volume on an event with no audio', { eventKeys: (read) => {
      const facts = modelEventKeys(read);
      return { ...facts, timelines: facts.timelines + 1, keys: [...facts.keys, { animation: 'vf04', index: 0, kept: [], stopped: false, name: 'vf04', sets: { volume: true, balance: false }, audio: false }] };
    } }, 'A32_EVENT_KEYS_RESOLVE'],
  ];
  for (const [label, supply, code] of rigPlants) {
    const check = new SupplierCheck(supply);
    check.observe(rigInput, rigSpine, undefined);
    check.caseLine('VF04_PLANTED_CASE');
    const fault = check.faults.find((f) => f.case === 'VF04_PLANTED_CASE' && f.fault.startsWith(`${code} differs`));
    if (fault === undefined) probes.push(`${label}: the check named [${check.faults.map((f) => f.fault).join('; ') || 'nothing'}], not ${code} on the planted case`);
    else named.push(`${label} → ${fault.fault.slice(0, 160)}`);
  }
  // Cut 4c-5's two families (issue #1025), one neighbouring answer each, over the two builds that ask them.
  const cut4c5Plants: Array<[string, Partial<ModelSupply>, string, (typeof cut4c5)[number]]> = [
    ['every additive behaviour answered as the other of accumulates and overwrites', { sliderComposition: (read) => {
      const facts = MODEL_SUPPLY.sliderComposition(read);
      return { ...facts, behaviour: (animation, at) => (facts.behaviour(animation, at) === 'accumulates' ? 'overwrites' : 'accumulates') };
    } }, 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET', cut4c5[0]],
    ['a physics timeline naming no constraint reaching none', { constraintTargets: (read) => {
      const facts = MODEL_SUPPLY.constraintTargets(read);
      return { ...facts, reach: (timeline) => {
        const reach = facts.reach(timeline);
        return reach === null ? reach : { ...reach, reached: [] };
      } };
    } }, 'A34_CONSTRAINT_TIMELINE_TARGETS', cut4c5[1]],
  ];
  for (const [label, supply, code, b] of cut4c5Plants) {
    const plantedInput: ValidateInput = { skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, atlasDir: b.outDir, modelText: threadedModel(b.result, b.result.atlasText), rig: b.result.rig, declaredDurations: b.result.declaredDurations, profile: 'rig-play' };
    const check = new SupplierCheck(supply);
    check.observe(plantedInput, validateOverSpine(plantedInput), undefined);
    check.caseLine('VF04_PLANTED_CASE');
    const fault = check.faults.find((f) => f.case === 'VF04_PLANTED_CASE' && f.fault.startsWith(`${code} differs`));
    if (fault === undefined) probes.push(`${label} on ${b.label}: the check named [${check.faults.map((f) => f.fault).join('; ') || 'nothing'}], not ${code} on the planted case`);
    else named.push(`${label} → ${fault.fault.slice(0, 160)}`);
  }
  const rigClean = new SupplierCheck();
  rigClean.observe(rigInput, rigSpine, undefined);
  rigClean.caseLine('VF04_UNPLANTED_CASE');
  if (rigClean.faults.length > 0 || rigClean.compared !== 1) probes.push(`the articulated probe's call unplanted read ${rigClean.compared} comparison(s) and [${rigClean.faults.map((f) => f.fault).join('; ')}]`);
  const clean = new SupplierCheck();
  clean.observe(input, spine, undefined);
  clean.caseLine('VF04_UNPLANTED_CASE');
  if (clean.faults.length > 0 || clean.compared !== 1) probes.push(`the same call unplanted read ${clean.compared} comparison(s) and [${clean.faults.map((f) => f.fault).join('; ')}]`);
  const held = probes.length === 0;
  say(
    'VF04_A_MODEL_SUPPLIER_ONE_VALUE_OFF_IS_NAMED_ON_THE_CASE_THAT_MADE_THE_CALL',
    held,
    probeDetail(held, probes, `the overlay probe's own pair: identical unplanted, and each plant named on the case — ${named.join('; ')}`),
    'VF02 is green on every run where the suppliers agree, which is also what a check that compares nothing would print: these are the ' +
      'neighbouring values it has to see, one per family of facts',
  );
}

// VF10: cut 4c-2's facts, fact by fact, and each derivation against the runtime
export function checkRigFacts(say: Say, overlay: SupplierFixture): void {
  const probes: string[] = [];
  const c = SUPPLIERS;
  // The families are compared on the one walk and held by its one floor (VF09, issue #1054); this cut's faults are named here.
  probes.push(...walkFaults(c, '4c-2'));
  // Every derivation equal to the runtime on every value it produced — except the one row that is a known disagreement no body reads.
  const disagreement = (row: DerivationTally): boolean => row.derivation.startsWith('a bone-less slider');
  for (const row of c.derivations.values()) if (!disagreement(row) && row.equal !== row.values) probes.push(`${row.derivation}: ${row.equal} of ${row.values} equal the runtime's`);
  // The plants: the spelling sees one value off in each family, and the tally sees a derivation skipped.
  const modelText = threadedModel(overlay.result, overlay.result.atlasText) ?? '';
  const runtime = runtimeRigFacts(overlay.result.skeletonText, overlay.result.atlasText);
  const model = modelRigFacts(modelText);
  if (runtime === null || model === null) probes.push('the overlay probe\'s own pair did not read on both sides');
  else {
    const clean = rigFactsSpelling(model.facts);
    const base = rigFactsSpelling(runtime);
    if (RIG_FACT_FAMILIES.some((family) => clean[family] !== base[family])) probes.push('the overlay probe\'s own facts differ unplanted');
    const ulp = (v: number): number => v + Math.abs(v) * 2 ** -23;
    const f = model.facts;
    const plants: Array<[RigFactFamily, string, RigFacts]> = [
      ['meshes', 'a weight one float32 step up', { ...f, meshes: { ...f.meshes, meshes: f.meshes.meshes.map((m, i) => (i === 0 && m.weights !== null ? { ...m, weights: m.weights.map((v, j) => (j === 0 ? v.map((b, k) => (k === 0 ? { ...b, weight: ulp(b.weight) } : b)) : v)) } : m)) } }],
      ['polygons', 'a slot the skeleton does not have', { ...f, polygons: { ...f.polygons, slots: [...f.polygons.slots, 'vf09'] } }],
      ['links', 'a link the file does not declare', { ...f, links: { links: [{ skin: 'default', slot: 'vf09', placeholder: 'vf09', source: 'vf09', encoding: [] }] } }],
      ['constraints', 'a runtime class misspelled', { ...f, constraints: { ...f.constraints, constraints: f.constraints.constraints.map((one) => ({ ...one, runtimeClass: `${one.runtimeClass}Data` })) } }],
      ['timelines', 'a timeline the animations do not key', { ...f, constraints: { ...f.constraints, timelines: [...f.constraints.timelines, { animation: 'vf09', kind: 'ik', word: 'ik', constraint: 0, reach: [0], frames: [], channelValues: () => [] }] } }],
    ];
    for (const [family, label, planted] of plants) {
      const spelled = rigFactsSpelling(planted);
      const moved = RIG_FACT_FAMILIES.filter((one) => spelled[one] !== base[one]);
      if (moved.length !== 1 || moved[0] !== family) probes.push(`${label}: the spelling moved [${moved.join(', ')}], not ${family} alone`);
    }
    // A derivation skipped: the weights as the document states them, with no `Math.fround`.
    const meshEntries = fileOrderedEntries(model.read).filter((e) => e.record.geometry?.kind === 'mesh' || e.record.geometry?.kind === 'linkedmesh');
    const unrounded: RigFacts = { ...f, meshes: { ...f.meshes, meshes: f.meshes.meshes.map((m, i) => {
      const g = meshEntries[i]?.record.geometry;
      return m.weights === null || g?.kind !== 'mesh' || !g.vertices.weighted ? m : { ...m, weights: g.vertices.bindings.map((v, j) => v.map((b, k) => ({ ...(m.weights?.[j]?.[k] ?? { bone: 0, weight: 0 }), weight: b.weight }))) };
    }) } };
    const weightRow = rigFactsDerivations(model.read, runtime, unrounded).find((row) => row.derivation.startsWith('a binding\'s weight'));
    if (weightRow === undefined || weightRow.equal === weightRow.values) probes.push(`the weights read as the document states them, unrounded, still tallied ${weightRow?.equal} of ${weightRow?.values} equal`);
  }
  const rows = [...c.derivations.values()].map((row) => `${row.derivation} — ${row.equal} of ${row.values} equal${row.statedAlone === null ? '' : `, the stated number alone ${row.statedAlone}`}`);
  const held = probes.length === 0;
  say(
    'VF10_CUT_4C2S_FACTS_ARE_THE_SAME_ON_BOTH_SIDES_FACT_BY_FACT_AND_EACH_DERIVATION_IS_THE_RUNTIMES',
    held,
    probeDetail(
      held,
      probes,
      `${c.familyWalk.builds} distinct build(s) over ${c.familyWalk.calls} own call(s) on the one walk, ${c.identicalByCut.get('4c-2') ?? 0} identical in all of [${RIG_FACT_FAMILIES.join(', ')}]; ` +
        `per derivation: ${rows.join('; ')}; a value one step off in each family moves that family's spelling alone, and the weights left unrounded are tallied unequal`,
      (count) => `${count} difference(s) between the suppliers' facts:`,
    ),
    'issue #1025, cut 4c-2: a line hides most of what a supplier could get wrong — a weight one float32 step off still sums to 1 at four ' +
      'decimals — so the facts the bodies read are compared whole, and each derivation the model side makes is counted against the ' +
      'runtime\'s value and against what the document\'s own number would have given',
  );
}

// VF09: the one walk — every fact family of every cut, one floor over all of them (issues #1025, #1054)
export function checkFamilyFloor(say: Say): void {
  const c = SUPPLIERS;
  const floor = familyFloor(c);
  const cut1 = FAMILIES_BY_CUT['4c-1'].map((family) => c.families.get(family));
  // The floor's own plants: a check that walked nothing names every family, and this run's tallies with one family emptied, one
  // answering no value and one never called each name that family alone.
  const everyFamily = FACT_CUTS.flatMap((cut) => FAMILIES_BY_CUT[cut]);
  const nothing = familyFloor(new SupplierCheck()).probes.length;
  const plantFloor = (family: string, edit: (t: FamilyTally) => FamilyTally | null): string[] => {
    const planted = new SupplierCheck();
    for (const [name, t] of c.families) {
      const edited = name === family ? edit(t) : t;
      if (edited !== null) planted.families.set(name, edited);
    }
    return familyFloor(planted).probes;
  };
  const floorPlants: Array<[string, string, (t: FamilyTally) => FamilyTally | null]> = [
    ['a family asked nothing', 'links', () => null],
    ['a family whose answers held no value', 'polygons', (t) => ({ ...t, leaves: 0 })],
    ['a family that answers calls never called', 'two-colour tint', (t) => ({ ...t, calls: 0 })],
  ];
  const floorNamed: string[] = [];
  const floorProbesFromPlants: string[] = [];
  for (const [label, family, edit] of floorPlants) {
    const named = plantFloor(family, edit);
    if (named.length !== 1 || !named[0].includes(`"${family}"`)) floorProbesFromPlants.push(`${label}: the floor named [${named.join('; ')}], not "${family}" alone`);
    else floorNamed.push(`${label} → "${family}"`);
  }
  const probes = [
    ...walkFaults(c, '4c-1'),
    ...floor.probes,
    ...floorProbesFromPlants,
    ...(nothing === everyFamily.length ? [] : [`a check that walked nothing was named on ${nothing} of the ${everyFamily.length} families`]),
    ...floorProbes(
      [[c.joinsDocumentOrderDiffers, 1, `${c.joinsDocumentOrderDiffers} of ${c.joinsMultiSkin} multi-skin build(s) join their regions in another order when the document is walked in its own skin and slot-key order`]],
      "so nothing here shows the emitter's order is the one A08 has to walk",
    ),
  ];
  const held = probes.length === 0;
  say(
    'VF09_THE_MODEL_SIDE_STATES_EACH_NEW_FACT_FAMILY_AS_SPINE_CORE_LOADS_IT',
    held,
    probeDetail(
      held,
      probes,
      `one walk over ${c.familyWalk.builds} distinct build(s) and ${c.familyWalk.calls} own call(s) asks all ${floor.rows.length} families of cuts [${FACT_CUTS.join(', ')}] the same way; ` +
        `cut 4c-1's, read whole: ${cut1.map((t, i) => `${FAMILIES_BY_CUT['4c-1'][i]} ${t?.equal ?? 0} of ${t?.questions ?? 0}`).join(', ')} equal, ` +
        `order included and, where a body asks by identity (a skin's constraint, a region's page, \`findRegion\`'s answer), the entry's position; ` +
        `walked in the document's own skin and slot-key order instead, ${c.joinsDocumentOrderDiffers} of ${c.joinsMultiSkin} multi-skin build(s) would join their regions in another order; ` +
        `the one floor — every family asked, a value in spine-core's answers, and called where its facts answer calls — over [${floor.rows.join('; ')}]; ` +
        `a check that walked nothing is named on all ${nothing} families, and each plant names its family alone: ${floorNamed.join('; ')}`,
    ),
    'issue #1025, cut 4c-1: a line is a summary of the facts it read, and a PASS hides every value it did not have to print — ' +
      'the bones idle keys, the skin members, the region joins, the atlas, the stage and the region paths ' +
      "are compared whole on both suppliers, as VF05 compares the skins' walk. Issue #1054: the five cuts that compared families did it five ways with five floors; " +
      'one walk asks every family, and one floor here holds them all, so a family no build asked is named whichever cut added it',
  );
}
