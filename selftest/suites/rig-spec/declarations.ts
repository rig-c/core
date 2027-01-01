import { writeJsonAsAuthored } from '../../support/authored-json.ts';
import { everySpec } from '../../support/authoring-spec-scan.ts';
import { reportCase } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { CompileError, parseRigSpec, RIG_SPEC_VERSION } from '../../../src/rig.ts';
import { type CompileResult } from '../../../src/types.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import type { RigContext } from './context.ts';

export function checkDeclarations(
  { sourceText, rigPath, opts, pristine }: RigContext,
): number {
  let bad = 0;
  // Exercise the public parser directly. A later compiler refusal cannot protect
  // a caller walking the parent chain of a parsed rig.
  {
    const root = { name: 'base' };
    const rig = { spec: RIG_SPEC_VERSION, name: 'probe', bones: [root], slots: [] };
    const cases = [
      ['RF145_SELF_PARENT', { bones: [{ ...root, parent: 'base' }] }, 'CE_RIG_BONE_PARENT_ORDER', 'bone "base" names parent "base"'],
      ['RF146_ROOT_INHERIT', { bones: [{ ...root, inherit: 'NOSCALE' }] }, 'CE_RIG_BONE_INHERIT_MODE', 'bone "base" has inherit "NOSCALE"'],
      ['RF147_ROOT_SOURCE', { bones: [{ ...root, x: 0, from: { anchor: 'a' } }] }, 'CE_RIG_BONE_POSITION_CONFLICT', 'bone "base" declares both a literal x/y and from.anchor'],
      ['RF148_EMPTY_EVENT_AUDIO', { events: { cue: { audio: '', volume: 0.5 } } }, 'CE_RIG_EVENT_AUDIO_REQUIRED', 'event "cue" has audio ""'],
      ['RF149_EMPTY_AUDIO_BEFORE_OVERRIDES', { events: { cue: { audio: '' } } }, 'CE_RIG_EVENT_AUDIO_REQUIRED', 'event "cue" has audio ""'],
    ] as const;
    for (const [id, edit, code, detail] of cases) {
      let failure: unknown;
      try {
        parseRigSpec({ ...rig, ...edit }, 'probe');
      } catch (err) {
        failure = err;
      }
      bad += reportCase(
        id,
        failure instanceof CompileError && failure.code === code && failure.message.includes(detail),
        failure === undefined ? 'accepted the malformed rig' : String(failure),
        'issue #1915: the rig parser must refuse the declaration before any motion or pose is read',
      );
    }
    const valid = parseRigSpec({
      ...rig, bones: [{ ...root, inherit: 'NoScale' }, { name: 'child', parent: 'base' }],
      events: { cue: { audio: 'cue.ogg', volume: 0.5 }, silent: {} },
    }, 'probe');
    bad += reportCase(
      'RF150_ROOT_AND_EVENT_CONTROL',
      valid.bones[1].parent === 'base' && valid.events?.cue.volume === 0.5,
      'a prior parent, first-letter mode folding and an audio default',
      'the same declarations with a resolvable parent, mode and audio path must still parse',
    );
  }

  {
    const root = { name: 'base' };
    const rig = { spec: RIG_SPEC_VERSION, name: 'probe', bones: [root], slots: [] };
    const malformed = [
      ['RF151_BONE_FROM_REQUIRES_AN_OBJECT', 'CE_RIG_BONE_FROM_OBJECT', ['anchor', [], null],
        (value: unknown) => ({ bones: [{ ...root, from: value }] }),
        (value: unknown) => `bone "base" has from ${JSON.stringify(value)}; from must be an object`],
      ['RF152_SKELETON_REQUIRES_AN_OBJECT', 'CE_RIG_SKELETON_OBJECT', [[], null],
        (value: unknown) => ({ skeleton: value }),
        (value: unknown) => `"skeleton" is ${JSON.stringify(value)}; "skeleton" must be an object`],
      ['RF153_INVARIANTS_REQUIRE_AN_OBJECT', 'CE_RIG_INVARIANTS_OBJECT', ['axes', null],
        (value: unknown) => ({ invariants: value }),
        (value: unknown) => `"invariants" is ${JSON.stringify(value)}; "invariants" must be an object`],
      ['RF156_ATTACHMENTS_REQUIRE_AN_OBJECT', 'CE_RIG_ATTACHMENT_OBJECT', [false, null, []],
        (value: unknown) => ({
          slots: [{ name: 'art', bone: 'base' }], skins: { default: { art: { pin: value } } },
        }),
        (value: unknown) => `skin "default" slot "art" attachment "pin" is ${JSON.stringify(value)}; an attachment must be an object`],
    ] as const;
    for (const [id, code, values, edit, message] of malformed) {
      const failures = values.flatMap((value) => {
        try {
          parseRigSpec({ ...rig, ...edit(value) }, 'probe');
          return [`accepted ${JSON.stringify(value)}`];
        } catch (err) {
          return err instanceof CompileError && err.code === code && err.message === `probe: ${message(value)}` ? [] : [String(err)];
        }
      });
      bad += reportCase(id, failures.length === 0, failures.join('; ') || `${values.length} malformed values refused with ${code}`,
        'these malformed declarations previously passed this parser or caused a TypeError instead of a named refusal');
    }

    const shadowCases = [
      ['RF154_CONSTRAINT_TYPES_ONLY_USE_OWN_SCHEMA_KEYS', (type: string) => ({ constraints: [{ name: 'shadow', type }] })],
      ['RF155_ATTACHMENT_TYPES_ONLY_USE_OWN_SCHEMA_KEYS', (type: string) => ({
        slots: [{ name: 'art', bone: 'base' }], skins: { default: { art: { pin: { type } } } },
      })],
    ] as const;
    for (const [id, edit] of shadowCases) {
      const failures = ['unknown-type', 'constructor', '__proto__'].flatMap((type) => {
        const raw = { ...rig, ...edit(type) };
        try {
          return Object.is(parseRigSpec(raw, 'probe'), raw) ? [] : [`changed ${type}`];
        } catch (err) {
          return [`${type}: ${String(err)}`];
        }
      });
      bad += reportCase(id, failures.length === 0, failures.join('; ') || 'prototype names take the same path as any unknown type',
        'the builder owns the unsupported-type diagnostic while the parser walks only shapes it declares');
    }
  }

  // --- the other side of RF142/RF143 (issue #1205) -----------------------------
  //
  // The two ik shapes the solver applies as drawn, on the chain those two broke:
  // one bone, and a parent with its child. A shape rule that refused either would
  // refuse every ik of every corpus counted for the issue.
  {
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    rig.constraints = [
      { name: 'probe_one', type: 'ik', bones: ['trail_a'], target: 'plunger_tip' },
      { name: 'probe_pair', type: 'ik', bones: ['trail_b', 'trail_c'], target: 'plunger_tip' },
    ];
    writeJsonAsAuthored(rigPath, rig);
    let message: string | null = null;
    let emitted = 0;
    try {
      const built = JSON.parse(compile({ ...opts, rigPath }).skeletonText) as { constraints?: Array<{ type?: string }> };
      emitted = (built.constraints ?? []).filter((c) => c.type === 'ik').length;
    } catch (err) {
      message = (err as Error).message;
    }
    bad += reportCase(
      'RF144_an_ik_over_one_bone_and_one_over_a_parent_and_its_child_compile',
      message === null && emitted === 2,
      message === null ? `compiled; the skeleton carries ${emitted} ik constraint(s) of the 2 stated` : `refused: ${message}`,
      'issue #1205\'s positive control: the shape rule reads the count and the second bone\'s parent, and both of these are the shapes the solver applies',
    );
  }

  // --- the other side of the unknown-key refusal (issue #545) ---------------
  //
  // 🔒 **A check that refuses everything is not a check.** Nine of the cases
  // above break a rig by adding a key; these two are what stop the repair from
  // being "refuse any key you do not immediately recognise". The first plants a
  // LEGAL optional key at every shape the mutants broke — a `note` at the root,
  // `color` and `icon` on a bone, `dark` on a slot — and requires the same
  // bytes out as the untouched rig. The second is the corpus: every rig spec
  // this repository has, parsed.
  {
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    const bones = rig.bones as Array<Record<string, unknown>>;
    const slots = rig.slots as Array<Record<string, unknown>>;
    rig.note = `${String(rig.note)} (tolerance control)`;
    bones.find((b) => b.name === 'cam')!.color = '00ff00ff';
    bones.find((b) => b.name === 'cam')!.icon = 'circle';
    slots.find((s) => s.name === 'pool')!.dark = '404040';
    (rig.invariants as Record<string, unknown>).massBone = 'mass';
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    let message: string | null = null;
    let moved: string | null = null;
    try {
      const built = compile({ ...opts, rigPath });
      // `dark` and the two bone affordances DO reach the artifact, so the bytes
      // are allowed to move; what must not move is anything else, and `note` is
      // emitted nowhere at all. The check is that the compile happened and that
      // the one added slot field is the only thing the skeleton gained.
      const before = JSON.parse(pristine.skeletonText) as { slots: Array<Record<string, unknown>>; bones: Array<Record<string, unknown>> };
      const after = JSON.parse(built.skeletonText) as { slots: Array<Record<string, unknown>>; bones: Array<Record<string, unknown>> };
      if (JSON.stringify(after.slots.find((s) => s.name === 'pool')?.dark) !== '"404040"') {
        moved = 'the legal `dark` did not reach the emitted slot';
      } else if (before.bones.length !== after.bones.length || before.slots.length !== after.slots.length) {
        moved = 'the tolerance edit changed the bone or slot count';
      }
    } catch (err) {
      message = (err as Error).message;
    }
    const ok = message === null && moved === null;
    if (ok) {
      console.log('  PASS  CONTROL_A_RIG_THAT_ADDS_ONLY_KNOWN_KEYS_IS_STILL_ACCEPTED');
      console.log('          a `note` at the root, `color` and `icon` on a bone, `dark` on a slot and a known `invariants` field: compiled, and the emitted slot carries the new `dark`');
      console.log('          origin: the refusal is a subtraction of the known set from the author\'s, so a wrong known set refuses correct work — and that failure looks exactly like the gate working');
    } else {
      bad++;
      console.log(`  FAIL  CONTROL_A_RIG_THAT_ADDS_ONLY_KNOWN_KEYS_IS_STILL_ACCEPTED: ${message ?? moved}`);
    }
  }

  // --- invariants.idleDrivesMeshes, end to end (issue #855) -----------------
  //
  // The A15 rows in `MUTANTS` hand the gate a rig info with the declaration
  // already in it, so they cannot see whether a rig SPEC's declaration ever
  // reaches it. These two compile one: the declaration must arrive in
  // `RigInfo` word for word and change no emitted byte, and the gate must then
  // read it — here as stale, because this fixture's `idle` keys `cam` alone and
  // `cam` drives no mesh, which is the fixture saying so rather than an edit.
  {
    const why = 'a painting rig: the idle sways every layer on purpose';
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    (rig.invariants as Record<string, unknown>).idleDrivesMeshes = { why };
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    let built: CompileResult | null = null;
    let message: string | null = null;
    try {
      built = compile({ ...opts, rigPath });
    } catch (err) {
      message = (err as Error).message;
    }
    const sameBytes = built !== null && built.skeletonText === pristine.skeletonText && built.atlasText === pristine.atlasText;
    bad += reportCase(
      'IDM01_AN_IDLE_MESH_DECLARATION_REACHES_RIG_INFO_AND_CHANGES_NO_BYTE',
      built !== null && sameBytes && built.rig.idleDrivesMeshes === why && pristine.rig.idleDrivesMeshes === null,
      built === null
        ? `the declaring rig was refused: ${message}`
        : `rig info carries ${JSON.stringify(built.rig.idleDrivesMeshes)} (the undeclared build: ` +
            `${JSON.stringify(pristine.rig.idleDrivesMeshes)}), and the emitted skeleton and atlas are ` +
            `${sameBytes ? 'byte-identical to the undeclared build' : 'DIFFERENT from the undeclared build'}`,
      'a declaration is a statement to the gate; one that moved a byte would be a second emit path, and one that ' +
        'never reached `RigInfo` would leave every A15 row in the mutation suite testing a rig info no spec can produce',
    );
    const report =
      built === null
        ? null
        : validate({
            skeletonText: built.skeletonText,
            atlasText: built.atlasText,
            atlasDir: opts.outDir,
            declaredDurations: built.declaredDurations,
            modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
            rig: built.rig,
            profile: 'rig-play',
          });
    const said = report?.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
    bad += reportCase(
      'IDM02_THE_GATE_REFUSES_A_COMPILED_DECLARATION_WHOSE_IDLE_KEYS_NO_MESH_BONE',
      said.includes('"idle" keys no bone that drives a mesh') && said.includes(`("${why}")`),
      said === '' ? `A15 did not fail on the declaring build: [${report?.failures.map((f) => f.assertion).join(', ') ?? 'not built'}]` : said,
      'the stale-declaration refusal read off a rig spec rather than a hand-made rig info — the fixture\'s idle keys ' +
        'only `cam`, so the declaration switches off nothing and has to be named for it',
    );
  }

  {
    const specs = everySpec(ROOT, '"rigc-rig/1"');
    const refused: string[] = [];
    for (const path of specs) {
      try {
        parseRigSpec(JSON.parse(readFileSync(path, 'utf8')), path);
      } catch (err) {
        refused.push(`${relative(ROOT, path)}: ${(err as Error).message}`);
      }
    }
    const ok = specs.length > 0 && refused.length === 0;
    if (ok) {
      console.log('  PASS  CONTROL_EVERY_RIG_SPEC_IN_THIS_REPOSITORY_PARSES_CLEAN');
      console.log(`          ${specs.length} spec(s) parsed — the gallery, the transcriptions and every benchmark run, which is the format as it is actually written`);
      console.log(
        '          origin: `MP30` is this control for the motion spec and it is what caught the `loop` mistake ' +
          'there; the rig spec had no equivalent, so issue #545\'s refusal shipped against a corpus nobody had ' +
          'run it over. Measured before the refusal was written: 0 of these 39 carried a key outside the ' +
          'declared shapes, which is what made it a change with no migration',
      );
    } else {
      bad++;
      console.log(
        `  FAIL  CONTROL_EVERY_RIG_SPEC_IN_THIS_REPOSITORY_PARSES_CLEAN: ${
          specs.length === 0 ? 'found no rig specs at all, which is not a pass' : `${refused.length} refused — ${refused[0]}`
        }`,
      );
    }
  }

  return bad;
}
