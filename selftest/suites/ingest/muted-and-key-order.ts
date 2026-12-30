import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { INGEST_CORPUS_ROOT } from '../../support/corpus-root.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { packageVersion } from '../../support/package-version.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { timelineMotion } from '../../support/rig-fixture-variants.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile, EDITOR_NAME_FOLD } from '../../../src/compile.ts';
import { ingest } from '../../../src/ingest.ts';
import { modelDocument } from '../../../src/model.ts';
import type { CompileResult } from '../../../src/types.ts';
import { type ValidateProfile } from '../../../src/validate.ts';
import { type Say } from './round-trip.ts';
import type { CorpusRebuilds } from './corpus-rebuilds.ts';

export function runMutedAndKeyOrder(say: Say, { corpus }: CorpusRebuilds): void {
  // --- IG79-IG80: a muted constraint is carried as the consumer's (issue #784)
  //
  // The production shape the card reproduces on a generated rig: an ik and a
  // transform resting muted that no animation keys up, which `A47` / `A48`
  // refuse. `ingest` writes the declaration the file cannot make and prints a
  // judgement naming each constraint; the rebuild is the same bytes and gates
  // green under both profiles, with each constraint SKIPped by name. Taking the
  // declaration back off the written spec is the control that it is the
  // declaration, and not something else, that turns the rebuild green.
  {
    const dirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
        { name: 'upper', parent: 'root', x: 0, y: 0, length: 20 },
        { name: 'goal', parent: 'root', x: 10, y: 30 },
        { name: 'follower', parent: 'root', x: 40, y: 0, length: 20 },
        { name: 'source', parent: 'root', x: 60, y: 0, rotation: 45, length: 20 },
      ],
      constraints: [
        { name: 'reach', type: 'ik', bones: ['upper'], target: 'goal', mix: 0 },
        { name: 'follow', type: 'transform', bones: ['follower'], source: 'source', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
      ],
    });
    const root = buildRootIn(dirs.dir, 'rigc-ingest-consumer-');
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        timelineMotion({
          duration: 1,
          loop: false,
          tracks: [
            { bone: 'goal', property: 'translate', keys: [{ t: 0, v: [10, 30] }, { t: 1, v: [30, 10] }] },
            { bone: 'source', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [60] }] },
          ],
        }),
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    mkdirSync(dirs.outDir, { recursive: true });
    const atlasPath = join(dirs.outDir, 'skeleton.atlas');
    writeFileSync(atlasPath, built.atlasText);
    const gateOf = (result: CompileResult, profile: ValidateProfile, atlasDir: string): ReturnType<typeof validate> =>
      validate({
        skeletonText: result.skeletonText,
        atlasText: result.atlasText,
        atlasDir,
        declaredDurations: result.declaredDurations,
        modelText: modelDocument(result.model, result.skeletonText, result.atlasText),
        rig: result.rig,
        profile,
      });
    const read = ingest(JSON.parse(built.skeletonText) as Record<string, unknown>, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const rebuildFrom = (rig: unknown, tag: string): CompileResult => {
      const dir = join(root, tag);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
      return compile({ rigPath: join(dir, 'rig.json'), motionPath: join(dir, 'motion.json'), outDir: join(dir, 'out'), atlasInPath: atlasPath });
    };
    const rebuilt = rebuildFrom(read.rig, 'S');
    const { invariants: _written, ...undeclared } = read.rig as unknown as Record<string, unknown>;
    const withoutIt = rebuildFrom(undeclared, 'U');
    const expected = [
      ['reach', 'ik', 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT'],
      ['follow', 'transform', 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT'],
    ] as const;
    const written = read.rig.invariants?.consumerDrivenMix ?? [];
    const judged = read.findings.filter((f) => f.code === 'CONSUMER_DRIVEN_MIX');
    const gates = (['spine', 'rig-play'] as const).map((profile) => [profile, gateOf(rebuilt, profile, join(root, 'S', 'out'))] as const);
    const bareGate = gateOf(withoutIt, 'spine', join(root, 'U', 'out'));
    const carryProbes = [
      ...read.findings.filter((f) => f.kind === 'blocker').map((f) => `ingest recorded a blocker: ${f.code} — ${f.detail.slice(0, 120)}`),
      ...(written.length === expected.length ? [] : [`the rig spec declares ${written.length} constraint(s), not ${expected.length}`]),
      ...(judged.length === expected.length ? [] : [`${judged.length} CONSUMER_DRIVEN_MIX finding(s), not ${expected.length}`]),
      ...expected.flatMap(([name, type, assertion]) => [
        ...(written.some((e) => e.constraint === name && e.type === type && e.why.trim().length > 0)
          ? []
          : [`the rig spec does not declare ${type} constraint "${name}" with a why`]),
        ...(judged.some((f) => f.kind === 'judgement' && f.where === `constraint "${name}" (${type})` && f.detail.includes(assertion))
          ? []
          : [`no judgement names ${type} constraint "${name}" and ${assertion}`]),
        ...gates.flatMap(([profile, gate]) =>
          (gate.skipped.find((s) => s.assertion === assertion)?.reason ?? '').includes(`"${name}"`)
            ? []
            : [`under ${profile} ${assertion} did not SKIP "${name}" by name`],
        ),
        ...(bareGate.failures.some((f) => f.assertion === assertion && f.detail.includes(`"${name}"`))
          ? []
          : [`with the declaration taken off, ${assertion} did not refuse "${name}", so the declaration is not what turned it green`]),
      ]),
      ...gates.flatMap(([profile, gate]) => gate.failures.map((f) => `under ${profile} ${f.assertion}: ${f.detail.slice(0, 200)}`)),
      ...(rebuilt.skeletonText === built.skeletonText ? [] : ['the rebuild is not the source byte for byte']),
      ...(String(read.rig.note).includes('consumerDrivenMix') ? [] : ['the rig spec\'s note still says `invariants` is absent']),
    ];
    const carryHeld = carryProbes.length === 0;
    say(
      'IG79_A_MUTED_CONSTRAINT_INGEST_CANNOT_TELL_FROM_A_DIAL_IS_DECLARED_THE_CONSUMERS_AND_THE_REBUILD_GATES_GREEN',
      carryHeld,
      probeDetail(
        carryHeld,
        carryProbes,
        `${judged.map((f) => `${f.code}: ${f.where} — ${f.detail}`).join('\n          ')}\n          build(ingest(A)) === A over ` +
          `${built.skeletonText.length} bytes; ${gates.map(([profile, gate]) => `${profile} ${gate.failures.length} failure(s)`).join(', ')}; ` +
          `with the declaration off, refused by ${[...new Set(bareGate.failures.map((f) => f.assertion))].join(', ')}`,
        (count) => `${count} thing(s) the consumer-driven carry did not do:`,
      ),
      'issue #784: the one refusal a production corpus drew at v0.34.0 was an ik its game turns on from code — the ' +
        'rebuild of a correct file refused because the spec had no spelling for what it is. A declaration written ' +
        'without a line would be the rebuild claiming something in silence, which is why the finding is the half that matters',
    );
  }

  // IG80: the twelve editor exports carry no such constraint, so `ingest`
  // writes no declaration and prints no line — the byte identity of every
  // decompiled rig spec, stated as a measurement rather than assumed.
  if (corpus.length === 0) {
    console.log(`  SKIP  IG80 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
  } else {
    let constraintsRead = 0;
    const quietProbes: string[] = [];
    for (const entry of corpus) {
      const source = JSON.parse(readFileSync(entry.path, 'utf8')) as Record<string, unknown>;
      constraintsRead += (Array.isArray(source.constraints) ? source.constraints : []).filter(
        (c) => typeof c === 'object' && c !== null && ['ik', 'transform'].includes(String((c as Record<string, unknown>).type)),
      ).length;
      const decompiled = ingest(source, { name: entry.name, art: 'none', source: basename(entry.path), version: packageVersion() });
      const lines = decompiled.findings.filter((f) => f.code === 'CONSUMER_DRIVEN_MIX');
      if (lines.length) quietProbes.push(`${entry.label}: ${lines.map((f) => f.where).join(', ')}`);
      if (decompiled.rig.invariants !== undefined) quietProbes.push(`${entry.label}: the rig spec carries invariants ${JSON.stringify(decompiled.rig.invariants)}`);
      if (!String(decompiled.rig.note).includes('deliberately absent')) quietProbes.push(`${entry.label}: the rig spec's note changed`);
    }
    if (constraintsRead === 0) quietProbes.push('the corpus carried no ik or transform constraint, so this measured nothing');
    const quietHeld = quietProbes.length === 0;
    say(
      'IG80_AN_EXPORT_WITH_NO_MUTED_CONSTRAINT_IS_DECOMPILED_WITH_NO_DECLARATION_AND_NO_LINE',
      quietHeld,
      probeDetail(
        quietHeld,
        quietProbes,
        `${corpus.length} export(s), ${constraintsRead} ik and transform constraint(s) among them: no CONSUMER_DRIVEN_MIX ` +
          'line, no `invariants` written, and every rig spec\'s note unchanged',
        (count) => `${count} export(s) where the declaration appeared:`,
      ),
      'an aim rig rests its constraints muted and keys them up in the animation that needs them — the idiom, not ' +
        'the shape — and a declaration written there would be the rebuild claiming a dial the file already turns, ' +
        'which the gate refuses as exempting nothing',
    );
  }

  // --- IG84-IG85: what the corpus cannot teach about key order (issue #791) --
  //
  // §10.6b says a mesh's `path`/`color` position and the slot-name fold are
  // measured on a production set because the twelve exports carry neither
  // shape. These count both, so the sentence is held to the files: an export
  // that gained one would turn the count red and the corpus into the place the
  // rule is derived from. Each count is planted once to show it can see one.
  if (corpus.length === 0) {
    console.log(`  SKIP  IG84–IG85 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
  } else {
    type ExportSkins = Array<{ name?: string; attachments?: Record<string, Record<string, Record<string, unknown>>> }>;
    const sources = corpus.map((entry) => ({ label: entry.label, skeleton: JSON.parse(readFileSync(entry.path, 'utf8')) as Record<string, unknown> }));
    const skinsOf = (skeleton: Record<string, unknown>): ExportSkins => (Array.isArray(skeleton.skins) ? (skeleton.skins as ExportSkins) : []);
    const meshTextureCarriers = (label: string, skeleton: Record<string, unknown>): { meshes: number; carriers: string[] } => {
      let meshes = 0;
      const carriers: string[] = [];
      for (const skin of skinsOf(skeleton)) {
        for (const [slot, byName] of Object.entries(skin.attachments ?? {})) {
          for (const [name, att] of Object.entries(byName)) {
            if (att.type !== 'mesh' || !Array.isArray(att.uvs)) continue;
            meshes++;
            const keys = ['path', 'color'].filter((k) => k in att);
            if (keys.length) carriers.push(`${label}: skin "${skin.name}" mesh ${slot}/${name} carries ${keys.join(' and ')}`);
          }
        }
      }
      return { meshes, carriers };
    };
    const meshReadings = sources.map((s) => meshTextureCarriers(s.label, s.skeleton));
    const meshCount = meshReadings.reduce((n, r) => n + r.meshes, 0);
    const meshCarriers = meshReadings.flatMap((r) => r.carriers);
    // The plant: `path` written onto the first mesh of the first export that has one.
    let meshPlantSaid = '';
    const meshPlantProbes: string[] = [];
    const withMesh = sources.find((_s, i) => meshReadings[i].meshes > 0);
    if (withMesh === undefined) meshPlantProbes.push('no export carries a mesh, so nothing was planted');
    else {
      const planted = JSON.parse(JSON.stringify(withMesh.skeleton)) as Record<string, unknown>;
      let done = false;
      for (const skin of skinsOf(planted)) {
        for (const byName of Object.values(skin.attachments ?? {})) {
          for (const att of Object.values(byName)) {
            if (done || att.type !== 'mesh' || !Array.isArray(att.uvs)) continue;
            att.path = 'planted';
            done = true;
          }
        }
      }
      const raised = raisedBy(meshTextureCarriers(withMesh.label, planted).carriers, { was: meshCarriers });
      if (raised.length !== 1) meshPlantProbes.push(`\`path\` written onto one mesh of ${withMesh.label} was counted ${raised.length} time(s), not once`);
      else meshPlantSaid = `\`path\` written onto one mesh is counted: "${raised[0]}"`;
    }
    const meshProbes = [
      ...floorProbes([[meshCount, 1, `${meshCount} mesh attachment(s) read`]], 'so there was nothing to count on'),
      ...firstFew(meshCarriers, 'mesh(es)'),
      ...meshPlantProbes,
    ];
    const meshHeld = meshProbes.length === 0;
    say(
      'IG84_NO_EXPORT_MESH_CARRIES_A_PATH_OR_A_COLOR_SO_THEIR_POSITION_IS_THE_CONSTRUCTORS',
      meshHeld,
      probeDetail(
        meshHeld,
        meshProbes,
        `${meshCount} mesh attachment(s) over ${sources.length} export(s), 0 carrying \`path\` or \`color\` — so the ` +
          '`mesh attachment` row has no position for them and theirs is `meshTextureKeys`\'s, measured on a production ' +
          `set (#791) and held by S104 — and ${meshPlantSaid}`,
        (count) => `${count} export mesh(es) carrying a key §10.6b says the corpus cannot teach — derive its position here:`,
      ),
      'the row is read off these files and says nothing about a key they do not write; a `path` or `color` appearing ' +
        'on one of their meshes would make the production measurement checkable against the public corpus, and the ' +
        'guide\'s sentence that it is not false',
    );

    const foldCovers = (name: string): boolean =>
      [...name].some((ch) => EDITOR_NAME_FOLD.some(([first, last]) => (ch.codePointAt(0) ?? 0) >= first && (ch.codePointAt(0) ?? 0) <= last));
    const slotNameReadings = (label: string, skeleton: Record<string, unknown>): { slots: number; odd: string[] } => {
      const slots = Array.isArray(skeleton.slots) ? (skeleton.slots as Array<{ name?: unknown }>) : [];
      const odd: string[] = [];
      for (const slot of slots) {
        const name = String(slot.name);
        const nonAscii = [...name].some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
        if (nonAscii || foldCovers(name)) {
          odd.push(`${label}: slot ${JSON.stringify(name)} carries ${foldCovers(name) ? 'a character the fold covers' : 'a character outside ASCII'}`);
        }
      }
      return { slots: slots.length, odd };
    };
    const nameReadings = sources.map((s) => slotNameReadings(s.label, s.skeleton));
    const slotCount = nameReadings.reduce((n, r) => n + r.slots, 0);
    const oddNames = nameReadings.flatMap((r) => r.odd);
    // The plant: the first slot of the first export renamed with U+3000 in it.
    let namePlantSaid = '';
    const namePlantProbes: string[] = [];
    const withSlots = sources.find((_s, i) => nameReadings[i].slots > 0);
    if (withSlots === undefined) namePlantProbes.push('no export carries a slot, so nothing was planted');
    else {
      const planted = JSON.parse(JSON.stringify(withSlots.skeleton)) as { slots: Array<{ name: string }> };
      planted.slots[0].name = `${planted.slots[0].name}${String.fromCodePoint(EDITOR_NAME_FOLD[0][0])}`;
      const raised = raisedBy(slotNameReadings(withSlots.label, planted as unknown as Record<string, unknown>).odd, { was: oddNames });
      if (raised.length !== 1 || !raised[0].includes('the fold covers')) namePlantProbes.push(`one slot renamed with the fold's first character was counted ${raised.length} time(s), not once as covered`);
      else namePlantSaid = `one slot renamed with U+${EDITOR_NAME_FOLD[0][0].toString(16).toUpperCase()} in it is counted: "${raised[0]}"`;
    }
    const nameProbes = [
      ...floorProbes([[slotCount, 1, `${slotCount} slot name(s) read`]], 'so there was nothing to count on'),
      ...firstFew(oddNames, 'slot name(s)'),
      ...namePlantProbes,
    ];
    const nameHeld = nameProbes.length === 0;
    say(
      'IG85_NO_EXPORT_SLOT_NAME_CARRIES_A_CHARACTER_OUTSIDE_ASCII_SO_THE_FOLD_IS_THE_PRODUCTION_SETS',
      nameHeld,
      probeDetail(
        nameHeld,
        nameProbes,
        `${slotCount} slot name(s) over ${sources.length} export(s), 0 outside ASCII and 0 carrying a character ` +
          '`EDITOR_NAME_FOLD` covers — so the fold a skin\'s slot keys are compared under is measured on a production ' +
          `set (#791) and held by S105 — and ${namePlantSaid}`,
        (count) => `${count} export slot name(s) the fold's measurement could now be re-taken on:`,
      ),
      'the twelve reproduce every skin map under the comparator with or without the fold, so they can neither ' +
        'confirm nor refute it; a slot name outside ASCII appearing in one would, and the guide\'s sentence that ' +
        'the corpus cannot would then be false',
    );
  }
}
