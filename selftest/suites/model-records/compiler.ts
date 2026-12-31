import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { codeOnly } from '../../support/code-only.ts';
import { tableOfSkin } from '../../support/model-record-helpers.ts';
import { compile, editorSkinOrder, editorSlotKeyOrder } from '../../../src/compile.ts';
import { boneIndexOf, emitConstraint, emitEvents, emitSkins, emitSlots } from '../../../src/emit_spine.ts';
import { type CompiledModel } from '../../../src/model.ts';
import { type CompileResult, type SpineSkeletonJson } from '../../../src/types.ts';
import { ROOT } from '../../support/root.ts';
import { sectionAsFileText, compileModelRecordsProbe } from './probe.ts';

/** The model's structural records as one text, to see whether anything reached into them. */
function modelRecordsText(model: CompiledModel): string {
  return JSON.stringify({ slots: model.slots, skins: model.skins, constraints: model.constraints, events: [...model.events] });
}

/** The model's structural records through the Spine emitter, section by section, as the file carries each. */
function modelSectionsAsFileText(model: CompiledModel): Record<'slots' | 'skins' | 'constraints' | 'events', string | undefined> {
  const events = emitEvents(model.events);
  return {
    slots: sectionAsFileText('slots', emitSlots(model.slots)),
    skins: sectionAsFileText('skins', emitSkins(model.skins, boneIndexOf(model.bones), { skins: editorSkinOrder, slotKeys: editorSlotKeyOrder })),
    constraints: model.constraints.length ? sectionAsFileText('constraints', model.constraints.map(emitConstraint)) : undefined,
    events: Object.keys(events).length ? sectionAsFileText('events', events) : undefined,
  };
}

/** The source rules `MS11` holds `compile.ts` to; each entry is a problem found. */
function compileRecordSourceProblems(text: string): string[] {
  const code = codeOnly(text);
  const count = (re: RegExp): number => (code.match(re) ?? []).length;
  const problems: string[] = [];
  const spine = count(/\bSpine(Slot|Skin|Constraint|Event|RegionAttachment|LinkedMeshAttachment)\b/g);
  if (spine !== 0) problems.push(`a Spine slot, skin, constraint, event, region or linked-mesh type is named ${spine} time(s); compile builds model records`);
  for (const emitter of ['emitSlots', 'emitSkins', 'emitConstraints', 'emitEvents']) {
    // Called inside `emitSkeleton` since issue #922 (`MD02`), so never here.
    const calls = count(new RegExp(`\\b${emitter}\\(`, 'g'));
    if (calls !== 0) problems.push(`${emitter} is called ${calls} time(s); each section is emitted once, inside emitSkeleton`);
  }
  // A rig spec's own `type` is the input and is read (`spec.type`); a built record's is not.
  const typeReads = count(/(?<!\bspec)\.type === '(ik|transform|physics|path|slider|linkedmesh|region|mesh|boundingbox|clipping)'/g);
  if (typeReads !== 0) problems.push(`a built record's Spine \`type\` is compared ${typeReads} time(s); the model's records carry \`kind\``);
  const union = count(/\battachmentTypeOf\b/g);
  if (union !== 0) problems.push(`attachmentTypeOf is named ${union} time(s); the transition union it read is gone`);
  return problems;
}

export function checkCompiler(say: (name: string, ok: boolean, detail: string, why: string) => void, work: string): void {
  // --- MS08: every compiled rig's records are its model through the emitter --
  {
    const probes: string[] = [];
    const galleryRoot = resolve(ROOT, 'gallery');
    const gallery = existsSync(galleryRoot)
      ? readdirSync(galleryRoot).sort().filter((name) => existsSync(join(galleryRoot, name, 'rig.json')) && existsSync(join(galleryRoot, name, 'motion.json')))
      : [];
    const results: Array<{ label: string; result: CompileResult }> = [];
    const { result: probeResult, refusal } = compileModelRecordsProbe();
    if (probeResult === null) probes.push(`the records probe did not compile: ${refusal}`);
    else results.push({ label: 'the records probe', result: probeResult });
    for (const [i, name] of gallery.entries()) {
      try {
        results.push({ label: `gallery/${name}`, result: compile({ rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: join(work, `records${i}`) }) });
      } catch (err) {
        probes.push(`gallery/${name} did not compile: ${(err as Error).message}`);
      }
    }
    let sections = 0;
    for (const { label, result } of results) {
      const file = JSON.parse(result.skeletonText) as Record<string, unknown>;
      const before = modelRecordsText(result.model);
      const emitted = modelSectionsAsFileText(result.model);
      for (const key of ['slots', 'skins', 'constraints', 'events'] as const) {
        const want = file[key] === undefined ? undefined : JSON.stringify(file[key]);
        if (emitted[key] !== want) probes.push(`${label}: the model's ${key} through the emitter and the two passes ${want === undefined ? 'are written where the file has none' : 'are not the file\'s'}`);
        else if (want !== undefined) sections++;
      }
      if (modelRecordsText(result.model) !== before) probes.push(`${label}: emitting and the passes changed the model`);
    }
    // The probe's own cases, each an omission or a value the file and the model must state differently.
    if (probeResult !== null) {
      const model = probeResult.model;
      const file = JSON.parse(probeResult.skeletonText) as SpineSkeletonJson;
      const fileSkin = (name: string) => file.skins.find((s) => s.name === name)?.attachments ?? {};
      const empty = model.slots.find((s) => s.name === 'empty');
      if (empty?.setup !== null) probes.push('slot "empty" does not hold a null setup');
      if (file.slots.find((s) => s.name === 'empty')?.attachment !== undefined) probes.push('slot "empty" writes an attachment');
      const table = tableOfSkin(model, 'default');
      const stated = table?.same?.marker2;
      const derived = table?.same?.marker;
      if (stated?.kind !== 'region' || stated.path !== 'marker2' || (fileSkin('default').same?.marker2 as { path?: string } | undefined)?.path !== 'marker2') probes.push('a STATED `path` equal to the name is not held and written');
      if (derived?.kind !== 'region' || derived.path !== undefined || 'path' in (fileSkin('default').same?.marker ?? {})) probes.push('a `path` DERIVED from an image named like the placeholder is held or written');
      const link = tableOfSkin(model, 'zeta')?.meshslot?.lz;
      const linkFile = (fileSkin('zeta').meshslot?.lz ?? {}) as unknown as Record<string, unknown>;
      if (link?.kind !== 'linkedmesh' || link.slot !== 'meshslot' || link.skin !== 'default' || !link.timelines) probes.push('the link "lz" does not hold its own slot, the default skin and `timelines`');
      if ('slot' in linkFile || 'skin' in linkFile || 'timelines' in linkFile) probes.push('the link "lz" writes a key at the parser\'s default');
    }
    const held = probes.length === 0;
    say(
      'MS08_COMPILED_SLOTS_SKINS_CONSTRAINTS_AND_EVENTS_ARE_THE_MODEL_THROUGH_THE_EMITTER',
      held,
      probeDetail(held, probes, `${results.length} rig(s) compiled in process — the records probe and every gallery rig: ${sections} section(s) of slots, skins, constraints and events emitted from the model and passed through the two passes are the file's text, and none of it reached back into the model; in the probe a null setup, a link at its defaults and a derived \`path\` are held and absent, and a stated \`path\` equal to its name is held and written`),
      'issue #919\'s shape: the model holds values and the emitter owns the bytes; the one omission the model still makes is `path` at the name, which `attachmentPath` decides because a stated one is written — the record cannot tell the two apart',
    );
  }

  // --- MS09: a draw-order offset is checked against the model's slot order, in the words it was --
  {
    const probes: string[] = [];
    const last = 'trackslot';
    const planted = compileModelRecordsProbe({ drawOrder: [{ t: 0.5, offsets: [{ slot: last, offset: 1 }] }] });
    const expected = `animation "idle" drawOrder at t=0.5: slot "${last}" is at index 9 and offset 1 puts it at 10, outside the 10 emitted slots`;
    if (!planted.refusal.endsWith(`: ${expected}`)) probes.push(`the offset past the end was ${planted.result === null ? `refused as "${planted.refusal}"` : 'compiled'}`);
    const legal = compileModelRecordsProbe({ drawOrder: [{ t: 0.5, offsets: [{ slot: last, offset: -1 }] }] });
    const keys = legal.result === null ? null : (JSON.parse(legal.result.skeletonText) as SpineSkeletonJson).animations.idle?.drawOrder;
    if (legal.result === null) probes.push(`the legal offset was refused: ${legal.refusal}`);
    else if (JSON.stringify(keys) !== `[{"time":0.5,"offsets":[{"slot":"${last}","offset":-1}]}]`) probes.push(`the legal offset was written ${JSON.stringify(keys)}`);
    const held = probes.length === 0;
    say(
      'MS09_A_DRAW_ORDER_OFFSET_IS_CHECKED_AGAINST_THE_MODELS_SLOT_ORDER',
      held,
      probeDetail(held, probes, `over the probe's 10 model slots, "${last}" (the last) offset by +1 is refused as \`${expected}\` and offset by -1 compiles and is written as stated`),
      'issue #919, census §1.4 row 10: `compileDrawOrder` counted an offset against the emitted slots; it reads the model\'s now, whose order IS the emitted order, and its refusal keeps its words',
    );
  }

  // --- MS10: an rgba2 key on a slot with no `dark` is refused off the model's slots, in the words it was --
  {
    const probes: string[] = [];
    const keys = [{ t: 0, v: [1, 1, 1, 1, 0, 0, 0] }];
    const planted = compileModelRecordsProbe({ tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }, { slot: 'plain', property: 'rgba2', keys }] });
    const sentence = 'slot "plain" declares no setup "dark", and an "rgba2" timeline poses a slot\'s dark colour — the runtime allocates one only for a slot whose setup pose has it, so applying this animation throws instead of tinting. Give slot "plain" a `dark` in the rig spec (the colour it holds at rest), or key "rgba" if only the light colour moves';
    if (!planted.refusal.endsWith(sentence)) probes.push(`the rgba2 key on a slot with no dark was ${planted.result === null ? `refused as "${planted.refusal}"` : 'compiled'}`);
    const legal = compileModelRecordsProbe({ tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }, { slot: 'dark', property: 'rgba2', keys }] });
    if (legal.result === null) probes.push(`the rgba2 key on the slot with a dark was refused: ${legal.refusal}`);
    else if ((JSON.parse(legal.result.skeletonText) as SpineSkeletonJson).animations.idle?.slots?.dark?.rgba2 === undefined) probes.push('the rgba2 key on the slot with a dark was not written');
    const held = probes.length === 0;
    say(
      'MS10_AN_RGBA2_KEY_ON_A_SLOT_WITH_NO_DARK_IS_REFUSED_OFF_THE_MODELS_SLOTS',
      held,
      probeDetail(held, probes, 'an `rgba2` track on the probe\'s slot "plain", whose model slot has no `dark`, is refused with the sentence it had; on slot "dark" it compiles and is written'),
      'issue #919, census §1.4 row 6: the slots that may take `rgba2`/`rgb2` were read off the emitted slots\' `dark`; they are the model slots\' now, and no recipe of the nineteen carries a `dark`',
    );
  }

  // --- MS11: compile.ts names no Spine record type and emits each section once --
  {
    const probes: string[] = [];
    const source = readFileSync(resolve(ROOT, 'src', 'compile.ts'), 'utf8');
    probes.push(...compileRecordSourceProblems(source));
    const plants: Array<[string, string]> = [
      ['a Spine slot named', `${source}\ntype Back = SpineSlot;\n`],
      ['a second emission', `${source}\nconst again = emitConstraints(constraints);\n`],
      ['a Spine type read back', `${source}\nconst kinds = constraints.filter((one) => one.type === 'physics');\n`],
      ['the transition union read', `${source}\nconst kind = attachmentTypeOf(entry);\n`],
    ];
    for (const [label, text] of plants) {
      if (compileRecordSourceProblems(text).length !== 1) probes.push(`the plant "${label}" raised ${compileRecordSourceProblems(text).length} problem(s), not one`);
    }
    const held = probes.length === 0;
    say(
      'MS11_COMPILE_NAMES_NO_SPINE_RECORD_TYPE_AND_EMITS_EACH_SECTION_ONCE',
      held,
      probeDetail(held, probes, `\`src/compile.ts\`, comments aside, names none of \`SpineSlot\`, \`SpineSkin\`, \`SpineConstraint\`, \`SpineEvent\`, \`SpineRegionAttachment\`, \`SpineLinkedMeshAttachment\`, calls none of \`emitSlots\`, \`emitSkins\`, \`emitConstraints\` and \`emitEvents\` (each runs once inside \`emitSkeleton\`, issue #922), compares no record's \`type\` and reads no transition union; each of ${plants.length} plants raises exactly its own problem`),
      'issue #919\'s shape, and #379\'s rule for these six records: the compiler builds model records and the assembly is the one place they become Spine\'s',
    );
  }
}
